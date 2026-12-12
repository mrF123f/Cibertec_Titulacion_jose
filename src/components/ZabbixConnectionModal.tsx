import React, { useState } from 'react';
import { Server, X, Copy, Check, Laptop, KeyRound, Send, Loader2 } from 'lucide-react';
import { Ticket } from '../types/helpdesk';
import { useAuth } from '../context/AuthContext';

interface ZabbixConnectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onTicketInjected?: (ticket: Ticket) => void;
}

/**
 * Guía (solo ADMIN) para conectar el Zabbix del colegio con NetAula.
 * La alerta de prueba usa la sesión del administrador y el ticket queda marcado como [PRUEBA],
 * para que nadie la confunda con una falla real.
 */
export const ZabbixConnectionModal: React.FC<ZabbixConnectionModalProps> = ({ isOpen, onClose, onTicketInjected }) => {
  const { token } = useAuth();
  const [copied, setCopied] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  if (!isOpen) return null;

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const webhookUrl = `${origin}/api/webhooks/zabbix`;
  const curlCommand = `curl -i -X POST "${webhookUrl}" \\
  -H "Content-Type: application/json" \\
  -H "X-NetAula-Token: <ZABBIX_WEBHOOK_SECRET>" \\
  -d '{"host_name":"PC-LAB-01","ip":"192.168.30.101","event_name":"Zabbix agent is not available","item_value":"0","severity":"High","sede":"I.E. de prueba"}'`;

  const copy = (text: string, key: string) => {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopied(key);
    setTimeout(() => setCopied(null), 2000);
  };

  const sendTestAlert = async () => {
    if (!token) return;
    setSending(true);
    setResult(null);
    try {
      const res = await fetch('/api/webhooks/zabbix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          host_name: 'PC-PRUEBA',
          ip: '192.168.30.250',
          event_name: 'Zabbix agent is not available (alerta de prueba)',
          item_value: '0',
          severity: 'Warning',
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok) {
        setResult({ ok: true, text: `Alerta de prueba recibida. Ticket ${data?.ticketCode || ''} marcado como [PRUEBA].` });
        if (data?.ticket && onTicketInjected) onTicketInjected(data.ticket);
      } else {
        setResult({ ok: false, text: data?.message || data?.error || `El servidor respondió HTTP ${res.status}.` });
      }
    } catch {
      setResult({ ok: false, text: 'No se pudo conectar con el servidor.' });
    } finally {
      setSending(false);
    }
  };

  const CopyButton = ({ text, id, label }: { text: string; id: string; label: string }) => (
    <button
      onClick={() => copy(text, id)}
      className="text-xs text-indigo-600 hover:text-indigo-800 font-medium inline-flex items-center gap-1 cursor-pointer"
    >
      {copied === id ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
      <span>{copied === id ? '¡Copiado!' : label}</span>
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
      <div className="relative w-full max-w-3xl max-h-[90vh] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
              <Server className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 leading-tight">Conectar Zabbix con NetAula</h2>
              <p className="text-xs text-slate-500">Pasos para que las fallas detectadas por Zabbix abran tickets solas</p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Cerrar"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6 text-xs text-slate-700">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-900 text-sm">1. URL del webhook</span>
              <CopyButton text={webhookUrl} id="url" label="Copiar URL" />
            </div>
            <input
              type="text"
              readOnly
              value={webhookUrl}
              className="w-full font-mono text-xs px-3 py-2.5 rounded-xl border border-slate-300 bg-slate-50 text-slate-800 select-all"
            />
            <p className="text-[11px] text-slate-500">
              En Zabbix: <strong>Alerts → Media types → NetAula Webhook → Parameters</strong>, parámetro <strong>URL</strong>.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-1.5">
            <div className="flex items-center gap-2 font-bold text-amber-900">
              <KeyRound className="w-4 h-4" />
              <span>2. Clave del webhook (obligatoria en un colegio real)</span>
            </div>
            <p className="text-[11px] text-amber-950 leading-relaxed">
              Defina <code className="font-mono bg-amber-100 px-1 rounded">ZABBIX_WEBHOOK_SECRET</code> en Vercel (o en el
              servidor) y envíe ese mismo valor desde Zabbix en el encabezado{' '}
              <code className="font-mono bg-amber-100 px-1 rounded">X-NetAula-Token</code>. Sin la clave, cualquiera que
              conozca la URL podría crear alertas falsas; mientras no exista, NetAula limita la cantidad de alertas que
              acepta.
            </p>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-900 text-sm">3. Probar desde el servidor Zabbix (terminal)</span>
              <CopyButton text={curlCommand} id="curl" label="Copiar comando" />
            </div>
            <pre className="p-3 rounded-xl bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto whitespace-pre-wrap border border-slate-800">
              {curlCommand}
            </pre>
            <p className="text-[11px] text-slate-500">
              Reemplace <code className="font-mono">&lt;ZABBIX_WEBHOOK_SECRET&gt;</code> por la clave. Debe responder{' '}
              <strong>HTTP 200</strong> con el código del ticket.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
            <h4 className="font-bold text-slate-900 text-xs flex items-center gap-2">
              <Laptop className="w-4 h-4 text-indigo-600" />
              <span>4. Provocar una falla real en un equipo de prueba</span>
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="p-3 rounded-lg bg-white border border-slate-200">
                <span className="font-bold text-slate-800 text-[11px] block">Agente detenido</span>
                <code className="block bg-slate-900 text-emerald-400 p-1.5 rounded font-mono text-[10px] mt-1 select-all">
                  net stop &quot;Zabbix Agent&quot;
                </code>
              </div>
              <div className="p-3 rounded-lg bg-white border border-slate-200">
                <span className="font-bold text-slate-800 text-[11px] block">CPU al 100 %</span>
                <code className="block bg-slate-900 text-emerald-400 p-1.5 rounded font-mono text-[10px] mt-1 select-all">
                  while($true)&#123;&#125;
                </code>
              </div>
              <div className="p-3 rounded-lg bg-white border border-slate-200">
                <span className="font-bold text-slate-800 text-[11px] block">Desconexión de red</span>
                <p className="text-[10px] text-slate-500 mt-1">Desconecte el cable de red (o el adaptador de la VM) del equipo.</p>
              </div>
            </div>
            <p className="text-[11px] text-slate-500">Hágalo solo en un equipo de prueba, nunca durante una clase.</p>
          </div>

          <div className="space-y-2">
            <span className="font-bold text-slate-900 text-sm block">5. Alerta de prueba desde esta pantalla</span>
            <p className="text-[11px] text-slate-500">
              Crea un ticket marcado <strong>[PRUEBA]</strong> para comprobar que las alertas llegan al personal de TI.
            </p>
            <button
              onClick={sendTestAlert}
              disabled={sending || !token}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold disabled:opacity-60 cursor-pointer"
            >
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              Enviar alerta de prueba
            </button>
            {result && (
              <p className={`text-[11px] font-semibold ${result.ok ? 'text-emerald-700' : 'text-rose-700'}`} role="status">
                {result.text}
              </p>
            )}
          </div>
        </div>

        <div className="px-6 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs cursor-pointer transition-colors"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
