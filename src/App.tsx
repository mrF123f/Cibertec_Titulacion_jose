import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Ticket, Priority, TicketStatus } from './types/helpdesk';
import { INITIAL_TICKETS, PRIORITY_CONFIGS } from './data/mockData';
import { PrioritySelector } from './components/PrioritySelector';
import { TicketSubmissionModal } from './components/TicketSubmissionModal';
import { TicketDetailModal } from './components/TicketDetailModal';
import { ThesisValidationPanel } from './components/ThesisValidationPanel';
import { ArchitectureDocs } from './components/ArchitectureDocs';
import { ZonalBlackoutMonitor } from './components/ZonalBlackoutMonitor';
import { useAuth } from './context/AuthContext';
import { ShareDeployModal } from './components/ShareDeployModal';
import {
  Server,
  Plus,
  Search,
  Filter,
  Clock,
  CheckCircle2,
  AlertTriangle,
  ShieldAlert,
  Play,
  Building,
  GraduationCap,
  Layers,
  ChevronRight,
  Info,
  Sliders,
  RefreshCw,
  Cpu,
  User,
  Wrench,
  ShieldCheck,
  Zap,
  LogIn,
  LogOut,
  SlidersHorizontal,
  Share2,
  Radio,
  PhoneCall,
  ZapOff,
  Volume2,
  Network,
  X,
  Bell,
  Menu,
  HelpCircle,
  BarChart3,
  MapPin,
  Activity,
  UserCheck,
  Users,
} from 'lucide-react';
import { EmergencyPhoneModal } from './components/EmergencyPhoneModal';
import { LoginPortal } from './components/LoginPortal';
import { PacketTracerTopology } from './components/PacketTracerTopology';
import { ZabbixConnectionModal } from './components/ZabbixConnectionModal';
import { FAQSection } from './components/FAQSection';
import { DistrictFailureDashboard } from './components/DistrictFailureDashboard';
import { HostMonitorView } from './components/HostMonitorView';
import { AssignedTicketsView } from './components/AssignedTicketsView';
import { MonitoringRulesView } from './components/MonitoringRulesView';
import { UserManagementView } from './components/UserManagementView';
import { cleanAndEnrichTicket } from './utils/ticketCleaner';
import { NetAulaLogo, NetAulaWordmark } from './components/NetAulaLogo';

