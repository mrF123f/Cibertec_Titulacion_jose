import React from 'react';

/**
 * Logo de NetAula: una "N" trazada como enlaces de red (cuatro nodos)
 * sobre un libro abierto (el aula). El nodo lima es un equipo en línea y
 * el coral, la falla que NetAula detecta. Igual que public/favicon.svg.
 *
 * variant="azul"   → cuadro azul eléctrico (sobre fondos claros)
 * variant="blanco" → cuadro blanco con la N azul (sobre fondos azules)
 */
export const NetAulaLogo: React.FC<{
  className?: string;
  title?: string;
  variant?: 'azul' | 'blanco';
}> = ({ className = 'w-9 h-9', title = 'NetAula', variant = 'azul' }) => {
  const bg = variant === 'azul' ? '#0047ff' : '#ffffff';
  const fg = variant === 'azul' ? '#ffffff' : '#0047ff';
  return (
    <svg viewBox="0 0 64 64" className={className} role="img" aria-label={title}>
      <title>{title}</title>
      <rect width="64" height="64" rx="15" fill={bg} />
      <path
        d="M10 48c7.5-3.2 14.8-3.2 22 1.6 7.2-4.8 14.5-4.8 22-1.6"
        fill="none"
        stroke={fg}
        strokeOpacity=".45"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="M19 40V15l26 25V15"
        fill="none"
        stroke={fg}
        strokeWidth="4.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="19" cy="15" r="5" fill={fg} />
      <circle cx="45" cy="15" r="5" fill={fg} />
      <circle cx="19" cy="40" r="5" fill="#c6ff3d" stroke={variant === 'blanco' ? '#0047ff' : 'none'} strokeWidth="1.2" />
      <circle cx="45" cy="40" r="5" fill="#ff5b3a" />
    </svg>
  );
};

/** Nombre de la marca en la letra Unbounded. */
export const NetAulaWordmark: React.FC<{ className?: string; dark?: boolean }> = ({
  className = '',
  dark = false,
}) => (
  <span
    className={`font-display font-bold tracking-[-0.03em] ${dark ? 'text-white' : 'text-tinta'} ${className}`}
  >
    NetAula
  </span>
);

export default NetAulaLogo;
