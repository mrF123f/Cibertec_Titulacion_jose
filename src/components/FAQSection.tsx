import React, { useState } from 'react';
import {
  HelpCircle,
  Search,
  ChevronDown,
  ChevronUp,
  Server,
  Activity,
  Clock,
  ShieldCheck,
  Laptop,
  Network,
  Cpu,
  Layers,
  FileCode,
  CheckCircle2,
  AlertTriangle,
  Zap,
} from 'lucide-react';

interface FAQItem {
  id: string;
  category: 'monitoreo' | 'sla' | 'vmware' | 'operacion' | 'database';
  categoryLabel: string;
  question: string;
  answer: string;
  details?: string[];
}

const FAQ_ITEMS: FAQItem[] = [
  {
    id: 'faq-1',
    category: 'monitoreo',
    categoryLabel: 'Monitoreo Proactivo',
    question: '¿Cómo se generan automáticamente los tickets de incidentes en NetAula?',
    answer:
      'NetAula implementa una arquitectura orientada a eventos conectada al sistema de supervisión de red institucional. Cuando una computadora de laboratorio o equipo de red supera un umbral crítico configurado (por ejemplo, sobrecarga de CPU, saturación de RAM o pérdida de conectividad), el ticket se registra de forma automática.',
    details: [
      'La telemetría supervisa en tiempo real el estado y recursos de cada equipo.',
      'Al superarse un umbral crítico, el motor de reglas evalúa la prioridad correspondiente.',
      'NetAula clasifica la incidencia, evita duplicados si el problema persiste y notifica al técnico en pantalla.',
    ],
  },
  {
    id: 'faq-2',
    category: 'monitoreo',
    categoryLabel: 'Monitoreo Proactivo',
    question: '¿Cómo funcionan las alertas en vivo y la confirmación del técnico?',
    answer:
      'Cuando ingresa una incidencia automática nueva, los perfiles de Técnico y Administrador reciben un aviso sonoro acompañado de un banner con el título, prioridad y equipo afectado.',
    details: [
      'Al pulsar el botón «Aceptar», se detiene el aviso sonoro y se registra quién aceptó la alerta y la hora exacta.',
      'Si llegan eventos repetidos del mismo incidente mientras el ticket sigue abierto, solo se actualiza el contador de duplicados sin repetir el sonido.',
      'Si no hay un técnico conectado en ese momento, el ticket permanece visible como «Pendiente de aceptar».',
    ],
  },
  {
    id: 'faq-3',
    category: 'vmware',
    categoryLabel: 'VMware & Laboratorio',
    question: '¿Qué permite validar el banco de pruebas VMware dentro de cada ticket?',
    answer:
      'El módulo de pruebas permite al personal técnico simular y documentar la compatibilidad del entorno virtualizado utilizado en las Aulas de Innovación Pedagógica antes de desplegar cambios en producción:',
    details: [
      'Verifica recursos asignados (vCPU, memoria RAM, almacenamiento y estado de red).',
      'Comprueba el estado de VMware Tools y la conectividad de la estación virtual.',
      'Registra un informe con puntuación de compatibilidad y recomendaciones directamente en el historial del ticket.',
    ],
  },
  {
    id: 'faq-4',
    category: 'vmware',
    categoryLabel: 'VMware & Laboratorio',
    question: '¿Cómo se supervisa el estado de salud de cada equipo y switch en Red y Equipos?',
    answer:
      'La vista «Red y Equipos» agrupa automáticamente todos los eventos recibidos por equipo (PC, servidor o switch) y calcula su estado general en tiempo real.',
    details: [
      'El estado del equipo (OK, ADVERTENCIA o CAIDO) se determina automáticamente según su ticket abierto de mayor gravedad.',
      'Muestra las últimas lecturas reportadas (CPU, RAM o disco) junto con la hora de actualización y el listado de tickets asociados.',
    ],
  },
  {
    id: 'faq-5',
    category: 'sla',
    categoryLabel: 'Acuerdos SLA',
    question: '¿Cuáles son los niveles de prioridad y los tiempos máximos de respuesta (SLA)?',
    answer:
      'Los tiempos de resolución están alineados a las directivas tecnológicas institucionales para la atención oportuna en laboratorios y aulas:',
    details: [
      'Baja / Low (< 48 horas): Consultas de software educativo o ajustes menores que no interrumpen clases.',
      'Media / Medium (< 24 horas): Falla de un puesto individual en el laboratorio (1 a 3 alumnos afectados).',
      'Alta / High (< 8 horas): Aula completa sin red, switch de distribución saturado o caída de enlace (30+ alumnos afectados).',
      'Urgente / Urgent (< 2 horas): Caída de enlace troncal o interrupción general durante evaluaciones oficiales.',
    ],
  },
  {
    id: 'faq-6',
    category: 'sla',
    categoryLabel: 'Acuerdos SLA',
    question: '¿Cómo diferencia el sistema una falla aislada de un apagón masivo?',
    answer:
      'El motor de correlación de NetAula analiza los eventos simultáneos de telemetría. Si solo falla una dirección IP, se categoriza como falla local aislada. Si se detecta pérdida de señal en múltiples nodos de una misma zona o señales de corte eléctrico, el sistema activa la alerta crítica de interrupción general y habilita la consola de llamada telefónica de contingencia.',
  },
  {
    id: 'faq-7',
    category: 'operacion',
    categoryLabel: 'Operación del Sistema',
    question: '¿Qué funciones tiene cada rol dentro de NetAula?',
    answer:
      'NetAula implementa control de acceso basado en roles (RBAC) para ordenar la atención técnica:',
    details: [
      'Docentes y Alumnos: Crean reportes manuales de incidencias y realizan seguimiento de sus tickets.',
      'Técnicos de Soporte TI: Reciben alertas automáticas, revisan su bandeja exclusiva de «Mis Tickets Asignados», diagnostican equipos y resuelven incidencias.',
      'Administrador de Red: Administra cuentas y disponibilidad en «Técnicos», asigna tickets con indicaciones al técnico, configura reglas de monitoreo y supervisa el tablero completo.',
    ],
  },
  {
    id: 'faq-8',
    category: 'database',
    categoryLabel: 'Sincronización & Reportes',
    question: '¿Cómo se actualizan los tickets en pantalla y cómo se exportan los reportes?',
    answer:
      'La plataforma mantiene sincronización continua entre el servidor y el navegador para mostrar incidencias en tiempo real sin recargar la página. Además, la sección «Fallas por Distrito» permite analizar recurrencias territoriales y exportar conjuntos de datos estructurados (CSV y JSON) listos para su análisis en Power BI.',
  },
];

