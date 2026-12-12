import type { VercelRequest, VercelResponse } from '@vercel/node';
import fs from 'fs';
import path from 'path';
import { verifyActiveUser } from '../_auth.js';
import { aggregateHostsFromWebhookTickets } from '../_hosts.js';
import { loadMonitoringRules, persistMonitoringRules } from '../_rules.js';
import crypto from 'crypto';
import { getTickets, hitAndCheck, mutateTickets, nextTicketCode } from '../_store.js';

const REOPEN_WINDOW_MS = 30 * 60 * 1000; // una falla que reaparece en 30 min reabre su ticket
const CASCADE_WINDOW_MS = 15 * 60 * 1000; // hosts caídos tras la caída de un switch/router
const MAX_FIELD_LENGTH = 500;
// Nombre de la institución para alertas que no indican sede (configurable por colegio)
const DEFAULT_SEDE = (process.env.NETAULA_SEDE || 'Institución educativa').trim();

function parseBody(req: VercelRequest): any {
  if (typeof req.body !== 'string') return req.body || {};
  try {
    return JSON.parse(req.body || '{}');
  } catch {
    return {};
  }
}

function isNetworkDevice(name: string, tipo?: string): boolean {
  const n = `${name} ${tipo || ''}`.toLowerCase();
  return /\b(switch|router|sw-[\w-]+|r\d+-[\w-]+)\b/.test(n);
}

function sameSubnet24(a?: string, b?: string): boolean {
  const re = /^(\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3}$/;
  const ma = String(a || '').match(re);
  const mb = String(b || '').match(re);
  return !!ma && !!mb && ma[1] === mb[1];
}

/** Tickets visibles para el usuario: los generales solo ven automáticos y sus propios manuales. */
function visibleTickets(tickets: any[], user: { id: string; email: string; rol: string }): any[] {
  if (user.rol === 'ADMIN' || user.rol === 'TECNICO') return tickets;
  const email = String(user.email || '').toLowerCase();
  return tickets.filter(
    (t) =>
      t.origen === 'AUTOMATICO' ||
      t.reporterUserId === user.id ||
      String(t.reporterEmail || '').toLowerCase() === email
  );
}

function clientIp(req: VercelRequest): string {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || String((req.socket as any)?.remoteAddress || 'desconocida');
}

function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/**
 * Quién envía la alerta:
 *  - 'zabbix': trae la clave compartida ZABBIX_WEBHOOK_SECRET (header X-NetAula-Token o X-EduDesk-Token)
 *  - 'prueba': un ADMINISTRADOR con sesión pulsó "enviar alerta de prueba" (el ticket queda marcado [PRUEBA])
 *  - 'abierto': no hay clave configurada; se acepta, pero con límite de envíos para frenar falsas alarmas
 *  - null: rechazado
 */
async function webhookCaller(req: VercelRequest): Promise<'zabbix' | 'prueba' | 'abierto' | null> {
  const expected = process.env.ZABBIX_WEBHOOK_SECRET?.trim();
  const got = String(req.headers['x-netaula-token'] || req.headers['x-edudesk-token'] || '').trim();
  if (expected && got && safeEqual(got, expected)) return 'zabbix';
  if (req.headers.authorization) {
    const user = await verifyActiveUser(req.headers.authorization as string);
    if (user?.rol === 'ADMIN') return 'prueba';
  }
  if (!expected) {
    console.warn('[Zabbix Webhook] ZABBIX_WEBHOOK_SECRET no configurado: webhook abierto con límite de envíos.');
    return 'abierto';
  }
  return null;
}

function formatPeruDateTime(includeDate = true): string {
  const formatter = new Intl.DateTimeFormat('es-PE', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(new Date());
  const map: Record<string, string> = {};
  for (const p of parts) map[p.type] = p.value;
  if (!includeDate) {
    return `${map.hour}:${map.minute}:${map.second} (GMT-5)`;
  }
  return `${map.year}-${map.month}-${map.day} ${map.hour}:${map.minute}:${map.second} (GMT-5)`;
}

function setPublicWebhookCors(res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,POST');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Authorization, X-NetAula-Token, X-EduDesk-Token, X-Requested-With, Accept, Content-Length, Content-Type'
  );
}

