import type { VercelRequest, VercelResponse } from '@vercel/node';
import { verifyActiveUser } from '../_auth.js';
import { isRateLimited, mutateTickets, nextTicketCode, registerHit } from '../_store.js';

/**
 * POST  /api/tickets        -> registra un ticket MANUAL en el servidor (cualquier rol autenticado)
 * PATCH /api/tickets/:id    -> cambia estado, prioridad, notas o agrega comentarios, según el rol
 *
 * Antes estos cambios solo vivían en el navegador de quien los hacía: el técnico no veía
 * los tickets del docente y una resolución se perdía al recargar.
 */

const PRIORITIES = ['low', 'medium', 'high', 'urgent'];
const STATUSES = ['open', 'vmware_testing', 'in_progress', 'resolved', 'closed'];
const SLA_HOURS: Record<string, number> = { urgent: 2, high: 8, medium: 24, low: 48 };

function parseBody(req: VercelRequest): any {
  if (typeof req.body !== 'string') return req.body || {};
  try {
    return JSON.parse(req.body || '{}');
  } catch {
    return {};
  }
}

const clip = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

function limaNow(withSeconds = false): string {
  const parts = new Intl.DateTimeFormat('es-PE', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const m: Record<string, string> = {};
  for (const p of parts) m[p.type] = p.value;
  return `${m.year}-${m.month}-${m.day} ${m.hour}:${m.minute}${withSeconds ? `:${m.second}` : ''}`;
}

function sanitizeComment(c: any, fallbackAuthor: string, fallbackRole: string) {
  return {
    id: clip(c?.id, 80) || `c-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    author: clip(c?.author, 120) || fallbackAuthor,
    role: clip(c?.role, 120) || fallbackRole,
    text: clip(c?.text, 2000),
    timestamp: clip(c?.timestamp, 40) || limaNow(true),
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const user = verifyActiveUser(req.headers.authorization as string | undefined);
  if (!user) {
    return res.status(401).json({ success: false, error: 'Se requiere autenticación.' });
  }
  const isStaff = user.rol === 'ADMIN' || user.rol === 'TECNICO';
  const body = parseBody(req);

  // ---------- Crear ticket manual ----------
  if (req.method === 'POST') {
    const bucket = `ticket-create:${user.id}`;
    if (await isRateLimited(bucket, 20, 10 * 60 * 1000)) {
      return res.status(429).json({ success: false, error: 'Demasiados tickets en poco tiempo. Espere unos minutos.' });
    }
    const title = clip(body.title || body.titulo, 150);
    const description = clip(body.description || body.descripcion, 2000);
    if (title.length < 3 || description.length < 3) {
      return res.status(400).json({ success: false, error: 'Indique un título y una descripción.' });
    }
    const priority = PRIORITIES.includes(body.priority) ? body.priority : 'medium';
    await registerHit(bucket, 10 * 60 * 1000);

    const ticket = await mutateTickets((tickets) => {
      const clientId = clip(body.id, 60);
      const id =
        /^t-\d+$/.test(clientId) && !tickets.some((t) => t.id === clientId)
          ? clientId
          : `t-man-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const createdAt = limaNow();
      const t = {
        id,
        code: nextTicketCode(tickets),
        title,
        titulo: title,
        description,
        descripcion: description,
        origen: 'MANUAL',
        priority,
        status: 'open',
        category: clip(body.category, 60) || 'aip_hardware',
        ugel: clip(body.ugel, 80) || 'Mesa de Ayuda',
        sede: clip(body.sede || body.schoolName, 150),
        schoolName: clip(body.schoolName || body.sede, 150),
        classroomLab: clip(body.classroomLab, 150),
        // Los datos del reportante salen del token, no del formulario: nadie reporta a nombre de otro
        reporterUserId: user.id,
        reporterName: user.nombre,
        reporterRole: user.rolLabel || user.rol,
        reporterEmail: user.email,
        createdAt,
        createdAtMs: Date.now(),
        slaTargetHours: SLA_HOURS[priority],
        slaDueAtMs: Date.now() + SLA_HOURS[priority] * 3600 * 1000,
        vmwareEnv: body.vmwareEnv && typeof body.vmwareEnv === 'object' ? body.vmwareEnv : undefined,
        comments: (Array.isArray(body.comments) ? body.comments.slice(0, 5) : []).map((c: any) =>
          sanitizeComment(c, 'Sistema HelpDesk TI', 'Triaje Automatizado')
        ),
      };
      tickets.unshift(t);
      return t;
    });
    return res.status(200).json({ success: true, ticket });
  }

  // ---------- Actualizar ticket ----------
  if (req.method === 'PATCH' || req.method === 'PUT') {
    const targetId = clip(req.query?.id || body.id, 80);
    const result = await mutateTickets((tickets) => {
      const t = tickets.find((x) => x.id === targetId);
      if (!t) return { code: 404, body: { success: false, error: 'Ticket no encontrado en el servidor.' } };

      const isOwner =
        t.reporterUserId === user.id || String(t.reporterEmail || '').toLowerCase() === user.email.toLowerCase();
      if (!isStaff && !isOwner) {
        return { code: 403, body: { success: false, error: 'Solo puede modificar sus propios reportes.' } };
      }

      // Comentarios nuevos (se agregan, nunca se borran los existentes)
      const known = new Set((t.comments || []).map((c: any) => c.id));
      const incoming = Array.isArray(body.newComments) ? body.newComments.slice(0, 10) : [];
      const added = incoming
        .map((c: any) => sanitizeComment(c, user.nombre, user.rolLabel || user.rol))
        .filter((c: any) => c.text && !known.has(c.id));
      if (added.length) t.comments = [...(t.comments || []), ...added];

      if (body.status !== undefined && body.status !== t.status) {
        if (!STATUSES.includes(body.status)) {
          return { code: 400, body: { success: false, error: 'Estado inválido.' } };
        }
        // Un usuario general solo puede cerrar (confirmar) su ticket ya resuelto, o reabrirlo
        const generalAllowed =
          (t.status === 'resolved' && (body.status === 'closed' || body.status === 'open'));
        if (!isStaff && !generalAllowed) {
          return { code: 403, body: { success: false, error: 'Solo el personal técnico cambia el estado.' } };
        }
        t.status = body.status;
        if (body.status === 'resolved') {
          t.resolvedAtMs = Date.now();
          t.resolvedBy = user.nombre;
        }
        if (body.status === 'open' || body.status === 'in_progress') delete t.resolvedAtMs;
      }

      if (isStaff) {
        if (body.priority !== undefined && PRIORITIES.includes(body.priority) && body.priority !== t.priority) {
          t.priority = body.priority;
          t.slaTargetHours = SLA_HOURS[body.priority];
        }
        if (body.resolutionNotes !== undefined) t.resolutionNotes = clip(body.resolutionNotes, 2000);
      }
      t.updatedAtMs = Date.now();
      return { code: 200, body: { success: true, ticket: t } };
    });
    return res.status(result.code).json(result.body);
  }

  return res.status(405).json({ success: false, error: 'Method Not Allowed' });
}