export const FAQSection: React.FC = () => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [expandedId, setExpandedId] = useState<string | null>('faq-1');

  const categories = [
    { id: 'all', label: 'Todas las preguntas' },
    { id: 'monitoreo', label: 'Monitoreo Proactivo' },
    { id: 'vmware', label: 'VMware & Equipos' },
    { id: 'sla', label: 'Niveles SLA & Tiempos' },
    { id: 'operacion', label: 'Roles & Operación' },
    { id: 'database', label: 'Sincronización & Reportes' },
  ];

  const filteredFaqs = FAQ_ITEMS.filter((item) => {
    if (selectedCategory !== 'all' && item.category !== selectedCategory) {
      return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q) ||
        item.categoryLabel.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const toggleExpand = (id: string) => {
    setExpandedId(expandedId === id ? null : id);
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="p-6 rounded-2xl bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white shadow-xl relative overflow-hidden">
        <div className="absolute right-0 top-0 w-80 h-80 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10 space-y-2">
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 text-[11px] font-bold tracking-wide flex items-center gap-1 border border-indigo-400/30">
              <HelpCircle className="w-3.5 h-3.5" />
              <span>Base de Conocimiento & Preguntas Frecuentes</span>
            </span>
            <span className="text-slate-400 text-xs">·</span>
            <span className="text-xs text-indigo-200">Soporte Técnico Escolar</span>
          </div>
          <h1 className="text-xl font-bold text-white tracking-tight">
            Preguntas Frecuentes sobre NetAula & Monitoreo Proactivo
          </h1>
          <p className="text-xs text-slate-300 max-w-3xl leading-relaxed">
            Consulte las respuestas a las interrogantes más frecuentes sobre la detección automática de incidencias, validación en entornos virtuales VMware, cumplimiento de SLA y operación de la mesa de ayuda.
          </p>
        </div>
      </div>

      {/* Search & Category Filter Controls */}
      <div className="p-4 rounded-xl bg-white border border-slate-200 shadow-xs space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Buscar pregunta frecuente por palabra clave (ej. CPU, alertas, SLA, VMware, roles)..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 rounded-lg border border-slate-300 text-xs text-slate-900 focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {categories.map((cat) => (
            <button
              key={cat.id}
              onClick={() => setSelectedCategory(cat.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                selectedCategory === cat.id
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      {/* FAQ Accordion List */}
      <div className="space-y-3">
        {filteredFaqs.length === 0 ? (
          <div className="p-12 text-center bg-white rounded-xl border border-slate-200 space-y-2">
            <HelpCircle className="w-8 h-8 text-slate-400 mx-auto" />
            <h3 className="text-sm font-semibold text-slate-900">
              No se encontraron preguntas con los términos buscados
            </h3>
            <p className="text-xs text-slate-500">
              Intente buscar con otra palabra clave o seleccione "Todas las preguntas".
            </p>
          </div>
        ) : (
          filteredFaqs.map((faq) => {
            const isExpanded = expandedId === faq.id;
            return (
              <div
                key={faq.id}
                className={`rounded-xl border transition-all bg-white overflow-hidden ${
                  isExpanded ? 'border-indigo-300 shadow-sm' : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleExpand(faq.id)}
                  className="w-full p-4 flex items-center justify-between gap-4 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <div
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 text-xs font-bold ${
                        isExpanded ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      <HelpCircle className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 block">
                        {faq.categoryLabel}
                      </span>
                      <h3 className="text-sm font-bold text-slate-900 leading-tight">
                        {faq.question}
                      </h3>
                    </div>
                  </div>
                  <div className="shrink-0 text-slate-400">
                    {isExpanded ? <ChevronUp className="w-5 h-5 text-indigo-600" /> : <ChevronDown className="w-5 h-5" />}
                  </div>
                </button>

                {isExpanded && (
                  <div className="px-5 pb-5 pt-1 border-t border-slate-100 text-xs text-slate-700 space-y-3 bg-slate-50/50">
                    <p className="leading-relaxed">{faq.answer}</p>

                    {faq.details && (
                      <ul className="space-y-1.5 list-disc pl-5 text-slate-600">
                        {faq.details.map((detail, idx) => (
                          <li key={idx} className="leading-relaxed">
                            {detail}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Helpful Quick Tip Card */}
      <div className="p-4 rounded-xl bg-indigo-50 border border-indigo-200 flex items-start gap-3 text-xs text-indigo-950">
        <div className="p-2 rounded-lg bg-indigo-600 text-white shrink-0 mt-0.5">
          <CheckCircle2 className="w-4 h-4" />
        </div>
        <div>
          <h4 className="font-bold text-indigo-900">
            ¿Deseas consultar o registrar un incidente ahora mismo?
          </h4>
          <p className="text-indigo-800 mt-0.5 leading-relaxed">
            Puedes cambiar a la pestaña <strong>«Incidentes & Tickets»</strong> para ver las alertas recibidas en tiempo real desde la máquina virtual VMware o hacer clic en <strong>«Nuevo Ticket»</strong> para crear una solicitud manual de soporte escolar.
          </p>
        </div>
      </div>
    </div>
  );
};