function mapZabbixSeverityToPriority(severity?: string): 'low' | 'medium' | 'high' | 'urgent' {
  if (!severity) return 'high';
  const s = String(severity).toLowerCase().trim();
  if (
    s.includes('disaster') ||
    s.includes('desastre') ||
    s.includes('high') ||
    s.includes('alta') ||
    s.includes('alto') ||
    s === '5' ||
    s === '4'
  ) {
    return 'urgent';
  }
  if (s.includes('average') || s === '3') {
    return 'high';
  }
  if (
    s.includes('warning') ||
    s.includes('advertencia') ||
    s.includes('media') ||
    s.includes('medio') ||
    s === '2'
  ) {
    return 'medium';
  }
  if (
    s.includes('info') ||
    s.includes('information') ||
    s.includes('baja') ||
    s.includes('not classified') ||
    s === '1' ||
    s === '0'
  ) {
    return 'low';
  }
  // Una severidad desconocida ya no se convierte en URGENTE (evita alarmas exageradas)
  return 'medium';
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const action = String(req.query?.action || '').trim();
  const isAuthProtectedAction =
    action === 'hosts' || action === 'acknowledge' || action === 'assign' || action === 'rules';

  if (!isAuthProtectedAction) {
    setPublicWebhookCors(res);
  }

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // Configurar Reglas de Monitoreo (solo ADMIN)
  if (action === 'rules' && (req.method === 'GET' || req.method === 'PUT')) {
    const user = await verifyActiveUser(req.headers.authorization as string | undefined);
    if (!user) {
      return res.status(401).json({ success: false, error: 'Se requiere autenticación.' });
    }
    if (user.rol !== 'ADMIN') {
      return res.status(403).json({
        success: false,
        error: 'Solo el administrador puede configurar las reglas de monitoreo.',
      });
    }
    if (req.method === 'GET') {
      return res.status(200).json({ success: true, config: await loadMonitoringRules() });
    }
    const result = await persistMonitoringRules(parseBody(req), user.nombre);
    return res.status(result.success ? 200 : 400).json(result);
  }

  // CU-10: GET /api/hosts (solo ADMIN y TECNICO)
  if (req.method === 'GET' && action === 'hosts') {
    const user = await verifyActiveUser(req.headers.authorization as string | undefined);
    if (!user) {
      return res.status(401).json({ success: false, error: 'Se requiere autenticación.' });
    }
    if (user.rol !== 'ADMIN' && user.rol !== 'TECNICO') {
      return res.status(403).json({
        success: false,
        error: 'Acceso restringido a roles ADMIN o TECNICO.',
      });
    }
    const hosts = aggregateHostsFromWebhookTickets(await getTickets());
    return res.status(200).json({
      success: true,
      count: hosts.length,
      hosts,
    });
  }

  // CU-06: PATCH /api/tickets/:id/acknowledge (solo ADMIN y TECNICO)
  if (req.method === 'PATCH' && action === 'acknowledge') {
    const user = await verifyActiveUser(req.headers.authorization as string | undefined);
    if (!user) {
      return res.status(401).json({ success: false, error: 'Se requiere autenticación.' });
    }
    if (user.rol !== 'ADMIN' && user.rol !== 'TECNICO') {
      return res.status(403).json({
        success: false,
        error: 'Solo un técnico o administrador puede aceptar la alerta.',
      });
    }
    const targetId = String(req.query?.id || '').trim();
    const ticket = await mutateTickets((cache) => {
      const t = cache.find((x) => x.id === targetId);
      // Se conserva quién aceptó primero la alerta
      if (t && !t.acknowledgedBy) {
        t.acknowledgedBy = user.nombre;
        t.acknowledgedAt = formatPeruDateTime(true);
      }
      return t || null;
    });
    if (!ticket) {
      return res.status(404).json({ success: false, error: 'Ticket no encontrado en el servidor.' });
    }
    return res.status(200).json({ success: true, ticket });
  }

  // CU-07: PATCH /api/tickets/:id/assign (solo ADMIN / Coordinador)
  if (req.method === 'PATCH' && action === 'assign') {
    const user = await verifyActiveUser(req.headers.authorization as string | undefined);
    if (!user) {
      return res.status(401).json({ success: false, error: 'Se requiere autenticación.' });
    }
    if (user.rol !== 'ADMIN') {
      return res.status(403).json({
        success: false,
        error: 'Solo el coordinador (ADMIN) puede asignar técnicos.',
      });
    }
    const body = parseBody(req);
    const asignadoA = String(body?.asignadoA || '').trim().slice(0, 120);
    const assignmentNote = String(body?.assignmentNote || '').trim().slice(0, 1000);
    if (!asignadoA) {
      return res.status(400).json({ success: false, error: 'Debe indicar el técnico asignado.' });
    }
    const targetId = String(req.query?.id || '').trim();
    const assigned = await mutateTickets((cache) => {
    const idx = cache.findIndex((t) => t.id === targetId);
    if (idx === -1) return null;
    const prevStatus = cache[idx].status;
    const assignedTime = formatPeruDateTime(false);
    cache[idx].asignadoA = asignadoA;
    cache[idx].assignedTechnician = asignadoA;
    if (assignmentNote) {
      cache[idx].assignmentNote = assignmentNote;
    }
    cache[idx].assignedBy = user.nombre;
    cache[idx].assignedAt = assignedTime;
    if (prevStatus === 'open') {
      cache[idx].status = 'in_progress';
    }
    const commentId = /^c-assign-\d+$/.test(String(body?.commentId || ''))
      ? String(body.commentId)
      : `c-assign-${Date.now()}`;
    const alreadyLogged = (cache[idx].comments || []).some((c: any) => c.id === commentId);
    if (!alreadyLogged) cache[idx].comments = [
      ...(cache[idx].comments || []),
      {
        id: commentId,
        author: user.nombre,
        role: 'Administrador',
        text: assignmentNote
          ? `Ticket asignado a ${asignadoA}. Indicaciones del administrador: ${assignmentNote}`
          : prevStatus === 'open'
          ? `Ticket asignado al técnico: ${asignadoA}. Estado actualizado automáticamente a "En Progreso".`
          : `Ticket asignado al técnico: ${asignadoA}.`,
        timestamp: assignedTime,
      },
    ];
    return cache[idx];
    });
    if (!assigned) {
      return res.status(404).json({ success: false, error: 'Ticket no encontrado en el servidor.' });
    }
    return res.status(200).json({ success: true, ticket: assigned });
  }

  if (req.method === 'GET') {
    const isPowerBi = req.url?.includes('powerbi') || req.query?.format === 'powerbi';
    const exportKey = process.env.POWERBI_EXPORT_KEY?.trim();
    const viewer = await verifyActiveUser(req.headers.authorization as string | undefined);
    const powerBiKeyOk = isPowerBi && !!exportKey && String(req.query?.key || '') === exportKey;
    if (!viewer && !powerBiKeyOk) {
      // Estado público mínimo, sin datos de tickets
      return res.status(200).json({
        success: true,
        status: 'online',
        service: 'NetAula Zabbix Webhook API (Vercel Serverless)',
        method: 'POST',
        endpoint: '/api/webhooks/zabbix',
      });
    }
    const all = await getTickets();
    const current = viewer && !powerBiKeyOk ? visibleTickets(all, viewer) : all;
    if (isPowerBi) {
      const rows = current.map((t) => ({
        Codigo_Ticket: t.code,
        Fecha_Hora_GMT5: t.createdAt,
        Hora_VM: t.horaIncidenciaVM || t.createdAt,
        Distrito: t.distrito || 'Miraflores',
        Institucion_Educativa: t.schoolName,
        Ambiente_Laboratorio: t.classroomLab,
        Tipo_Falla: t.tipoFalla || 'Hardware Aula / AIP',
        Prioridad: t.priority,
        Estado: t.status,
        Origen: t.origen,
        SLA_Objetivo_Horas: t.slaTargetHours,
        Titulo_Problema: t.title,
        Reportante: t.reporterName,
        IP_Dispositivo: t.telemetriaZabbix?.ipDispositivo || '',
        Latencia_ms: t.telemetriaZabbix?.latenciaMs ?? 0,
        Perdida_Paquetes_Pct: t.telemetriaZabbix?.perdidaPaquetesPct ?? 0,
      }));
      return res.status(200).json(rows);
    }
    return res.status(200).json({
      success: true,
      status: 'online',
      service: 'NetAula Zabbix Webhook API (Vercel Serverless)',
      method: 'POST',
      endpoint: '/api/webhooks/zabbix',
      acceptedFormats: ['application/json', 'application/x-www-form-urlencoded', 'text/plain'],
      count: current.length,
      tickets: current,
      recentCount: current.length,
      recentTickets: current.slice(0, 15),
    });
  }

  if (req.method === 'POST') {
    const caller = await webhookCaller(req);
    if (!caller) {
      return res.status(401).json({ status: 'error', message: 'Token de webhook inválido.' });
    }
    if (caller === 'abierto') {
      // Sin clave: máximo 30 alertas cada 10 min por IP y 120 en total (un colegio real no llega a eso)
      const tenMin = 10 * 60 * 1000;
      if ((await hitAndCheck(`webhook:${clientIp(req)}`, 30, tenMin)) || (await hitAndCheck('webhook:global', 120, tenMin))) {
        return res.status(429).json({ status: 'error', message: 'Demasiadas alertas en poco tiempo.' });
      }
    }
    const isTest = caller === 'prueba';
    try {
      let payload = req.body;
      if (typeof payload === 'string') {
        try {
          payload = JSON.parse(payload);
        } catch {
          payload = { rawMessage: payload };
        }
      }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        payload = {};
      }
      // Recorta campos de texto para que un payload enorme no llene el almacenamiento
      for (const key of Object.keys(payload)) {
        if (typeof payload[key] === 'string') payload[key] = payload[key].slice(0, MAX_FIELD_LENGTH);
      }

      const eventoZabbixId = String(
        payload?.evento_zabbix_id || payload?.event_id || payload?.EVENT_ID || ''
      ).trim();

      const hostName = String(
        payload?.host_name ||
          payload?.hostname ||
          payload?.host ||
          payload?.HOST ||
          payload?.equipo ||
          payload?.target ||
          'Host sin nombre'
      ).trim();

      const hostIp = String(
        payload?.ip ||
          payload?.host_ip ||
          payload?.ipDispositivo ||
          payload?.IP ||
          payload?.ip_address ||
          'N/D'
      ).trim();

      const tipoDispositivo = String(
        payload?.tipo_dispositivo || payload?.device_type || 'PC'
      ).trim();

      const ubicacion = String(
        payload?.ubicacion || payload?.location || payload?.classroomLab || ''
      ).trim();

      const sede = String(payload?.sede || payload?.schoolName || payload?.institucion || '').trim().slice(0, 150);
      const distrito = String(payload?.distrito || process.env.NETAULA_DISTRITO || '').trim().slice(0, 60);

      const eventName = String(
        payload?.event_name ||
          payload?.trigger_name ||
          payload?.event ||
          payload?.subject ||
          ''
      ).trim();

      const rawMensajeFalla = String(
        payload?.mensaje_falla ||
          payload?.mensaje ||
          payload?.descripcion ||
          payload?.description ||
          ''
      ).trim();

      const severity = String(
        payload?.severity ||
          payload?.severidad ||
          payload?.SEVERITY ||
          payload?.event_severity ||
          'High'
      ).trim();

      const itemValue = String(
        payload?.valor_actual ||
          payload?.item_value ||
          payload?.valor ||
          payload?.metric ||
          payload?.item ||
          'N/A'
      ).trim();

      const fechaIncidenteRaw = String(
        payload?.fecha_incidente || payload?.fecha || ''
      ).trim();

      const estadoEventoRaw = String(
        payload?.estado_evento || payload?.event_status || 'PROBLEM'
      )
        .trim()
        .toUpperCase();
      const estadoEvento: 'PROBLEM' | 'RESOLVED' =
        estadoEventoRaw === '0' ||
        estadoEventoRaw === 'RESOLVED' ||
        estadoEventoRaw === 'RESUELTO' ||
        estadoEventoRaw === 'OK'
          ? 'RESOLVED'
          : 'PROBLEM';

      const parsePeruTime = (
        rawFechaIncidente?: string,
        rawClock?: any,
        rawTime?: any,
        rawDate?: any
      ) => {
        if (rawFechaIncidente) {
          const normalized = rawFechaIncidente.replace(/\./g, '-').trim();
          const dateTimeMatch = normalized.match(
            /^(\d{4}-\d{2}-\d{2})[T\s]+(\d{2}:\d{2}(?::\d{2})?)/
          );
          if (dateTimeMatch) {
            const dPart = dateTimeMatch[1];
            const tPart =
              dateTimeMatch[2].length === 5
                ? `${dateTimeMatch[2]}:00`
                : dateTimeMatch[2];
            return {
              formattedDate: `${dPart} ${tPart}`,
              timeOnly: `${tPart} (GMT-5)`,
              vmTimestamp: `${dPart} ${tPart} (GMT-5 / UTC-5)`,
            };
          }
        }

        let dateObj = new Date();
        if (rawClock) {
          const num = Number(rawClock);
          if (!isNaN(num) && num > 0) {
            dateObj = new Date(num > 1e11 ? num : num * 1000);
          }
        }
        const formatter = new Intl.DateTimeFormat('es-PE', {
          timeZone: 'America/Lima',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        });
        const parts = formatter.formatToParts(dateObj);
        const map: Record<string, string> = {};
        for (const p of parts) map[p.type] = p.value;

        const dateFormatted = `${map.year}-${map.month}-${map.day} ${map.hour}:${map.minute}:${map.second}`;
        const timeOnly = `${map.hour}:${map.minute}:${map.second} (GMT-5)`;
        const cleanRawDate = rawDate ? String(rawDate).replace(/\./g, '-') : '';
        const finalTimeOnly = rawTime ? `${rawTime} (GMT-5)` : timeOnly;
        const finalTimestamp =
          cleanRawDate && rawTime
            ? `${cleanRawDate} ${rawTime} (GMT-5 / UTC-5)`
            : `${dateFormatted} (GMT-5 / UTC-5)`;

        return {
          formattedDate: dateFormatted,
          timeOnly: finalTimeOnly,
          vmTimestamp: finalTimestamp,
        };
      };

      const timeSync = parsePeruTime(
        fechaIncidenteRaw,
        payload?.clock || payload?.timestamp || payload?.EVENT_CLOCK,
        payload?.event_time || payload?.time || payload?.EVENT_TIME,
        payload?.event_date || payload?.date || payload?.EVENT_DATE
      );

      const rulesConfig = await loadMonitoringRules();
      const outcome = await mutateTickets((current) => {
      const reply = (code: number, body: any) => ({ code, body });
      const effectiveRawEvent = eventName || `Incidencia automática en ${hostName}`;

      const matchingIndex = current.findIndex((t) => {
        if (t.status === 'resolved' || t.status === 'closed') return false;
        if (
          eventoZabbixId &&
          t.eventoZabbixId &&
          String(t.eventoZabbixId) === eventoZabbixId
        ) {
          return true;
        }
        if (
          eventName &&
          t.hostName &&
          t.rawEventName &&
          t.hostName.toLowerCase() === hostName.toLowerCase() &&
          t.rawEventName.toLowerCase() === effectiveRawEvent.toLowerCase()
        ) {
          return true;
        }
        return false;
      });

      const findRule = (id: string) => rulesConfig.rules.find((r) => r.id === id);

      if (estadoEvento === 'RESOLVED') {
        if (matchingIndex !== -1 && rulesConfig.autoResolverConOk) {
          const existing = current[matchingIndex];
          existing.status = 'resolved';
          existing.resolvedAtMs = Date.now();
          existing.resolvedBy = 'Zabbix (recuperación automática)';
          existing.estadoEvento = 'RESOLVED';
          existing.valorActual = itemValue;
          existing.comments = [
            ...(existing.comments || []),
            {
              id: `c-zbx-res-${Date.now()}`,
              author: 'Zabbix Webhook Controller (Vercel Serverless)',
              role: 'Recuperación Automática',
              text: `Evento marcado como RESOLVED desde Zabbix. Host: ${hostName} [${hostIp}]. Valor actual: ${itemValue}. Hora VMware: ${timeSync.timeOnly}.`,
              timestamp: timeSync.timeOnly,
            },
          ];
          return reply(200, {
            status: 'success',
            resolved: true,
            message: `Ticket ${existing.code} actualizado a Resuelto en NetAula`,
            ticketId: existing.id,
            ticketCode: existing.code,
            ticket: existing,
          });
        }

        return reply(200, {
          status: 'success',
          resolved: true,
          message: rulesConfig.autoResolverConOk
            ? 'Evento RESOLVED procesado (sin ticket abierto pendiente).'
            : 'Evento RESOLVED recibido (cierre automático deshabilitado por regla de monitoreo).',
        });
      }

      if (matchingIndex !== -1 && rulesConfig.deduplicarAlertas) {
        const existing = current[matchingIndex];
        existing.valorActual = itemValue;
        existing.horaIncidenciaVM = timeSync.timeOnly;
        existing.vmTimestamp = timeSync.vmTimestamp;
        existing.duplicateAlertCount = (existing.duplicateAlertCount || 0) + 1;

        const dupNorm = `${eventName} ${rawMensajeFalla}`.toLowerCase();
        const nextSnap = { ...(existing.metricsSnapshot || {}) };
        if (payload?.cpu !== undefined && payload?.cpu !== null && String(payload.cpu).trim() !== '') {
          nextSnap.cpu = String(payload.cpu).trim();
        } else if ((dupNorm.includes('cpu') || dupNorm.includes('procesador')) && itemValue !== 'N/A') {
          nextSnap.cpu = itemValue;
        }
        if (payload?.ram !== undefined && payload?.ram !== null && String(payload.ram).trim() !== '') {
          nextSnap.ram = String(payload.ram).trim();
        } else if ((dupNorm.includes('ram') || dupNorm.includes('memoria') || dupNorm.includes('memory')) && itemValue !== 'N/A') {
          nextSnap.ram = itemValue;
        }
        if ((payload?.disco ?? payload?.disk) !== undefined && String(payload?.disco ?? payload?.disk).trim() !== '') {
          nextSnap.disco = String(payload?.disco ?? payload?.disk).trim();
        } else if ((dupNorm.includes('disco') || dupNorm.includes('disk') || dupNorm.includes('filesystem') || dupNorm.includes('storage')) && itemValue !== 'N/A') {
          nextSnap.disco = itemValue;
        }
        if (Object.keys(nextSnap).length > 0) {
          existing.metricsSnapshot = nextSnap;
        }

        return reply(200, {
          status: 'success',
          deduplicated: true,
          message: `Alerta deduplicada: el ticket ${existing.code} sigue abierto para este incidente`,
          ticketId: existing.id,
          ticketCode: existing.code,
          ticket: existing,
        });
      }

      // Flapping: la misma falla vuelve poco después de resolverse -> se reabre el ticket anterior
      const recentlyResolved = current.find(
        (t) =>
          t.origen === 'AUTOMATICO' &&
          t.status === 'resolved' &&
          typeof t.resolvedAtMs === 'number' &&
          Date.now() - t.resolvedAtMs <= REOPEN_WINDOW_MS &&
          ((eventoZabbixId && String(t.eventoZabbixId || '') === eventoZabbixId) ||
            (String(t.hostName || '').toLowerCase() === hostName.toLowerCase() &&
              String(t.rawEventName || '').toLowerCase() === effectiveRawEvent.toLowerCase()))
      );
      if (recentlyResolved && rulesConfig.deduplicarAlertas) {
        recentlyResolved.status = 'open';
        recentlyResolved.estadoEvento = 'PROBLEM';
        recentlyResolved.valorActual = itemValue;
        recentlyResolved.reopenCount = (recentlyResolved.reopenCount || 0) + 1;
        recentlyResolved.acknowledgedBy = undefined;
        recentlyResolved.acknowledgedAt = undefined;
        delete recentlyResolved.resolvedAtMs;
        recentlyResolved.comments = [
          ...(recentlyResolved.comments || []),
          {
            id: `c-zbx-reopen-${Date.now()}`,
            author: 'Zabbix Webhook Controller (Vercel Serverless)',
            role: 'Reapertura Automática',
            text: `La falla reapareció ${recentlyResolved.reopenCount} vez/veces dentro de los 30 minutos posteriores a su resolución. Se reabre el mismo ticket en lugar de crear uno nuevo. Host: ${hostName} [${hostIp}]. Valor: ${itemValue}. Hora VMware: ${timeSync.timeOnly}.`,
            timestamp: timeSync.timeOnly,
          },
        ];
        return reply(200, {
          status: 'success',
          reopened: true,
          message: `Falla recurrente: se reabrió el ticket ${recentlyResolved.code}`,
          ticketId: recentlyResolved.id,
          ticketCode: recentlyResolved.code,
          ticket: recentlyResolved,
        });
      }

      const normEvent = `${eventName} ${rawMensajeFalla} ${payload?.titulo || ''} ${payload?.descripcion || ''}`.toLowerCase();
      const cleanTitlePrefix = (str: string) =>
        str
          .replace(/\[Caso \d:[^\]]+\]/gi, '')
          .replace(/Alerta Zabbix SNMP:\s*/gi, '')
          .replace(/Alerta Zabbix:\s*/gi, '')
          .replace(/Zabbix:\s*/gi, '')
          .replace(/^Windows:\s*/gi, '')
          .replace(/^Linux:\s*/gi, '')
          .trim();

      let casoNumero: 1 | 2 | 3 | 4 | undefined = undefined;
      let casoNombre: string | undefined = undefined;
      let computedTitle = '';
      let defaultMensajeFalla = '';
      let computedPriority = mapZabbixSeverityToPriority(severity);
      let computedTipoFalla:
        | 'Red y Conectividad'
        | 'Hardware Aula / AIP'
        | 'Servidor y Servicios' = 'Hardware Aula / AIP';
      let matchedRuleId: 'cpu_overload' | 'ram_saturation' | 'network_disconnect' | 'agent_service_down' | null = null;

      if (
        /\bram\b/.test(normEvent) ||
        normEvent.includes('memoria') ||
        normEvent.includes('memory') ||
        normEvent.includes('vm.memory') ||
        normEvent.includes('pavailable') ||
        normEvent.includes('>85') ||
        normEvent.includes('umbral del 85')
      ) {
        matchedRuleId = 'ram_saturation';
        const ramRule = findRule('ram_saturation');
        const ramUmbral = ramRule?.umbral ?? 85;
        casoNumero = 4;
        casoNombre = `Caso 4: Saturación de Memoria RAM (>${ramUmbral}%)`;
        const cleanedEvent = cleanTitlePrefix(eventName);
        if (
          cleanedEvent &&
          (cleanedEvent.toLowerCase().includes('ram') ||
            cleanedEvent.toLowerCase().includes('memoria')) &&
          !cleanedEvent.toLowerCase().includes('high memory utilization')
        ) {
          computedTitle = cleanedEvent.includes(hostName)
            ? cleanedEvent
            : `${cleanedEvent} · ${hostName}`;
        } else {
          computedTitle = `Saturación Crítica de Memoria RAM (>${ramUmbral}%) · ${hostName}`;
        }
        defaultMensajeFalla = `Consumo de memoria RAM supera el umbral crítico del ${ramUmbral}% en ${hostName}.`;
        computedTipoFalla = 'Hardware Aula / AIP';
      } else if (
        normEvent.includes('link down') ||
        normEvent.includes('interface') ||
        normEvent.includes('not available') ||
        normEvent.includes('unavailable') ||
        normEvent.includes('icmp') ||
        normEvent.includes('nodata') ||
        normEvent.includes('unreachable') ||
        normEvent.includes('desconexion') ||
        normEvent.includes('cable') ||
        normEvent.includes('desconexión') ||
        normEvent.includes('tcp 10051') ||
        normEvent.includes('30s')
      ) {
        matchedRuleId = 'network_disconnect';
        casoNumero = 1;
        casoNombre = 'Caso 1: Desconexión Física de Red (Disponibilidad / Red)';
        const cleanedEvent = cleanTitlePrefix(eventName);
        if (normEvent.includes('link down')) {
          computedTitle = `Desconexión de Enlace de Red (Ethernet Link Down) · ${hostName}`;
        } else if (cleanedEvent && cleanedEvent.toLowerCase().includes('desconexi')) {
          computedTitle = cleanedEvent.includes(hostName)
            ? cleanedEvent
            : `${cleanedEvent} · ${hostName}`;
        } else {
          computedTitle = `Desconexión Física de Cable de Red (Pérdida Total de Enlace) · ${hostName}`;
        }
        defaultMensajeFalla = `Pérdida total de enlace en ${hostName} por desconexión física de red o falta de respuesta del agente.`;
        computedTipoFalla = 'Red y Conectividad';
      } else if (
        normEvent.includes('cpu') ||
        normEvent.includes('procesador') ||
        normEvent.includes('>95') ||
        normEvent.includes('utilization') ||
        normEvent.includes('sobrecarga')
      ) {
        matchedRuleId = 'cpu_overload';
        const cpuRule = findRule('cpu_overload');
        const cpuUmbral = cpuRule?.umbral ?? 95;
        casoNumero = 2;
        casoNombre = 'Caso 2: Sobrecarga de Procesador (Rendimiento / Telemetría)';
        computedTitle = `Sobrecarga Crítica de Procesador CPU (>${cpuUmbral}%) · ${hostName}`;
        defaultMensajeFalla = `Saturación crítica de CPU en ${hostName}.`;
        computedTipoFalla = 'Hardware Aula / AIP';
      } else if (
        normEvent.includes('service is not running') ||
        normEvent.includes('active checks are not available') ||
        normEvent.includes('service') ||
        normEvent.includes('servicio') ||
        normEvent.includes('agent service')
      ) {
        matchedRuleId = 'agent_service_down';
        casoNumero = 3;
        casoNombre = 'Caso 3: Interrupción de Servicio Crítico (Estado de Agentes)';
        computedTitle = `Interrupción de Servicio Crítico del Agente de Monitoreo · ${hostName}`;
        defaultMensajeFalla = `Servicio de monitoreo detenido en ${hostName}.`;
        computedTipoFalla = 'Servidor y Servicios';
      } else {
        let clean = cleanTitlePrefix(eventName);
        if (!clean) clean = `Incidencia automática en ${hostName}`;
        computedTitle = clean.includes(hostName) ? clean : `${clean} · ${hostName}`;
        defaultMensajeFalla = `Incidencia técnica detectada automáticamente en ${hostName}.`;
      }

      if (matchedRuleId) {
        const activeRule = findRule(matchedRuleId);
        if (activeRule && !activeRule.habilitada) {
          return reply(200, {
            status: 'success',
            ignoredByRule: true,
            message: `Evento recibido pero omitido porque la regla "${activeRule.nombre}" está deshabilitada por el administrador.`,
          });
        }
        if (activeRule && !['Sistema NetAula', 'Sistema EduDesk'].includes(rulesConfig.updatedBy)) {
          computedPriority = activeRule.prioridad;
        }
      }

      // Caída en cascada: si un switch/router ya tiene un ticket de red abierto y reciente,
      // los equipos que quedan sin conexión detrás de él se agregan a ese ticket (una falla = un ticket)
      const parentHost = String(payload?.equipo_padre || payload?.parent_host || '').trim().toLowerCase();
      if (casoNumero === 1 && !isNetworkDevice(hostName, tipoDispositivo)) {
        const parent = current.find(
          (t) =>
            t.origen === 'AUTOMATICO' &&
            t.casoNumero === 1 &&
            t.status !== 'resolved' &&
            t.status !== 'closed' &&
            isNetworkDevice(String(t.hostName || ''), t.tipoDispositivo) &&
            typeof t.createdAtMs === 'number' &&
            Date.now() - t.createdAtMs <= CASCADE_WINDOW_MS &&
            // Solo si Zabbix indica el equipo padre o ambos están en la misma subred /24
            ((parentHost && parentHost === String(t.hostName || '').toLowerCase()) ||
              sameSubnet24(hostIp, t.telemetriaZabbix?.ipDispositivo))
        );
        if (parent) {
          const affected: any[] = Array.isArray(parent.equiposAfectados) ? parent.equiposAfectados : [];
          if (!affected.some((h) => String(h.host).toLowerCase() === hostName.toLowerCase())) {
            affected.push({ host: hostName, ip: hostIp, hora: timeSync.timeOnly });
          }
          parent.equiposAfectados = affected;
          parent.comments = [
            ...(parent.comments || []),
            {
              id: `c-zbx-cascade-${Date.now()}`,
              author: 'Zabbix Webhook Controller (Vercel Serverless)',
              role: 'Correlación de Fallas',
              text: `${hostName} [${hostIp}] perdió conexión, probablemente por la caída de ${parent.hostName}. Se agrega a este ticket (${affected.length} equipo(s) afectado(s)) en lugar de abrir uno nuevo.`,
              timestamp: timeSync.timeOnly,
            },
          ];
          return reply(200, {
            status: 'success',
            correlated: true,
            message: `Falla correlacionada con el ticket ${parent.code} (${parent.hostName})`,
            ticketId: parent.id,
            ticketCode: parent.code,
            ticket: parent,
          });
        }
      }

      const finalTitle = isTest ? `[PRUEBA] ${computedTitle}` : computedTitle;
      const mensajeBase = rawMensajeFalla || defaultMensajeFalla;
      const computedDesc = `${mensajeBase} | Host: ${hostName} | IP: ${hostIp} | Valor: ${itemValue}`;

      const ticket = {
        id: `t-zbx-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        code: nextTicketCode(current),
        title: finalTitle,
        titulo: finalTitle,
        description: computedDesc,
        descripcion: computedDesc,
        origen: 'AUTOMATICO',
        priority: computedPriority,
        status: 'open',
        category:
          computedTipoFalla === 'Red y Conectividad'
            ? 'networking_connectivity'
            : computedTipoFalla === 'Servidor y Servicios'
            ? 'school_server'
            : 'aip_hardware',
        ugel: 'Mesa de Ayuda',
        // Antes TODO ticket automático decía "Miraflores". Ahora se usa lo que envía Zabbix
        // (campo distrito / sede) o la sede configurada para este despliegue.
        distrito: distrito || undefined,
        tipoFalla: computedTipoFalla,
        esPrueba: isTest || undefined,
        casoNumero,
        casoNombre,
        eventoZabbixId: eventoZabbixId || undefined,
        hostName,
        rawEventName: effectiveRawEvent,
        estadoEvento,
        valorActual: itemValue,
        tipoDispositivo,
        ubicacion: ubicacion || undefined,
        duplicateAlertCount: 0,
        metricsSnapshot: (() => {
          const snap: { cpu?: string | null; ram?: string | null; disco?: string | null } = {};
          if (payload?.cpu !== undefined && payload?.cpu !== null && String(payload.cpu).trim() !== '') {
            snap.cpu = String(payload.cpu).trim();
          } else if (casoNumero === 2 && itemValue !== 'N/A') {
            snap.cpu = itemValue;
          }
          if (payload?.ram !== undefined && payload?.ram !== null && String(payload.ram).trim() !== '') {
            snap.ram = String(payload.ram).trim();
          } else if (casoNumero === 4 && itemValue !== 'N/A') {
            snap.ram = itemValue;
          }
          if ((payload?.disco ?? payload?.disk) !== undefined && String(payload?.disco ?? payload?.disk).trim() !== '') {
            snap.disco = String(payload?.disco ?? payload?.disk).trim();
          } else if (
            (normEvent.includes('disco') || normEvent.includes('disk') || normEvent.includes('filesystem') || normEvent.includes('storage')) &&
            itemValue !== 'N/A'
          ) {
            snap.disco = itemValue;
          }
          return Object.keys(snap).length > 0 ? snap : undefined;
        })(),
        sede: sede || `${hostName} (${hostIp})`,
        schoolName: sede || DEFAULT_SEDE,
        reporterUserId: 'usr-zabbix-webhook',
        reporterName: `Sensor de Monitoreo (${hostName})`,
        reporterRole: 'Telemetría Proactiva de Red',
        reporterEmail: 'telemetria@netaula.edu.pe',
        classroomLab: ubicacion
          ? `${ubicacion} · ${hostName} (${hostIp})`
          : `Estación Virtual (${tipoDispositivo}): ${hostName} · IP ${hostIp}`,
        createdAt: timeSync.formattedDate,
        createdAtMs: Date.now(),
        horaIncidenciaVM: timeSync.timeOnly,
        vmTimestamp: timeSync.vmTimestamp,
        zonaHorariaVM: 'GMT-5 (UTC-5 Perú / VMware)',
        slaTargetHours:
          computedPriority === 'urgent' ? 2 : computedPriority === 'high' ? 8 : computedPriority === 'medium' ? 24 : 48,
        // Solo datos que realmente se conocen. Antes se inventaban latencia (14 ms), ancho de banda,
        // "confianza 98 %" y "último sondeo hace 1 seg" aunque Zabbix no los enviara.
        telemetriaZabbix: {
          lastGaspReceived: false,
          ipDispositivo: hostIp,
          perdidaPaquetesPct: casoNumero === 1 || normEvent.includes('unreachable') ? 100 : undefined,
          latenciaMs: Number.isFinite(Number(payload?.latencia_ms)) && payload?.latencia_ms !== undefined ? Number(payload.latencia_ms) : undefined,
          probableCausa: isNetworkDevice(hostName, tipoDispositivo) && casoNumero === 1
            ? 'CORTE_ENLACE_TRUNK_SWITCH'
            : casoNumero === 1
            ? 'DESCONEXION_CABLE_UTP'
            : casoNumero === 3
            ? 'SERVICIO_AGENTE_DETENIDO'
            : casoNumero === 2 || casoNumero === 4
            ? 'SATURACION_RECURSOS'
            : 'DESCONEXION_INDETERMINADA',
        },
        comments: [
          {
            id: `c-zbx-${Date.now()}`,
            author: 'Zabbix Webhook Controller (Vercel Serverless)',
            role: 'Automatización de Incidencias',
            text: `${isTest ? 'ALERTA DE PRUEBA enviada por un administrador desde la web (no es una falla real). ' : ''}Evento recibido de Zabbix. Host: ${hostName} [${hostIp}]. Evento: ${effectiveRawEvent}. Métrica: ${itemValue}. Severidad: ${severity}. Hora del evento: ${timeSync.timeOnly}.`,
            timestamp: timeSync.timeOnly,
          },
        ],
      };

      current.unshift(ticket);

      return reply(200, {
        status: 'success',
        message: 'Ticket de incidencia creado exitosamente en NetAula',
        ticketId: ticket.id,
        ticketCode: ticket.code,
        ticket: ticket,
      });
      });
      // Zabbix solo necesita el código del ticket: el contenido completo solo se devuelve al admin
      if (!isTest && outcome.body && typeof outcome.body === 'object') delete outcome.body.ticket;
      return res.status(outcome.code).json(outcome.body);
    } catch (err: any) {
      console.error('[Zabbix Webhook] Error:', err);
      return res.status(500).json({
        status: 'error',
        message: 'Error al procesar el webhook',
      });
    }
  }

  return res.status(405).json({ error: 'Method Not Allowed' });
}
