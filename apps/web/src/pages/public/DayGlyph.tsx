import { useEffect, useId, useState } from 'react';

/**
 * Desenho do momento do dia ao lado do "Boa noite, David" (pedido do David, 02/12: "um emoji
 * minimalista e bem detalhado para cada momento do dia"). Cinco cenas pequenas, feitas à mão em
 * SVG (nada baixado), com movimento discreto: os raios do sol giram devagar, as estrelas piscam,
 * a lua flutua e a nuvem passa. "Reduzir movimento" deixa tudo parado (social.css).
 *
 * madrugada 0–4 · manhã 5–11 · tarde 12–16 · fim de tarde 17 e 18 · noite 19–23
 */
export type DayPart = 'madrugada' | 'manha' | 'tarde' | 'entardecer' | 'noite';

export function dayPart(hour: number): DayPart {
  if (hour < 5) return 'madrugada';
  if (hour < 12) return 'manha';
  if (hour < 17) return 'tarde';
  if (hour < 19) return 'entardecer';
  return 'noite';
}

const LABEL: Record<DayPart, string> = {
  madrugada: 'Madrugada',
  manha: 'Manhã',
  tarde: 'Tarde',
  entardecer: 'Fim de tarde',
  noite: 'Noite',
};

/** Hora atual, conferida a cada minuto (o desenho troca sozinho na virada do período). */
export function useHour() {
  const [h, setH] = useState(() => new Date().getHours());
  useEffect(() => {
    const id = window.setInterval(() => setH(new Date().getHours()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return h;
}

/** Raios do sol: `n` traços ao redor de (24, cy), do raio r1 ao r2, a partir do ângulo `from`. */
function rays(n: number, cy: number, r1: number, r2: number, from = 0, span = 360) {
  const step = span / (span === 360 ? n : n - 1);
  return Array.from({ length: n }, (_, i) => {
    const a = ((from + i * step - 90) * Math.PI) / 180;
    return (
      <line
        key={i}
        x1={24 + Math.cos(a) * r1}
        y1={cy + Math.sin(a) * r1}
        x2={24 + Math.cos(a) * r2}
        y2={cy + Math.sin(a) * r2}
      />
    );
  });
}

/** Estrela de quatro pontas (brilho) centrada em (x, y). */
function Spark({ x, y, s = 1, d = 0 }: { x: number; y: number; s?: number; d?: number }) {
  const k = 2.6 * s;
  const w = 0.7 * s;
  return (
    <path
      className="dg-star"
      style={{ animationDelay: `${d}s`, transformOrigin: `${x}px ${y}px` }}
      d={`M${x} ${y - k}Q${x + w} ${y - w} ${x + k} ${y}Q${x + w} ${y + w} ${x} ${y + k}Q${x - w} ${y + w} ${x - k} ${y}Q${x - w} ${y - w} ${x} ${y - k}Z`}
    />
  );
}

export function DayGlyph({ hour, size = 34 }: { hour: number; size?: number }) {
  const part = dayPart(hour);
  const id = useId().replace(/:/g, '');
  const g = (n: string) => `${n}-${id}`;
  return (
    <span
      className="dg"
      data-part={part}
      role="img"
      aria-label={LABEL[part]}
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden>
        <defs>
          {/* O céu de cada momento, num disco (como um emoji): dá contraste nos dois temas. */}
          <linearGradient id={g('sky-bg')} x1="0" y1="0" x2="0" y2="1">
            {part === 'manha' && (
              <>
                <stop offset="0" stopColor="#BFE3FF" />
                <stop offset="1" stopColor="#FFE3C4" />
              </>
            )}
            {part === 'tarde' && (
              <>
                <stop offset="0" stopColor="#7CC4FF" />
                <stop offset="1" stopColor="#CDEBFF" />
              </>
            )}
            {part === 'entardecer' && (
              <>
                <stop offset="0" stopColor="#FDBA74" />
                <stop offset="0.55" stopColor="#FB923C" />
                <stop offset="1" stopColor="#C026D3" />
              </>
            )}
            {part === 'noite' && (
              <>
                <stop offset="0" stopColor="#1E2A5A" />
                <stop offset="1" stopColor="#3B3F8F" />
              </>
            )}
            {part === 'madrugada' && (
              <>
                <stop offset="0" stopColor="#0B1330" />
                <stop offset="1" stopColor="#25275E" />
              </>
            )}
          </linearGradient>
          <clipPath id={g('disc')}>
            <circle cx="24" cy="24" r="24" />
          </clipPath>
        </defs>
        <circle cx="24" cy="24" r="24" fill={`url(#${g('sky-bg')})`} />
        <g clipPath={`url(#${g('disc')})`}>
          {part === 'tarde' && (
            <>
              <defs>
                <radialGradient id={g('sun')} cx="0.38" cy="0.34" r="0.75">
                  <stop offset="0" stopColor="#FFF1B8" />
                  <stop offset="0.55" stopColor="#FFC83D" />
                  <stop offset="1" stopColor="#F59E0B" />
                </radialGradient>
              </defs>
              <circle className="dg-halo" cx="24" cy="24" r="16" fill="#FFF7CC" />
              <g className="dg-rays" stroke="#FFD43B" strokeWidth="2.6" strokeLinecap="round">
                {rays(8, 24, 14.5, 19)}
              </g>
              <circle cx="24" cy="24" r="10" fill={`url(#${g('sun')})`} />
              <ellipse cx="20.6" cy="20.4" rx="3.4" ry="2.4" fill="#fff" opacity="0.5" />
            </>
          )}

          {part === 'manha' && (
            <>
              <defs>
                <linearGradient id={g('rise')} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#FFE07A" />
                  <stop offset="1" stopColor="#FB923C" />
                </linearGradient>
                <clipPath id={g('sky')}>
                  <rect x="0" y="0" width="48" height="31" />
                </clipPath>
              </defs>
              <g clipPath={`url(#${g('sky')})`}>
                <g className="dg-rise">
                  <g
                    className="dg-rays dg-rays--pulse"
                    stroke="#FDBA4D"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                  >
                    {rays(5, 31, 14.5, 19, -70, 140)}
                  </g>
                  <circle cx="24" cy="31" r="10.5" fill={`url(#${g('rise')})`} />
                  <ellipse cx="20.5" cy="25.5" rx="3" ry="1.8" fill="#fff" opacity="0.45" />
                </g>
              </g>
              <rect x="0" y="31.5" width="48" height="17" fill="#8FD3A0" />
              <path d="M0 31.5h48" stroke="#5BBF77" strokeWidth="1.6" />
              <path
                d="M12 38h8M26 38h10"
                stroke="#DFF5E5"
                strokeWidth="2"
                strokeLinecap="round"
                opacity="0.9"
              />
            </>
          )}

          {part === 'entardecer' && (
            <>
              <defs>
                <linearGradient id={g('set')} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#FFF3B0" />
                  <stop offset="0.6" stopColor="#FFC145" />
                  <stop offset="1" stopColor="#FF8A3D" />
                </linearGradient>
                <clipPath id={g('dusk')}>
                  <rect x="0" y="0" width="48" height="30" />
                </clipPath>
              </defs>
              <circle className="dg-halo" cx="24" cy="29" r="15" fill="#FFE4B5" />
              <g clipPath={`url(#${g('dusk')})`}>
                <circle className="dg-set" cx="24" cy="29.5" r="11" fill={`url(#${g('set')})`} />
              </g>
              <rect x="0" y="30.5" width="48" height="18" fill="#7C3AED" opacity="0.55" />
              <path d="M0 30.5h48" stroke="#FDE68A" strokeWidth="1.4" opacity="0.8" />
              <path
                d="M10 36h11M26 36h8M15 41h18"
                stroke="#FBCFE8"
                strokeWidth="2"
                strokeLinecap="round"
                opacity="0.85"
              />
              <path
                className="dg-bird"
                d="M33 12.5q1.6-1.6 3.2 0q1.6-1.6 3.2 0"
                fill="none"
                stroke="#4C1D95"
                strokeWidth="1.5"
                strokeLinecap="round"
                opacity="0.7"
              />
            </>
          )}

          {(part === 'noite' || part === 'madrugada') && (
            <>
              <defs>
                <radialGradient id={g('moon')} cx="0.35" cy="0.35" r="0.8">
                  <stop offset="0" stopColor="#FFFBEA" />
                  <stop offset="0.6" stopColor="#FDE68A" />
                  <stop offset="1" stopColor="#F5C451" />
                </radialGradient>
                <mask id={g('bite')}>
                  <rect width="48" height="48" fill="#fff" />
                  <circle cx={part === 'noite' ? 30.5 : 31.5} cy="17" r="11.5" fill="#000" />
                </mask>
              </defs>
              <circle className="dg-glow" cx="22" cy="25" r="16" fill="#FDE68A" />
              <g className="dg-moon">
                <circle
                  cx="22"
                  cy="25"
                  r={part === 'noite' ? 13 : 11.5}
                  fill={`url(#${g('moon')})`}
                  mask={`url(#${g('bite')})`}
                />
                <circle cx="15.5" cy="29" r="1.6" fill="#E9B949" opacity="0.55" />
                <circle cx="19" cy="34" r="1.1" fill="#E9B949" opacity="0.45" />
              </g>
              <g fill="#FDE68A">
                <Spark x={38} y={11} s={1.15} />
                <Spark x={41} y={25} s={0.75} d={0.9} />
                <Spark x={33} y={4.5} s={0.6} d={1.6} />
                {part === 'madrugada' && <Spark x={8} y={9} s={0.7} d={0.4} />}
              </g>
              {part === 'madrugada' && (
                <path
                  className="dg-cloud"
                  d="M27 40.5h12.5a3.6 3.6 0 0 0 0-7.2 5.2 5.2 0 0 0-9.8-1.5 3.9 3.9 0 0 0-2.7 8.7Z"
                  fill="#94A3C4"
                  opacity="0.92"
                />
              )}
            </>
          )}
        </g>
      </svg>
    </span>
  );
}
