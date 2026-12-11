import React, { useEffect, useState } from 'react';

/**
 * Escena del inicio: el plano de un Aula de Innovación visto desde arriba.
 * Cuenta en un ciclo corto lo que hace NetAula:
 *   0. todo en línea → 1. una PC pierde la red → 2. se abre el ticket → 3. resuelto.
 * Con "reducir movimiento" activado se queda fija en el paso 2.
 */

type Phase = 0 | 1 | 2 | 3;

const PHASE_MS: Record<Phase, number> = { 0: 2600, 1: 1600, 2: 3400, 3: 2400 };
const FAILING_PC = 7;

const PCS = Array.from({ length: 12 }, (_, i) => i + 1);

function usePhase(): Phase {
  const [phase, setPhase] = useState<Phase>(0);

  useEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      setPhase(2);
      return;
    }
    const t = window.setTimeout(() => setPhase(((phase + 1) % 4) as Phase), PHASE_MS[phase]);
    return () => window.clearTimeout(t);
  }, [phase]);

  return phase;
}

const statusText: Record<Phase, string> = {
  0: '12 de 12 equipos en línea',
  1: 'PC-ALUMNO-07 dejó de responder',
  2: 'Ticket abierto y técnico avisado',
  3: 'Enlace restablecido · ticket cerrado',
};

export const AulaNetworkScene: React.FC = () => {
  const phase = usePhase();
  const failing = phase === 1 || phase === 2;
  const resolved = phase === 3;

  return (
    <figure
      className="relative rounded-2xl bg-[#0c2226] text-teal-50 p-4 sm:p-5 shadow-[0_24px_60px_-24px_rgba(12,34,38,0.55)] overflow-hidden"
      aria-label="Ejemplo: una computadora del aula pierde la red y NetAula abre el ticket automáticamente"
    >
      {/* Barra superior estilo consola */}
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between font-mono text-[10.5px] tracking-wide text-teal-200/70 mb-4">
        <span>AIP · SALA 2 · VLAN 30</span>
        <span className="flex items-center gap-1.5" aria-live="polite">
          <span
            className={`w-1.5 h-1.5 rounded-full transition-colors duration-500 ${
              failing ? 'bg-rose-400' : 'bg-teal-300'
            }`}
          />
          {statusText[phase]}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] gap-4 items-start">
        {/* Plano del aula */}
        <div className="relative min-w-0" aria-hidden="true">
          {/* Switch en la pared */}
          <div className="mx-auto w-max mb-3 rounded-md border border-teal-300/30 bg-teal-300/10 px-2.5 py-1 font-mono text-[10px] text-teal-100 flex items-center gap-2">
            <span>SW-AIP-01</span>
            <span className="flex gap-[3px]">
              {PCS.map((n) => (
                <span
                  key={n}
                  className={`w-[5px] h-[5px] rounded-[1px] transition-colors duration-300 ${
                    n === FAILING_PC && failing ? 'bg-rose-400/30' : 'bg-teal-300 na-blink'
                  }`}
                  style={{ animationDelay: `${(n * 137) % 900}ms` }}
                />
              ))}
            </span>
          </div>

          {/* Cableado */}
          <div className="absolute left-1/2 top-[26px] h-3 w-px bg-teal-300/30" />

          {/* Mesas con PCs: 3 filas de 4 */}
          <div className="grid grid-cols-4 gap-2 sm:gap-2.5 pt-3 border-t border-dashed border-teal-300/20">
            {PCS.map((n) => {
              const isTarget = n === FAILING_PC;
              const down = isTarget && failing;
              const back = isTarget && resolved;
              return (
                <div
                  key={n}
                  className={`relative rounded-md border px-1.5 py-1.5 font-mono text-[9.5px] leading-none transition-all duration-500 ${
                    down
                      ? 'border-rose-400/80 bg-rose-500/15 text-rose-100'
                      : back
                      ? 'border-teal-300/80 bg-teal-300/15 text-teal-50'
                      : 'border-teal-300/15 bg-white/[0.03] text-teal-100/70'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span>
                      <span className="hidden md:inline">PC-</span>
                      {String(n).padStart(2, '0')}
                    </span>
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        down ? 'bg-rose-400 animate-pulse' : 'bg-teal-300/80'
                      }`}
                    />
                  </div>
                  <div className="mt-1.5 h-[3px] rounded-full bg-white/5 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-700 ${
                        down ? 'w-0 bg-rose-400' : 'w-full bg-teal-300/40'
                      }`}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <p className="mt-2 text-center font-mono text-[9.5px] text-teal-200/40">— pizarra —</p>
        </div>

        {/* Ticket que aparece */}
        <div
          className={`w-full sm:w-[168px] rounded-lg bg-[#f7f5ef] text-slate-800 shadow-lg transition-all duration-500 origin-top ${
            phase >= 2 ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-2'
          }`}
          aria-hidden={phase < 2}
        >
          <div className="px-3 pt-2.5 pb-2 border-b border-dashed border-slate-300">
            <div className="flex items-center justify-between font-mono text-[10px] text-slate-500">
              <span>TK-2026-8107</span>
              <span>auto</span>
            </div>
            <p className="mt-1 text-[11.5px] font-bold leading-snug">PC-ALUMNO-07 sin enlace de red</p>
          </div>
          <dl className="px-3 py-2 space-y-1 text-[10.5px]">
            <div className="flex justify-between">
              <dt className="text-slate-500">Prioridad</dt>
              <dd className="font-semibold text-rose-700">Urgente</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Atender en</dt>
              <dd className="font-mono">&lt; 2 h</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Origen</dt>
              <dd className="font-mono">Zabbix</dd>
            </div>
          </dl>
          <div
            className={`mx-3 mb-2.5 rounded text-center text-[10px] font-bold py-1 transition-colors duration-500 ${
              resolved ? 'bg-teal-700 text-white' : 'bg-amber-100 text-amber-800'
            }`}
          >
            {resolved ? 'RESUELTO' : 'TÉCNICO AVISADO'}
          </div>
        </div>
      </div>

      <figcaption className="sr-only">
        Ejemplo de funcionamiento: Zabbix detecta que una computadora del aula perdió la red, NetAula abre un
        ticket urgente, avisa al técnico y lo cierra cuando el equipo vuelve a estar en línea.
      </figcaption>
    </figure>
  );
};

export default AulaNetworkScene;
