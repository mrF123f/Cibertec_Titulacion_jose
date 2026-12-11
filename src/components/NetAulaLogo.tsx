import React, { useId } from 'react';

/**
 * Logo original de NetAula: una "N" trazada como enlaces de red
 * (cuatro nodos conectados) sobre un libro abierto que representa el aula.
 * Es el mismo dibujo que public/favicon.svg.
 */
export const NetAulaLogo: React.FC<{ className?: string; title?: string }> = ({
  className = 'w-9 h-9',
  title = 'NetAula',
}) => {
  const gradientId = `na-bg-${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 64 64" className={className} role="img" aria-label={title}>
      <title>{title}</title>
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#0d9488" />
          <stop offset="1" stopColor="#4338ca" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill={`url(#${gradientId})`} />
      <path
        d="M10 47.5c7.5-3.2 14.8-3.2 22 1.6 7.2-4.8 14.5-4.8 22-1.6"
        fill="none"
        stroke="#fff"
        strokeOpacity=".55"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M19 40V15l26 25V15"
        fill="none"
        stroke="#fff"
        strokeWidth="4.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="19" cy="15" r="4.6" fill="#fff" />
      <circle cx="45" cy="15" r="4.6" fill="#fff" />
      <circle cx="19" cy="40" r="4.6" fill="#5eead4" />
      <circle cx="45" cy="40" r="4.6" fill="#5eead4" />
    </svg>
  );
};

/** Nombre de la marca con "Net" y "Aula" en dos tonos. */
export const NetAulaWordmark: React.FC<{ className?: string; dark?: boolean }> = ({
  className = '',
  dark = false,
}) => (
  <span className={`font-extrabold tracking-tight ${className}`}>
    <span className={dark ? 'text-teal-300' : 'text-teal-600'}>Net</span>
    <span className={dark ? 'text-white' : 'text-slate-900'}>Aula</span>
  </span>
);

export default NetAulaLogo;
