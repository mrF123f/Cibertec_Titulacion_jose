import React, { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';

/**
 * Avisos de configuración insegura que el servidor detecta (solo los ve el ADMIN).
 * Ej.: webhook de Zabbix sin clave, cuentas de demostración activas, sin base de datos compartida.
 */
export const SecurityWarnings: React.FC<{ token: string | null }> = ({ token }) => {
  const [warnings, setWarnings] = useState<string[]>([]);

  useEffect(() => {
    if (!token) return;
    let active = true;
    fetch('/api/auth?action=security', { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data?.success && Array.isArray(data.warnings)) setWarnings(data.warnings);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [token]);

  if (warnings.length === 0) return null;

  return (
    <div className="p-4 rounded-2xl border border-amber-300 bg-amber-50 text-amber-950 space-y-2" role="status">
      <div className="flex items-center gap-2 font-bold text-sm">
        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
        <span>Configuración pendiente antes de usar NetAula en un colegio real</span>
      </div>
      <ul className="list-disc pl-6 space-y-1 text-xs leading-relaxed">
        {warnings.map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ul>
    </div>
  );
};