export default function App() {
  const { currentUser, token, logout } = useAuth();
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isZabbixModalOpen, setIsZabbixModalOpen] = useState(false);
  const [techniciansRefreshKey, setTechniciansRefreshKey] = useState(0);
  const isGeneralUser = currentUser?.rol === 'DOCENTE' || currentUser?.rol === 'ALUMNO';
  const isTechnician = currentUser?.rol === 'TECNICO';
  const isAdmin = currentUser?.rol === 'ADMIN';
  const isTechOrAdmin = isTechnician || isAdmin;

  const [activeSection, setActiveSection] = useState<
    | 'tickets'
    | 'assigned'
    | 'hosts'
    | 'monitoring-rules'
    | 'users-roles'
    | 'packet-tracer'
    | 'siniestros'
    | 'distritos-report'
    | 'priorities'
    | 'thesis'
    | 'architecture'
    | 'faq'
  >('tickets');

  const alertSoundIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const alertedTicketIdsRef = useRef<Set<string>>(new Set());
  const isTechOrAdminRef = useRef<boolean>(isTechOrAdmin);
  const tokenRef = useRef<string | null>(token);
  useEffect(() => {
    tokenRef.current = token;
  }, [token]);

  useEffect(() => {
    isTechOrAdminRef.current = isTechOrAdmin;
  }, [isTechOrAdmin]);

  // Audio chime for real-time alert reception
  const playAlertChimeOnce = () => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.28, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.45);
    } catch {}
  };

  const stopAlertSound = () => {
    if (alertSoundIntervalRef.current) {
      clearInterval(alertSoundIntervalRef.current);
      alertSoundIntervalRef.current = null;
    }
  };

  const startAlertSound = () => {
    stopAlertSound();
    playAlertChimeOnce();
    alertSoundIntervalRef.current = setInterval(() => {
      playAlertChimeOnce();
    }, 2800);
  };

  useEffect(() => {
    return () => stopAlertSound();
  }, []);

  const [latestZabbixAlert, setLatestZabbixAlert] = useState<Ticket | null>(null);
  const [zabbixWebhookEventCount, setZabbixWebhookEventCount] = useState<number>(0);
  const [serverTechnicians, setServerTechnicians] = useState<string[]>([]);

  useEffect(() => {
    if (!token || !isTechOrAdmin) {
      setServerTechnicians([]);
      return;
    }
    let active = true;
    fetch('/api/technicians', {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data?.success && Array.isArray(data.technicians)) {
          setServerTechnicians(
            data.technicians.map((t: any) => String(t.nombre || '').trim()).filter(Boolean)
          );
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [token, isTechOrAdmin, techniciansRefreshKey]);

  const [tickets, setTickets] = useState<Ticket[]>(() => {
    try {
      const saved = localStorage.getItem('edudesk_tickets_cache');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const cleanedParsed = parsed.map((t: any) => cleanAndEnrichTicket(t));
          const existingCodes = new Set(cleanedParsed.map((t: Ticket) => t.code || t.id));
          const missingDemos = INITIAL_TICKETS.filter((t) => t.casoNumero && !existingCodes.has(t.code) && !existingCodes.has(t.id));
          if (missingDemos.length > 0) {
            return [...missingDemos.map(cleanAndEnrichTicket), ...cleanedParsed];
          }
          return cleanedParsed;
        }
      }
    } catch {}
    return INITIAL_TICKETS.map(cleanAndEnrichTicket);
  });

  React.useEffect(() => {
    try {
      localStorage.setItem('edudesk_tickets_cache', JSON.stringify(tickets));
    } catch {}
  }, [tickets]);

  const [isNewTicketModalOpen, setIsNewTicketModalOpen] = useState(false);
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<'all' | Priority>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | TicketStatus>('all');
  const [origenFilter, setOrigenFilter] = useState<'all' | 'AUTOMATICO' | 'MANUAL'>('all');
  const [assignedFilter, setAssignedFilter] = useState<string>('all');
  const [onlyMyTickets, setOnlyMyTickets] = useState<boolean>(isGeneralUser);

  const availableTechnicians = useMemo(() => {
    const set = new Set<string>(serverTechnicians);
    tickets.forEach((t) => {
      const tech = t.asignadoA || t.assignedTechnician;
      if (tech) set.add(tech);
    });
    return Array.from(set);
  }, [serverTechnicians, tickets]);

  const assignedToMeCount = useMemo(() => {
    if (!currentUser || !isTechnician) return 0;
    const norm = (v?: string) => (v || '').trim().toLowerCase();
    const myName = norm(currentUser.nombre);
    if (!myName) return 0;
    return tickets.filter((t) => {
      const assigned = norm(t.asignadoA || t.assignedTechnician);
      if (!assigned) return false;
      return assigned === myName || assigned.includes(myName) || myName.includes(assigned);
    }).length;
  }, [tickets, currentUser, isTechnician]);

  // When switching role, align default view, alert state, and filtering
  React.useEffect(() => {
    setOnlyMyTickets(isGeneralUser);
    if (!isAdmin && (activeSection === 'monitoring-rules' || activeSection === 'users-roles')) {
      setActiveSection('tickets');
    }
    if (!isTechnician && activeSection === 'assigned') {
      setActiveSection('tickets');
    }
    if (!isTechOrAdmin) {
      stopAlertSound();
      setLatestZabbixAlert(null);
      if (
        activeSection === 'thesis' ||
        activeSection === 'hosts' ||
        activeSection === 'assigned' ||
        activeSection === 'monitoring-rules' ||
        activeSection === 'users-roles'
      ) {
        setActiveSection('tickets');
      }
    }
  }, [currentUser?.rol]);

  // Sincronización en tiempo real con el backend de Webhooks de Zabbix y Vercel
  React.useEffect(() => {
    const handleIncomingTicketsList = (incoming: Ticket[]) => {
      const cleanedIncoming = incoming.map((t) => cleanAndEnrichTicket(t));
      setTickets((prev) => {
        const existingMap = new Map(prev.map((t) => [t.id, t]));
        const newTickets = cleanedIncoming.filter((t) => !existingMap.has(t.id));

        // Detect status/metric/duplicate/acknowledgment updates on existing tickets without re-playing sound
        let hasUpdates = false;
        const incomingById = new Map(cleanedIncoming.map((t) => [t.id, t]));
        const updatedPrev = prev.map((t) => {
          const match = incomingById.get(t.id);
          if (
            match &&
            (match.status !== t.status ||
              match.valorActual !== t.valorActual ||
              match.comments.length !== t.comments.length ||
              (match.duplicateAlertCount || 0) !== (t.duplicateAlertCount || 0) ||
              match.acknowledgedBy !== t.acknowledgedBy ||
              match.asignadoA !== t.asignadoA ||
              match.assignmentNote !== t.assignmentNote)
          ) {
            hasUpdates = true;
            // Preserve local acknowledgment and assignment note if server copy hasn't recorded it yet
            // Un ticket resuelto/cerrado localmente no debe reabrirse por el sondeo
            const locallyClosed =
              (t.status === 'resolved' || t.status === 'closed') &&
              match.status !== 'resolved' &&
              match.status !== 'closed';
            const commentIds = new Set(match.comments.map((c) => c.id));
            const mergedMatch: Ticket = {
              ...match,
              status: locallyClosed ? t.status : match.status,
              comments: [...match.comments, ...t.comments.filter((c) => !commentIds.has(c.id))],
              acknowledgedBy: match.acknowledgedBy || t.acknowledgedBy,
              acknowledgedAt: match.acknowledgedAt || t.acknowledgedAt,
              asignadoA: match.asignadoA || t.asignadoA,
              assignedTechnician: match.assignedTechnician || t.assignedTechnician,
              assignmentNote: match.assignmentNote || t.assignmentNote,
              assignedBy: match.assignedBy || t.assignedBy,
              assignedAt: match.assignedAt || t.assignedAt,
            };
            setLatestZabbixAlert((curr) => (curr && curr.id === mergedMatch.id ? mergedMatch : curr));
            return mergedMatch;
          }
          return t;
        });

        if (newTickets.length > 0) {
          // Solo alertar con sonido + banner si hay sesión de TECNICO o ADMIN y nunca repetir el mismo ticket
          if (isTechOrAdminRef.current) {
            const alertCandidate = newTickets.find(
              (t) =>
                t.origen === 'AUTOMATICO' &&
                !t.acknowledgedBy &&
                t.status !== 'resolved' &&
                t.status !== 'closed' &&
                !alertedTicketIdsRef.current.has(t.id)
            );
            if (alertCandidate) {
              alertedTicketIdsRef.current.add(alertCandidate.id);
              setLatestZabbixAlert(alertCandidate);
              startAlertSound();
              setActiveSection('tickets');
              setOrigenFilter('all');
              setPriorityFilter('all');
              setStatusFilter('all');
              setAssignedFilter('all');
              setSearchQuery('');
              setOnlyMyTickets(false);
            }

            newTickets.forEach((t) => {
              if (
                t.sinistroZonal ||
                t.outageCause === 'CORTE_ELECTRICO_MASIVO' ||
                t.telemetriaZabbix?.probableCausa === 'CORTE_ELECTRICO_MASIVO' ||
                (t.priority === 'urgent' && t.casoNumero === 1)
              ) {
                setCriticalBlackoutAlert({
                  ticket: t,
                  schoolName: t.schoolName,
                  ugel: t.ugel,
                  probableCausa: t.telemetriaZabbix?.probableCausa || 'CORTE_ELECTRICO_MASIVO',
                });
                setPhoneTargetSchool(t.schoolName);
              }
            });
          }
          return [...newTickets, ...updatedPrev];
        }
        return hasUpdates ? updatedPrev : prev;
      });
    };

    let hiddenTicks = 0;
    const fetchRecentWebhookTickets = async () => {
      // 1. Fetch from local / current origin backend (/api/tickets/recent)
      try {
        if (!tokenRef.current) return;
        // Con la pestaña oculta se consulta cada 10 s en vez de 2,5 s (la alerta sonora sigue llegando)
        hiddenTicks = typeof document !== 'undefined' && document.hidden ? hiddenTicks + 1 : 0;
        if (hiddenTicks % 4 !== 0 && hiddenTicks > 0) return;
        const res = await fetch('/api/tickets/recent', {
          headers: { Authorization: `Bearer ${tokenRef.current}` },
        });
        if (res.ok) {
          const data = await res.json();
          const list = Array.isArray(data.tickets)
            ? data.tickets
            : Array.isArray(data.recentTickets)
            ? data.recentTickets
            : [];
          if (list.length > 0) {
            setZabbixWebhookEventCount(data.count || data.recentCount || list.length);
            handleIncomingTicketsList(list as Ticket[]);
          }
        }
      } catch {}

    };

    fetchRecentWebhookTickets();
    // Ciclo de sondeo de 2,5 s, igual al declarado en el informe (3.3)
    const interval = setInterval(fetchRecentWebhookTickets, 2500);
    return () => clearInterval(interval);
  }, []);

  // Priority sandbox tester in Priorities tab
  const [sandboxPriority, setSandboxPriority] = useState<Priority>('high');

  // Critical Blackout / Silent Disconnection Alert for Administrator
  const [criticalBlackoutAlert, setCriticalBlackoutAlert] = useState<{
    ticket: Ticket;
    schoolName: string;
    ugel: string;
    probableCausa?: string;
  } | null>(null);

  const [isPhoneModalOpen, setIsPhoneModalOpen] = useState(false);
  const [phoneTargetSchool, setPhoneTargetSchool] = useState<string>('I.E. Antenor Orrego Espinoza');

  // Sincroniza con el servidor para que el resto de usuarios vea el cambio.
  // Si el servidor no responde, el cambio queda en este navegador como antes.
  const syncTicketToServer = async (method: 'POST' | 'PATCH', url: string, body: unknown) => {
    if (!token) return null;
    try {
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      return res.ok && data?.success ? (data.ticket as Ticket) : null;
    } catch {
      return null;
    }
  };

  const handleAddNewTicket = (newTicket: Ticket) => {
    setTickets((prev) => [newTicket, ...prev]);
    if (newTicket.origen === 'MANUAL') {
      syncTicketToServer('POST', '/api/tickets', newTicket).then((saved) => {
        if (saved) {
          const merged = cleanAndEnrichTicket(saved);
          setTickets((prev) => prev.map((t) => (t.id === newTicket.id ? merged : t)));
        }
      });
    }

    // If it's a critical blackout / silent disconnection, alert the Network Administrator
    if (
      newTicket.sinistroZonal ||
      newTicket.outageCause === 'CORTE_ELECTRICO_MASIVO' ||
      newTicket.telemetriaZabbix?.probableCausa === 'CORTE_ELECTRICO_MASIVO'
    ) {
      setCriticalBlackoutAlert({
        ticket: newTicket,
        schoolName: newTicket.schoolName,
        ugel: newTicket.ugel,
        probableCausa: newTicket.telemetriaZabbix?.probableCausa || 'CORTE_ELECTRICO_MASIVO',
      });
      setPhoneTargetSchool(newTicket.schoolName);
    }
  };

  const handleLogCallToTicket = (ticketId: string, logMessage: string) => {
    setTickets((prev) =>
      prev.map((t) => {
        if (t.id === ticketId) {
          const updated: Ticket = {
            ...t,
            status: t.status === 'open' ? 'in_progress' : t.status,
            comments: [
              ...t.comments,
              {
                id: `c-call-${Date.now()}`,
                author: currentUser?.nombre || 'Administrador de Red NOC',
                role: 'Llamada de Contingencia',
                text: logMessage,
                timestamp: new Date().toISOString().replace('T', ' ').substring(0, 16),
              },
            ],
          };
          if (selectedTicket?.id === ticketId) {
            setSelectedTicket(updated);
          }
          if (criticalBlackoutAlert?.ticket.id === ticketId) {
            setCriticalBlackoutAlert({
              ...criticalBlackoutAlert,
              ticket: updated,
            });
          }
          return updated;
        }
        return t;
      })
    );
  };

  const handleUpdateTicket = (updated: Ticket) => {
    const previous = tickets.find((t) => t.id === updated.id);
    setTickets((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    setSelectedTicket(updated);
    if (previous) {
      const knownIds = new Set(previous.comments.map((c) => c.id));
      const newComments = updated.comments.filter((c) => !knownIds.has(c.id));
      const patch: Record<string, unknown> = {};
      if (newComments.length) patch.newComments = newComments;
      if (updated.status !== previous.status) patch.status = updated.status;
      if (updated.priority !== previous.priority) patch.priority = updated.priority;
      if (updated.resolutionNotes !== previous.resolutionNotes) patch.resolutionNotes = updated.resolutionNotes;
      if (Object.keys(patch).length) {
        syncTicketToServer('PATCH', `/api/tickets/${encodeURIComponent(updated.id)}`, patch);
      }
    }
  };

  // Automated trigger from network telemetry simulation
  const triggerSimulatedNetworkAlert = () => {
    const now = new Date();
    const formattedDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(
      now.getMinutes()
    ).padStart(2, '0')}`;

    const newAutoTicket: Ticket = {
      id: `t-auto-${Date.now()}`,
      code: `TK-${now.getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
      title: 'Desconexión de Puerto Gi0/12 en Switch Troncal (VLAN 30)',
      titulo: 'Desconexión de Puerto Gi0/12 en Switch Troncal (VLAN 30)',
      description: 'El sistema de supervisión de red detectó estado DOWN en la interfaz de red del Laboratorio AIP 2. Se interrumpieron 24 PCs clientes del aula.',
      descripcion: 'El sistema de supervisión de red detectó estado DOWN en la interfaz de red del Laboratorio AIP 2.',
      origen: 'AUTOMATICO',
      priority: 'high',
      status: 'open',
      category: 'networking_connectivity',
      ugel: 'Mesa de Ayuda',
      sede: 'Sede Miraflores - Switch de Distribución',
      schoolName: 'I.E. Juana Alarco de Dammert (Miraflores)',
      reporterUserId: 'usr-4',
      reporterName: 'Sensor de Red Automatizado (VLAN 30)',
      reporterRole: 'Monitoreo Proactivo de Red',
      reporterEmail: 'telemetria@netaula.edu.pe',
      classroomLab: 'Laboratorio AIP 2 (Pabellón B)',
      createdAt: formattedDate,
      slaTargetHours: 8,
      assignedTechnician: 'Ing. Leonardo Granados Ortega',
      comments: [
        {
          id: `c-${Date.now()}`,
          author: 'Sistema de Telemetría de Red',
          role: 'Integración Automatizada',
          text: 'Falla de red detectada automáticamente. Incidencia generada de forma predictiva según arquitectura de red.',
          timestamp: formattedDate,
        },
      ],
    };

    setTickets([newAutoTicket, ...tickets]);
  };

  const handleAcknowledgeAlert = async (alertTicket: Ticket) => {
    stopAlertSound();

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
    const ackAt = `${map.year}-${map.month}-${map.day} ${map.hour}:${map.minute}:${map.second} (GMT-5)`;
    const ackBy = currentUser?.nombre || 'Técnico TI';

    const updatedTicket: Ticket = {
      ...alertTicket,
      acknowledgedBy: ackBy,
      acknowledgedAt: ackAt,
    };

    alertedTicketIdsRef.current.add(alertTicket.id);
    setTickets((prev) => prev.map((t) => (t.id === alertTicket.id ? updatedTicket : t)));
    setLatestZabbixAlert(null);
    setActiveSection('tickets');
    setSelectedTicket(updatedTicket);

    if (token) {
      try {
        await fetch(`/api/tickets/${encodeURIComponent(alertTicket.id)}/acknowledge`, {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${token}` },
        });
      } catch {
        // Ignorar si el ticket existe únicamente en caché local
      }
    }
  };

  const filteredTickets = tickets.filter((t) => {
    if (onlyMyTickets && currentUser && t.origen === 'MANUAL') {
      const isMine =
        t.reporterUserId === currentUser.id ||
        t.reporterEmail.toLowerCase() === currentUser.email.toLowerCase();
      if (!isMine) return false;
    }
    if (origenFilter !== 'all' && t.origen !== origenFilter) return false;
    if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
    if (statusFilter !== 'all' && t.status !== statusFilter) return false;
    if (assignedFilter !== 'all') {
      const assignedName = t.asignadoA || t.assignedTechnician || '';
      if (assignedFilter === 'unassigned') {
        if (assignedName) return false;
      } else if (assignedFilter === 'mine') {
        if (!currentUser || assignedName !== currentUser.nombre) return false;
      } else if (assignedName !== assignedFilter) {
        return false;
      }
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const match =
        t.title.toLowerCase().includes(q) ||
        t.code.toLowerCase().includes(q) ||
        t.schoolName.toLowerCase().includes(q) ||
        t.reporterName.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q);
      if (!match) return false;
    }
    return true;
  });

  const getPriorityBadge = (p: Priority) => {
    const conf = PRIORITY_CONFIGS[p];
    return (
      <span
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-semibold border ${conf.badgeBg}`}
      >
        <span>
          {conf.label} ({conf.englishLabel})
        </span>
        <span className="font-mono text-[10px]">· {conf.slaHours}h</span>
      </span>
    );
  };

  const getStatusBadge = (s: TicketStatus) => {
    switch (s) {
      case 'open':
        return (
          <span className="text-xs font-medium text-slate-700 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded">
            Abierto
          </span>
        );
      case 'vmware_testing':
        return (
          <span className="text-xs font-medium text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded flex items-center gap-1">
            <Wrench className="w-3 h-3" />
            <span>En Diagnóstico</span>
          </span>
        );
      case 'in_progress':
        return (
          <span className="text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded">
            En Progreso
          </span>
        );
      case 'resolved':
        return (
          <span className="text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3" />
            <span>Resuelto</span>
          </span>
        );
      case 'closed':
        return (
          <span className="text-xs font-medium text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
            Cerrado
          </span>
        );
    }
  };

  // Si no hay sesión iniciada, mostrar la Pantalla de Inicio / Acceso Institucional primero
  if (!currentUser) {
    return <LoginPortal />;
  }

  return (
    <div className="min-h-screen bg-[#f6f7fb] text-slate-900 flex flex-col md:flex-row font-sans">
      {/* Mobile Header Bar */}
      <div className="md:hidden flex items-center justify-between px-4 py-3 bg-marca text-white sticky top-0 z-40 shadow-xs">
        <div className="flex items-center gap-2.5">
          <button
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            className="p-2 rounded-lg text-white hover:bg-white/10 transition-colors cursor-pointer"
            aria-label="Abrir menú"
          >
            {isMobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
          <div className="flex items-center gap-2">
            <NetAulaLogo variant="blanco" className="w-8 h-8 shrink-0" />
            <div>
              <NetAulaWordmark dark className="text-sm block leading-none" />
              <span className="text-[10px] text-lima font-semibold">Mesa de ayuda TI</span>
            </div>
          </div>
        </div>
        <button
          onClick={() => setIsNewTicketModalOpen(true)}
          className="p-2 bg-lima text-tinta rounded-lg hover:brightness-95 transition shadow-xs cursor-pointer"
          title="Nuevo Ticket"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>

      {/* Mobile Backdrop Overlay */}
      {isMobileMenuOpen && (
        <div
          onClick={() => setIsMobileMenuOpen(false)}
          className="md:hidden fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-xs"
        />
      )}

      {/* Left Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 lg:w-72 bg-white border-r border-slate-200 flex flex-col justify-between transition-transform duration-200 ease-in-out md:static md:translate-x-0 md:h-screen md:sticky md:top-0 shrink-0 ${
          isMobileMenuOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full md:shadow-none'
        }`}
      >
        {/* Sidebar Header / Brand */}
        <div className="relative overflow-hidden p-5 bg-marca text-white">
          {/* Eco de la N de red del inicio */}
          <svg viewBox="0 0 64 64" aria-hidden="true" className="pointer-events-none absolute -right-12 -top-12 w-36 opacity-15">
            <path d="M19 46V15l26 31V15" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="45" cy="46" r="4" fill="#ff5b3a" />
            <circle cx="19" cy="46" r="4" fill="#c6ff3d" />
          </svg>
          <div className="relative flex items-center justify-between mb-3.5">
            <div className="flex items-center gap-2.5">
              <NetAulaLogo variant="blanco" className="w-10 h-10 shrink-0" />
              <div>
                <h1 className="text-lg leading-tight">
                  <NetAulaWordmark dark />
                </h1>
                <p className="text-[11px] font-semibold text-lima leading-tight">
                  Conecta · Detecta · Resuelve
                </p>
              </div>
            </div>
            {/* Close button on mobile */}
            <button
              onClick={() => setIsMobileMenuOpen(false)}
              className="md:hidden p-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10 cursor-pointer"
              aria-label="Cerrar menú"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Telemetry Status badge & connection helper (Configurar solo ADMIN) */}
          {isAdmin ? (
            <button
              type="button"
              onClick={() => setIsZabbixModalOpen(true)}
              title="Ver URL y configuración para conectar Zabbix en VMware"
              className="relative w-full flex items-center justify-between px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-[11px] text-white transition-colors cursor-pointer text-left"
            >
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-lima animate-pulse shrink-0" />
                <span className="font-semibold">Telemetría Zabbix</span>
              </div>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-lima text-tinta font-mono">
                Configurar
              </span>
            </button>
          ) : (
            <div className="relative w-full flex items-center justify-between px-3 py-1.5 rounded-lg bg-white/10 border border-white/15 text-[11px] text-white">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-lima animate-pulse shrink-0" />
                <span className="font-semibold">Telemetría Zabbix</span>
              </div>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-lima text-tinta font-mono">
                Activo
              </span>
            </div>
          )}

          {/* Primary Action Button */}
          <button
            onClick={() => {
              setIsNewTicketModalOpen(true);
              setIsMobileMenuOpen(false);
            }}
            className="relative w-full mt-3.5 inline-flex items-center justify-center gap-2 px-3.5 py-2.5 text-xs font-bold text-tinta bg-lima hover:brightness-95 rounded-full transition shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{isGeneralUser ? 'Reportar Incidencia' : 'Nuevo Ticket'}</span>
          </button>
        </div>

        {/* Navigation items */}
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto text-xs font-semibold">
          <button
            onClick={() => {
              setActiveSection('tickets');
              setIsMobileMenuOpen(false);
            }}
            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition-colors cursor-pointer ${
              activeSection === 'tickets'
                ? 'bg-indigo-50 text-indigo-700 font-bold border border-indigo-200/70'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Layers className="w-4 h-4 text-indigo-500" />
              <span>Incidentes & Tickets</span>
            </div>
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
              activeSection === 'tickets' ? 'bg-indigo-200 text-indigo-900' : 'bg-slate-100 text-slate-600'
            }`}>
              {filteredTickets.length}
            </span>
          </button>

          {isTechnician && (
            <button
              onClick={() => {
                setActiveSection('assigned');
                setIsMobileMenuOpen(false);
              }}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition-colors cursor-pointer ${
                activeSection === 'assigned'
                  ? 'bg-indigo-50 text-indigo-700 font-bold border border-indigo-200/70'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <UserCheck className="w-4 h-4 text-indigo-600" />
                <span>Mis Tickets Asignados</span>
              </div>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                activeSection === 'assigned'
                  ? 'bg-indigo-200 text-indigo-900'
                  : assignedToMeCount > 0
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-slate-100 text-slate-600'
              }`}>
                {assignedToMeCount}
              </span>
            </button>
          )}

          {(isAdmin || isTechnician) && (
            <button
              onClick={() => {
                setActiveSection('hosts');
                setIsMobileMenuOpen(false);
              }}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition-colors cursor-pointer ${
                activeSection === 'hosts'
                  ? 'bg-indigo-50 text-indigo-700 font-bold border border-indigo-200/70'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Activity className="w-4 h-4 text-emerald-600" />
                <span>Red y Equipos</span>
              </div>
              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800">
                En vivo
              </span>
            </button>
          )}

          {isAdmin && (
            <>
              <button
                onClick={() => {
                  setActiveSection('users-roles');
                  setIsMobileMenuOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition-colors cursor-pointer ${
                  activeSection === 'users-roles'
                    ? 'bg-rose-50 text-rose-700 font-bold border border-rose-200/70'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Users className="w-4 h-4 text-rose-600" />
                  <span>TÉCNICOS A DISPOSICIÓN</span>
                </div>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800">
                  Admin
                </span>
              </button>

              <button
                onClick={() => {
                  setActiveSection('monitoring-rules');
                  setIsMobileMenuOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition-colors cursor-pointer ${
                  activeSection === 'monitoring-rules'
                    ? 'bg-rose-50 text-rose-700 font-bold border border-rose-200/70'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-rose-600" />
                  <span>Reglas de Monitoreo</span>
                </div>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800">
                  Admin
                </span>
              </button>
            </>
          )}

          <button
            onClick={() => {
              setActiveSection('packet-tracer');
              setIsMobileMenuOpen(false);
            }}
            className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl transition-colors cursor-pointer ${
              activeSection === 'packet-tracer'
                ? 'bg-indigo-50 text-indigo-700 font-bold border border-indigo-200/70'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Network className="w-4 h-4 text-indigo-500" />
            <span>Topología Packet Tracer</span>
          </button>

          <button
            onClick={() => {
              setActiveSection('siniestros');
              setIsMobileMenuOpen(false);
            }}
            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition-colors cursor-pointer ${
              activeSection === 'siniestros'
                ? 'bg-red-50 text-red-700 font-bold border border-red-200/70'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Radio className="w-4 h-4 text-red-500 animate-pulse" />
              <span>Monitoreo & Siniestros</span>
            </div>
            <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
          </button>

          <button
            onClick={() => {
              setActiveSection('distritos-report');
              setIsMobileMenuOpen(false);
            }}
            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition-colors cursor-pointer ${
              activeSection === 'distritos-report'
                ? 'bg-indigo-50 text-indigo-700 font-bold border border-indigo-200/70'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <BarChart3 className="w-4 h-4 text-indigo-500" />
              <span>Fallas por Distrito</span>
            </div>
            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-100 text-indigo-700">
              7
            </span>
          </button>

          <button
            onClick={() => {
              setActiveSection('priorities');
              setIsMobileMenuOpen(false);
            }}
            className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl transition-colors cursor-pointer ${
              activeSection === 'priorities'
                ? 'bg-indigo-50 text-indigo-700 font-bold border border-indigo-200/70'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Sliders className="w-4 h-4 text-indigo-500" />
            <span>{isGeneralUser ? 'Guía de Prioridades SLA' : 'Matriz de Prioridades SLA'}</span>
          </button>

          <button
            onClick={() => {
              setActiveSection('architecture');
              setIsMobileMenuOpen(false);
            }}
            className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl transition-colors cursor-pointer ${
              activeSection === 'architecture'
                ? 'bg-indigo-50 text-indigo-700 font-bold border border-indigo-200/70'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Server className="w-4 h-4 text-indigo-500" />
            <span>{isGeneralUser ? 'Memoria del Proyecto' : 'Arquitectura del Sistema'}</span>
          </button>

          <button
            onClick={() => {
              setActiveSection('faq');
              setIsMobileMenuOpen(false);
            }}
            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition-colors cursor-pointer ${
              activeSection === 'faq'
                ? 'bg-indigo-50 text-indigo-700 font-bold border border-indigo-200/70'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <HelpCircle className="w-4 h-4 text-indigo-500" />
              <span>Preguntas Frecuentes (FAQ)</span>
            </div>
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
              activeSection === 'faq' ? 'bg-indigo-200 text-indigo-900' : 'bg-slate-100 text-slate-600'
            }`}>
              8
            </span>
          </button>
        </nav>

        {/* User Footer Profile & Actions */}
        <div className="p-3 border-t border-slate-200 space-y-2.5 bg-slate-50/70">
          <div className="p-2.5 rounded-xl bg-white border border-slate-200 flex items-center gap-2.5">
            <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs text-white shrink-0 ${
              currentUser?.rol === 'ADMIN' ? 'bg-rose-600' : 'bg-emerald-600'
            }`}>
              {currentUser?.nombre?.charAt(0) || 'U'}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold text-slate-800 truncate leading-tight">
                {currentUser?.nombre}
              </p>
              <p className="text-[10px] text-slate-400 font-medium truncate mt-0.5">
                {currentUser?.rol === 'ADMIN'
                  ? 'Coordinador / Admin'
                  : currentUser?.rol === 'TECNICO'
                  ? 'Técnico TI'
                  : currentUser?.rol === 'DOCENTE'
                  ? 'Docente'
                  : 'Alumno'}{' '}
                · Mesa de Ayuda
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => setIsShareModalOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold transition-colors cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Equipo</span>
            </button>

            <button
              onClick={() => {
                stopAlertSound();
                setLatestZabbixAlert(null);
                logout();
              }}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Salir</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 min-h-screen">
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
          {/* Señal de Alerta en Tiempo Real (Triggered automatically from VMware Zabbix) */}
          {latestZabbixAlert && (
            <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
              <div className="bg-white rounded-3xl max-w-lg w-full shadow-2xl border-2 border-red-500 overflow-hidden scale-100 animate-in zoom-in-95 duration-200">
                {/* Header with Beacon Alert */}
                <div className="bg-gradient-to-r from-red-600 via-rose-600 to-red-700 p-6 text-white text-center relative overflow-hidden">
                  <div className="absolute -right-6 -top-6 w-32 h-32 bg-white/10 rounded-full blur-xl pointer-events-none" />
                  <div className="w-14 h-14 mx-auto rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center mb-3 shadow-inner ring-4 ring-white/30 animate-pulse">
                    <Bell className="w-7 h-7 text-white" />
                  </div>
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/20 text-white text-[11px] font-bold uppercase tracking-wider mb-2">
                    <Radio className="w-3.5 h-3.5 animate-ping text-white" />
                    <span>Señal de Alerta en Tiempo Real</span>
                  </div>
                  <h3 className="text-xl font-black text-white leading-tight">
                    Falla Detectada desde VMware Zabbix
                  </h3>
                  <p className="text-xs text-red-100 mt-1">
                    Evento recibido y procesado por el Webhook de NetAula
                  </p>
                </div>

                {/* Body Details */}
                <div className="p-6 space-y-4">
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                      <span className="text-xs font-medium text-slate-500">Ticket Generado</span>
                      <span className="font-mono text-xs font-bold text-red-600 bg-red-50 border border-red-200 px-2.5 py-0.5 rounded-full">
                        {latestZabbixAlert.code}
                      </span>
                    </div>

                    {/* Banner de Caso detectado si corresponde */}
                    {latestZabbixAlert.casoNumero && (
                      <div className="p-3 rounded-xl bg-gradient-to-r from-indigo-50 via-purple-50 to-indigo-50 border border-indigo-200/80 shadow-xs">
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-600 text-white uppercase tracking-wider">
                            ★ {latestZabbixAlert.casoNombre || `Caso ${latestZabbixAlert.casoNumero}`}
                          </span>
                          <span className="text-[10px] font-mono font-bold text-indigo-700">
                            Detección Automática
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Sincronización Horaria y Distrito */}
                    <div className="grid grid-cols-2 gap-2 text-xs bg-amber-50/80 p-3 rounded-xl border border-amber-200">
                      <div>
                        <span className="text-[10px] uppercase font-bold text-amber-800 flex items-center gap-1">
                          <Clock className="w-3 h-3 text-amber-600" />
                          <span>Hora Máquina Virtual (VM)</span>
                        </span>
                        <span className="font-mono font-bold text-slate-900 block mt-0.5 text-xs">
                          {latestZabbixAlert.horaIncidenciaVM || latestZabbixAlert.vmTimestamp || latestZabbixAlert.createdAt}
                        </span>
                        <span className="text-[10px] text-amber-700 font-medium block">
                          GMT-5 (UTC-5 Perú / VMware)
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase font-bold text-amber-800 flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-amber-600" />
                          <span>Distrito</span>
                        </span>
                        <span className="font-bold text-slate-900 block mt-0.5 text-xs">
                          {latestZabbixAlert.distrito || 'Miraflores'}
                        </span>
                        <span className="text-[10px] text-amber-700 font-medium block">
                          {latestZabbixAlert.tipoFalla || 'Hardware Aula / AIP'}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <span className="text-[10px] uppercase font-bold text-slate-400 block">Equipo / Host</span>
                        <span className="font-semibold text-slate-800">
                          {latestZabbixAlert.hostName || latestZabbixAlert.reporterName || 'PC-ALUMNO-01'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase font-bold text-slate-400 block">IP / Ubicación</span>
                        <span className="font-mono font-medium text-slate-700">{latestZabbixAlert.classroomLab || '192.168.30.101'}</span>
                      </div>
                    </div>

                    <div className="text-xs">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">Título de la Incidencia</span>
                      <span className="font-bold text-slate-900 leading-snug block mt-0.5 text-sm">
                        {latestZabbixAlert.title}
                      </span>
                    </div>

                    <div className="text-xs">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">Métrica y Detalle de la Falla</span>
                      <p className="text-slate-600 text-xs mt-0.5 leading-relaxed bg-white p-2.5 rounded-xl border border-slate-200">
                        {latestZabbixAlert.description}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-xs font-medium text-slate-500">Prioridad Asignada:</span>
                      <div className="flex items-center gap-2">
                        {(latestZabbixAlert.duplicateAlertCount || 0) > 0 && (
                          <span className="text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-full bg-purple-100 text-purple-900 border border-purple-300">
                            +{latestZabbixAlert.duplicateAlertCount} duplicado(s)
                          </span>
                        )}
                        <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200 uppercase">
                          {PRIORITY_CONFIGS[latestZabbixAlert.priority].label} · SLA &lt; {latestZabbixAlert.slaTargetHours}h
                        </span>
                      </div>
                    </div>
                  </div>

                  <p className="text-center text-[11px] text-slate-500 font-medium">
                    Al pulsar Aceptar se detendrá el aviso sonoro y se abrirá la ficha del ticket.
                  </p>
                </div>

                {/* Footer with ONLY the "Aceptar" button */}
                <div className="p-5 bg-slate-50 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => handleAcknowledgeAlert(latestZabbixAlert)}
                    className="w-full py-3.5 px-6 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm tracking-wide shadow-lg shadow-slate-900/20 active:scale-[0.99] transition-all cursor-pointer flex items-center justify-center gap-2"
                  >
                    <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                    <span>Aceptar</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Emergency Alert for Network Administrator and Operations Staff */}
          {criticalBlackoutAlert && (
            <div className="p-5 rounded-2xl bg-gradient-to-r from-red-950 via-slate-900 to-red-950 text-white border-2 border-red-500 shadow-2xl relative overflow-hidden">
              <div className="absolute right-0 top-0 w-80 h-80 bg-red-600/20 rounded-full blur-3xl pointer-events-none" />
              <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                <div className="flex items-start gap-3.5">
                  <div className="w-12 h-12 rounded-2xl bg-red-600 text-white flex items-center justify-center shrink-0 shadow-lg shadow-red-600/50">
                    <ZapOff className="w-6 h-6 animate-pulse" />
                  </div>
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-full bg-red-600 text-white text-[11px] font-bold tracking-wide animate-pulse flex items-center gap-1">
                        <Radio className="w-3 h-3" />
                        <span>ALERTA CRÍTICA · INTERRUPCIÓN GENERAL DE RED</span>
                      </span>
                      <span className="font-mono text-xs text-red-300 font-bold">
                        {criticalBlackoutAlert.ticket.code}
                      </span>
                      <span className="text-xs text-slate-400">·</span>
                      <span className="text-xs font-semibold text-amber-300">
                        SLA: &lt; 2 Horas (Prioridad Urgente)
                      </span>
                    </div>
                    <h2 className="text-base font-bold text-white">
                      {criticalBlackoutAlert.ticket.title}
                    </h2>
                    <p className="text-xs text-slate-300 leading-relaxed max-w-3xl">
                      Se confirmó la desconexión total y pérdida de telemetría en <strong>{criticalBlackoutAlert.schoolName}</strong> ({criticalBlackoutAlert.ugel}). La sede se encuentra incomunicada por red de datos.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap lg:flex-col gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setPhoneTargetSchool(criticalBlackoutAlert.schoolName);
                      setIsPhoneModalOpen(true);
                    }}
                    className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-lg shadow-emerald-900/50 flex items-center justify-center gap-2 cursor-pointer transition-colors"
                  >
                    <PhoneCall className="w-4 h-4 animate-bounce" />
                    <span>Llamada Telefónica al Colegio</span>
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedTicket(criticalBlackoutAlert.ticket)}
                      className="flex-1 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <span>Ver Ficha Ticket</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setCriticalBlackoutAlert(null)}
                      className="px-3 py-1.5 rounded-xl bg-slate-900/80 hover:bg-slate-800 text-slate-400 hover:text-white text-xs font-medium border border-slate-800 cursor-pointer transition-colors"
                    >
                      Reconocer
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Section 1: Tickets & Incidents Management */}
          {activeSection === 'tickets' && (
            <div className="space-y-6">
              {/* Top Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Panel Principal · Incidentes & Tickets
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[11px] bg-indigo-100 text-indigo-800 font-bold">
                    {filteredTickets.length} registros
                  </span>
                </div>
              </div>
                  {/* Active User Role Banner */}
                  <div className="relative overflow-hidden p-4 rounded-2xl bg-marca text-white">
                <svg viewBox="0 0 64 64" aria-hidden="true" className="pointer-events-none absolute right-40 -top-10 w-44 opacity-20 hidden sm:block">
                  <path d="M19 46V15l26 31V15" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
                  <circle cx="19" cy="46" r="4" fill="#c6ff3d" />
                  <circle cx="45" cy="46" r="4" fill="#ff5b3a" />
                </svg>
                <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 rounded-xl bg-white/15 text-lima">
                      {isGeneralUser ? (
                        <GraduationCap className="w-5 h-5" />
                      ) : isAdmin ? (
                        <ShieldCheck className="w-5 h-5" />
                      ) : (
                        <Wrench className="w-5 h-5" />
                      )}
                    </div>

                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-display font-bold text-white text-sm">
                          {currentUser?.nombre}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-lima text-tinta">
                          {currentUser?.rolLabel}
                        </span>
                      </div>
                      <p className="text-white/80 mt-0.5">
                        {isGeneralUser
                          ? `${currentUser?.institucionSede} · Vista de usuario para registrar y seguir el estado de incidencias.`
                          : isAdmin
                          ? `${currentUser?.institucionSede} · Monitoreo centralizado de sedes y topología de red.`
                          : `${currentUser?.institucionSede} · Permisos de atención técnica y diagnóstico de incidentes.`}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {isGeneralUser ? (
                      <button
                        onClick={() => setOnlyMyTickets(!onlyMyTickets)}
                        className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer transition-colors ${
                          onlyMyTickets
                            ? 'bg-lima text-tinta shadow-xs'
                            : 'bg-white/10 border border-white/30 text-white hover:bg-white/20'
                        }`}
                      >
                        {onlyMyTickets ? '✓ Viendo sólo mis reportes' : 'Ver solo mis reportes'}
                      </button>
                    ) : (
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => setActiveSection('siniestros')}
                          title="Monitoreo de Siniestros Zonales e Interrupciones de Conectividad"
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full font-semibold bg-coral hover:brightness-95 text-white cursor-pointer shadow-xs transition"
                        >
                          <Radio className="w-3.5 h-3.5 animate-pulse" />
                          <span>Monitoreo de Siniestros</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Top Overview Banner */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 rounded-2xl bg-white border border-slate-200">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-indigo-700">
                      Mesa de Ayuda TI
                    </span>
                    <span className="text-xs text-slate-300">·</span>
                    <span className="text-xs font-medium text-emerald-600">SLA Automatizado Activo</span>
                  </div>
                  <h1 className="text-lg font-bold text-slate-900 mt-0.5">
                    {isGeneralUser ? 'Mis Incidentes y Solicitudes de Soporte' : 'Gestión y Triaje de Incidentes Tecnológicos'}
                  </h1>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {isGeneralUser
                      ? 'Consulte el avance de atención de sus solicitudes con clasificación por criticidad (Baja, Media, Alta, Urgente).'
                      : 'Categorización por criticidad, recepción de eventos de red y diagnóstico proactivo de infraestructura.'}
                  </p>
                </div>

                {/* Priority quick counter tabs */}
                <div className="flex items-center gap-2">
                  {(['low', 'medium', 'high', 'urgent'] as Priority[]).map((p) => {
                    const conf = PRIORITY_CONFIGS[p];
                    const count = tickets.filter((t) => t.priority === p).length;
                    const isFiltered = priorityFilter === p;
                    return (
                      <button
                        key={p}
                        onClick={() => setPriorityFilter(isFiltered ? 'all' : p)}
                        className={`px-3 py-1.5 rounded-lg border text-left cursor-pointer transition-all ${
                          isFiltered
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-slate-50 hover:bg-white text-slate-700'
                        }`}
                      >
                        <div className="text-[11px] font-semibold">{conf.label}</div>
                        <div className="text-xs font-bold font-mono tabular-nums">{count}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Filter and Search Bar */}
              <div className="p-4 rounded-xl bg-white border border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
                {/* Search */}
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Buscar por código, título, colegio o docente..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500"
                  />
                </div>

                {/* Filter controls */}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {/* Origen Filter */}
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500 font-medium">Origen:</span>
                    <select
                      value={origenFilter}
                      onChange={(e) => setOrigenFilter(e.target.value as 'all' | 'AUTOMATICO' | 'MANUAL')}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 font-medium cursor-pointer"
                    >
                      <option value="all">Todos los orígenes</option>
                      <option value="MANUAL">Manual (Docente)</option>
                      <option value="AUTOMATICO">Automático (Telemetría de Red)</option>
                    </select>
                  </div>

                  {/* Priority Filter */}
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500 font-medium">Prioridad:</span>
                    <select
                      value={priorityFilter}
                      onChange={(e) => setPriorityFilter(e.target.value as 'all' | Priority)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 font-medium cursor-pointer"
                    >
                      <option value="all">Todas ({tickets.length})</option>
                      <option value="low">Baja / Low (&lt; 48h)</option>
                      <option value="medium">Media / Medium (&lt; 24h)</option>
                      <option value="high">Alta / High (&lt; 8h)</option>
                      <option value="urgent">Urgente / Urgent (&lt; 2h)</option>
                    </select>
                  </div>

                  {/* Status Filter */}
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500 font-medium">Estado:</span>
                    <select
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value as 'all' | TicketStatus)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 font-medium cursor-pointer"
                    >
                      <option value="all">Todos</option>
                      <option value="open">Abiertos</option>
                      <option value="vmware_testing">En Diagnóstico</option>
                      <option value="in_progress">En Progreso</option>
                      <option value="resolved">Resueltos</option>
                    </select>
                  </div>

                  {/* Assigned Technician Filter */}
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500 font-medium">Asignado:</span>
                    <select
                      value={assignedFilter}
                      onChange={(e) => setAssignedFilter(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 font-medium cursor-pointer"
                    >
                      <option value="all">Todos</option>
                      <option value="unassigned">Sin asignar</option>
                      {isTechOrAdmin && <option value="mine">Asignados a mí</option>}
                      {availableTechnicians.map((techName) => (
                        <option key={techName} value={techName}>
                          {techName}
                        </option>
                      ))}
                    </select>
                  </div>

                  {(priorityFilter !== 'all' || statusFilter !== 'all' || origenFilter !== 'all' || assignedFilter !== 'all' || searchQuery) && (
                    <button
                      onClick={() => {
                        setPriorityFilter('all');
                        setStatusFilter('all');
                        setOrigenFilter('all');
                        setAssignedFilter('all');
                        setSearchQuery('');
                      }}
                      className="px-2.5 py-1.5 text-slate-500 hover:text-slate-900 text-xs font-medium cursor-pointer"
                    >
                      Restablecer
                    </button>
                  )}
                </div>
              </div>

              {/* Tickets Table / List */}
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
                <div className="px-6 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs font-semibold text-slate-600">
                  <span>Lista de Solicitudes y Tickets de Soporte ({filteredTickets.length})</span>
                  <span className="text-slate-400 font-normal">Haga clic en una fila para gestionar el incidente</span>
                </div>

                {filteredTickets.length === 0 ? (
                  <div className="p-12 text-center space-y-3">
                    <Info className="w-8 h-8 text-slate-400 mx-auto" />
                    <h3 className="text-sm font-semibold text-slate-900">
                      No se encontraron tickets con los filtros seleccionados
                    </h3>
                    <p className="text-xs text-slate-500 max-w-sm mx-auto">
                      Intente cambiar la prioridad seleccionada o registre un nuevo incidente usando el botón superior.
                    </p>
                    <button
                      onClick={() => {
                        setPriorityFilter('all');
                        setStatusFilter('all');
                        setOrigenFilter('all');
                        setAssignedFilter('all');
                        setSearchQuery('');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer"
                    >
                      Limpiar Filtros
                    </button>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {filteredTickets.map((ticket) => (
                      <div
                        key={ticket.id}
                        onClick={() => setSelectedTicket(ticket)}
                        className="p-4 hover:bg-slate-50/80 transition-colors cursor-pointer flex flex-col md:flex-row md:items-center justify-between gap-4"
                      >
                        {/* Left: Code, School, Title */}
                        <div className="space-y-1.5 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-slate-900 bg-slate-100 px-2 py-0.5 rounded">
                              {ticket.code}
                            </span>
                            {ticket.casoNumero && (
                              <span className={`font-mono text-[10px] font-bold px-2 py-0.5 rounded-md border flex items-center gap-1 shadow-xs ${
                                ticket.casoNumero === 1
                                  ? 'bg-rose-100 text-rose-800 border-rose-300'
                                  : ticket.casoNumero === 2
                                  ? 'bg-amber-100 text-amber-800 border-amber-300'
                                  : ticket.casoNumero === 4
                                  ? 'bg-orange-100 text-orange-800 border-orange-300'
                                  : 'bg-indigo-100 text-indigo-800 border-indigo-300'
                              }`}>
                                <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse" />
                                <span>Caso {ticket.casoNumero}: {ticket.casoNombre?.replace(/Caso \d:\s*/, '') || 'Demostración'}</span>
                              </span>
                            )}
                            {ticket.origen === 'AUTOMATICO' ? (
                              <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 border border-purple-200 flex items-center gap-0.5">
                                <Zap className="w-2.5 h-2.5 fill-current" />
                                <span>Telemetría de Red</span>
                              </span>
                            ) : (
                              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                                Manual
                              </span>
                            )}
                            {ticket.distrito && (
                              <>
                                <span className="text-slate-300">·</span>
                                <span className="inline-flex items-center gap-1 text-[11px] font-bold px-1.5 py-0.5 rounded bg-sky-50 text-sky-800 border border-sky-200">
                                  <MapPin className="w-2.5 h-2.5 text-sky-600" />
                                  <span>{ticket.distrito}</span>
                                </span>
                              </>
                            )}
                            <span className="text-slate-300">·</span>
                            <span className="text-xs text-slate-600">
                              {ticket.schoolName}
                            </span>
                            <span className="text-slate-300">·</span>
                            <span className="text-xs text-slate-400">
                              {ticket.classroomLab}
                            </span>
                          </div>

                          <h3 className="text-sm font-bold text-slate-900 hover:text-indigo-600 transition-colors">
                            {ticket.title}
                          </h3>

                          <p className="text-xs text-slate-500 line-clamp-1">
                            {ticket.description}
                          </p>

                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400 pt-1">
                            <span>Reportado por: {ticket.reporterName} ({ticket.reporterRole})</span>
                            <span>·</span>
                            <span className="font-mono inline-flex items-center gap-1 bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded text-[11px] font-semibold border border-slate-200">
                              <Clock className="w-3 h-3 text-indigo-500" />
                              <span>Hora VM: {ticket.horaIncidenciaVM || ticket.vmTimestamp || ticket.createdAt} (GMT-5 / UTC-5)</span>
                            </span>
                            {ticket.tipoFalla && (
                              <>
                                <span>·</span>
                                <span className="text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-100 font-semibold">
                                  {ticket.tipoFalla}
                                </span>
                              </>
                            )}
                            {ticket.origen === 'AUTOMATICO' && (
                              <>
                                <span>·</span>
                                {ticket.acknowledgedBy ? (
                                  <span className="text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 font-semibold">
                                    Aceptado por {ticket.acknowledgedBy}
                                  </span>
                                ) : (
                                  <span className="text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 font-semibold">
                                    Pendiente de aceptar
                                  </span>
                                )}
                              </>
                            )}
                            {(ticket.duplicateAlertCount || 0) > 0 && (
                              <>
                                <span>·</span>
                                <span className="font-mono text-purple-800 bg-purple-50 px-1.5 py-0.5 rounded border border-purple-200 font-bold">
                                  +{ticket.duplicateAlertCount} duplicado(s)
                                </span>
                              </>
                            )}
                            {(ticket.asignadoA || ticket.assignedTechnician) && (
                              <>
                                <span>·</span>
                                <span className="inline-flex items-center gap-1 text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200 font-semibold">
                                  <UserCheck className="w-3 h-3 text-indigo-500" />
                                  <span>Asignado: {ticket.asignadoA || ticket.assignedTechnician}</span>
                                </span>
                              </>
                            )}
                            {ticket.vmwareEnv && (
                              <>
                                <span>·</span>
                                <span className="inline-flex items-center gap-1 text-indigo-600 font-medium">
                                  <Server className="w-3 h-3" />
                                  <span>{ticket.vmwareEnv.hypervisor}</span>
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Right: Priority, Status, Action */}
                        <div className="flex items-center gap-3 shrink-0 self-end md:self-center">
                          <div className="flex flex-col items-end gap-1">
                            {getPriorityBadge(ticket.priority)}
                            {getStatusBadge(ticket.status)}
                          </div>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedTicket(ticket);
                            }}
                            className="px-3 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
                          >
                            <span>Atender</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Section: Mis Tickets Asignados (exclusivo para TECNICO) */}
          {activeSection === 'assigned' && isTechnician && currentUser && (
            <AssignedTicketsView
              currentUserName={currentUser.nombre}
              tickets={tickets}
              onSelectTicket={(t) => setSelectedTicket(t)}
              onGoToAllTickets={() => setActiveSection('tickets')}
            />
          )}

          {/* Section: Red y Equipos (solo ADMIN y TECNICO) */}
          {activeSection === 'hosts' && (isAdmin || isTechnician) && (
            <HostMonitorView
              token={token}
              onSelectTicket={(t) => setSelectedTicket(t)}
            />
          )}

          {/* Section: Gestionar Usuarios y Roles (estrictamente solo ADMIN) */}
          {activeSection === 'users-roles' && isAdmin && (
            <UserManagementView
              token={token}
              currentUser={currentUser}
              tickets={tickets}
              onSelectTicket={(t) => setSelectedTicket(t)}
              onUsersChanged={() => setTechniciansRefreshKey((k) => k + 1)}
            />
          )}

          {/* Section: Configurar Reglas de Monitoreo (estrictamente solo ADMIN) */}
          {activeSection === 'monitoring-rules' && isAdmin && (
            <MonitoringRulesView
              token={token}
              onOpenZabbixGuide={() => setIsZabbixModalOpen(true)}
            />
          )}

          {/* Section: Preguntas Frecuentes (FAQ) */}
          {activeSection === 'faq' && <FAQSection />}

          {/* Section: Cisco Packet Tracer Network Topology (TOPOLOGIA.pkt) */}
          {activeSection === 'packet-tracer' && (
            <PacketTracerTopology onTriggerNetworkIncident={handleAddNewTicket} />
          )}

          {/* Section 3: Priority Selector Showcase & SLA Guidelines */}
          {activeSection === 'priorities' && (
            <div className="space-y-6">
              <div className="p-5 rounded-2xl bg-white border border-slate-200">
                <div className="flex items-center gap-2">
                  <Sliders className="w-5 h-5 text-indigo-600" />
                  <h1 className="text-lg font-bold text-slate-900">
                    Selector de Nivel de Prioridad para Personal de TI (SLA Matrix)
                  </h1>
                </div>
                <p className="text-xs text-slate-500 mt-1 max-w-3xl">
                  Componente interactivo diseñado para categorizar incidentes en 4 niveles (Low, Medium, High, Urgent) conforme a las directivas tecnológicas de la DRELM y tiempos máximos de intervención de mesa de ayuda en instituciones educativas.
                </p>
              </div>

              {/* Live Interactive Sandbox */}
              <div className="p-6 rounded-2xl bg-white border border-slate-200 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      Demostración Interactiva del Selector de Prioridad
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Haga clic en cualquiera de las 4 tarjetas para probar el comportamiento reactivo y cálculo de SLA:
                    </p>
                  </div>
                  <button
                    onClick={() => setIsNewTicketModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Probar en Formulario de Ticket</span>
                  </button>
                </div>

                <PrioritySelector value={sandboxPriority} onChange={setSandboxPriority} />

                {/* Technical Breakdown of the selected Priority */}
                <div className="mt-4 p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2 text-xs">
                  <span className="font-bold text-slate-900 block">
                    Criterios Técnicos para Especialistas de Soporte:
                  </span>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-slate-700">
                    <div>
                      <strong>Tiempo Máximo de Primera Respuesta:</strong>{' '}
                      <span className="font-mono font-semibold">
                        {Math.max(1, Math.floor(PRIORITY_CONFIGS[sandboxPriority].slaHours / 4))} hora(s)
                      </span>
                    </div>
                    <div>
                      <strong>Tiempo Máximo de Solución Definitiva (SLA):</strong>{' '}
                      <span className="font-mono font-semibold text-indigo-600">
                        {PRIORITY_CONFIGS[sandboxPriority].slaHours} horas
                      </span>
                    </div>
                    <div className="md:col-span-2">
                      <strong>Impacto en Aulas de Innovación (AIP / CRT):</strong>{' '}
                      <span>{PRIORITY_CONFIGS[sandboxPriority].impactLevel}</span>
                    </div>
                    <div className="md:col-span-2">
                      <strong>Acción recomendada en infraestructura:</strong>{' '}
                      <span>
                        {sandboxPriority === 'urgent'
                          ? 'Acceso inmediato a consola remota del switch central, verificación de enlace de fibra y conmutación por error (Failover).'
                          : sandboxPriority === 'high'
                          ? 'Diagnóstico del switch de distribución del pabellón y reconfiguración de subred en el lote de computadoras afectadas.'
                          : sandboxPriority === 'medium'
                          ? 'Diagnóstico del puesto individual, verificación de cableado UTP Cat6 y ajuste de controlador de red.'
                          : 'Actualización programada de software educativo en el repositorio de la institución.'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Comparative Table of Priorities */}
              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200">
                  <h3 className="text-sm font-bold text-slate-900">
                    Tabla Comparativa de Prioridades de Mesa de Ayuda Escolar
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                      <tr>
                        <th className="px-6 py-3">Nivel (Esp / Eng)</th>
                        <th className="px-6 py-3">SLA Resolución</th>
                        <th className="px-6 py-3">Alcance de Alumnos</th>
                        <th className="px-6 py-3">Escenario Típico</th>
                        <th className="px-6 py-3">Canal de Escalamiento</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700">
                      <tr className="hover:bg-slate-50">
                        <td className="px-6 py-3 font-bold text-sky-700">Baja / Low</td>
                        <td className="px-6 py-3 font-mono font-semibold">&lt; 48 horas</td>
                        <td className="px-6 py-3">0 alumnos afectados</td>
                        <td className="px-6 py-3">Consultas de configuración de plantillas Scratch / Python.</td>
                        <td className="px-6 py-3">Mesa de ayuda digital / Correo</td>
                      </tr>
                      <tr className="hover:bg-slate-50">
                        <td className="px-6 py-3 font-bold text-emerald-700">Media / Medium</td>
                        <td className="px-6 py-3 font-mono font-semibold">&lt; 24 horas</td>
                        <td className="px-6 py-3">1 a 3 alumnos</td>
                        <td className="px-6 py-3">Puesto individual con parpadeo o equipo congelado en Lab AIP.</td>
                        <td className="px-6 py-3">Coordinador CIST local</td>
                      </tr>
                      <tr className="hover:bg-slate-50">
                        <td className="px-6 py-3 font-bold text-amber-700">Alta / High</td>
                        <td className="px-6 py-3 font-mono font-semibold">&lt; 8 horas</td>
                        <td className="px-6 py-3">Aula completa (30+ alumnos)</td>
                        <td className="px-6 py-3">Falla de switch de distribución o sin conexión a internet en AIP.</td>
                        <td className="px-6 py-3">Especialista TI presencial</td>
                      </tr>
                      <tr className="hover:bg-slate-50">
                        <td className="px-6 py-3 font-bold text-rose-700">Urgente / Urgent</td>
                        <td className="px-6 py-3 font-mono font-semibold">&lt; 2 horas</td>
                        <td className="px-6 py-3">Colegio completo / Jornada censal</td>
                        <td className="px-6 py-3">Caída del enlace principal de fibra durante evaluaciones MINEDU.</td>
                        <td className="px-6 py-3">Equipo de Guardia Rápida / Soporte</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Section: Zonal Blackout & Network Monitor */}
          {activeSection === 'siniestros' && (
            <ZonalBlackoutMonitor
              onAutoCreateTicket={handleAddNewTicket}
              onOpenTicket={(t) => setSelectedTicket(t)}
              existingTickets={tickets}
            />
          )}

          {/* Section: Dashboard Interactivo de Fallas por Distrito */}
          {activeSection === 'distritos-report' && (
            <DistrictFailureDashboard
              tickets={tickets}
              onSelectTicket={(t) => setSelectedTicket(t)}
            />
          )}

          {/* Section 4: Thesis Validation Panel */}
          {activeSection === 'thesis' && (
            <ThesisValidationPanel tickets={tickets} />
          )}

          {/* Section 5: Architecture & Systems Docs */}
          {activeSection === 'architecture' && (
            <ArchitectureDocs />
          )}
        </main>

        {/* Footer */}
        <footer className="mt-auto border-t border-slate-200 bg-white py-4 px-6 text-xs text-slate-500">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <NetAulaLogo className="w-5 h-5 shrink-0" />
              <span>
                <strong className="text-slate-700">NetAula</strong> · Mesa de ayuda TI y monitoreo de red para instituciones educativas
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span>© {new Date().getFullYear()} NetAula · Proyecto de Titulación CIBERTEC</span>
            </div>
          </div>
        </footer>
      </div>

      {/* Ticket Submission Modal */}
      <TicketSubmissionModal
        isOpen={isNewTicketModalOpen}
        onClose={() => setIsNewTicketModalOpen(false)}
        onSubmit={handleAddNewTicket}
      />

      {/* Ticket Details & Action Modal */}
      <TicketDetailModal
        ticket={selectedTicket}
        isOpen={selectedTicket !== null}
        onClose={() => setSelectedTicket(null)}
        onUpdateTicket={handleUpdateTicket}
        availableTechnicians={availableTechnicians}
      />

      {/* Share & Deployment Modal for the Team */}
      <ShareDeployModal
        isOpen={isShareModalOpen}
        onClose={() => setIsShareModalOpen(false)}
        onUsersChanged={() => setTechniciansRefreshKey((k) => k + 1)}
      />

      {/* Emergency Telephone Console for Administrator */}
      <EmergencyPhoneModal
        isOpen={isPhoneModalOpen}
        onClose={() => setIsPhoneModalOpen(false)}
        targetSchoolName={phoneTargetSchool}
        associatedTicket={criticalBlackoutAlert?.ticket || selectedTicket}
        onLogCallToTicket={handleLogCallToTicket}
      />

      {/* Zabbix & VMware Live Connection Setup Modal */}
      <ZabbixConnectionModal
        isOpen={isZabbixModalOpen}
        onClose={() => setIsZabbixModalOpen(false)}
        onTicketInjected={handleAddNewTicket}
      />
    </div>
  );
}
