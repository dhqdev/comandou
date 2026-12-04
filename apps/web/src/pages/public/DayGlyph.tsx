import { useEffect, useId, useState } from 'react';

/**
 * Desenho do momento do dia ao lado do "Boa noite, David".
 *
 * 0.320 (pedido do David: "melhore os ícones de dia, tarde, noite... mais bonitos e com mais
 * detalhes"): cada momento virou uma cena pequena num quadradinho arredondado, como um ícone de
 * app de clima. Céu em degradê, sol e lua com brilho e volume, nuvens fofas em camadas, morros,
 * mar, estrelas e uma estrela cadente. Tudo em SVG feito à mão (nada baixado), com movimento
 * discreto: os raios giram devagar, as estrelas piscam (só tamanho), a lua flutua e a nuvem passa.
 * "Reduzir movimento" deixa tudo parado (social.css).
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

/** Céu de cada momento: de cima para baixo. */
const SKY: Record<DayPart, [string, string, string]> = {
  manha: ['#7CC8FF', '#B9E3FF', '#FFE2BD'],
  tarde: ['#2F8CFF', '#5EB4FF', '#A9DCFF'],
  entardecer: ['#5B4BC4', '#E0569B', '#FFA562'],
  noite: ['#141B4A', '#26306E', '#3F3F92'],
  madrugada: ['#060A22', '#131A45', '#2A2462'],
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

/** Raios afinando na ponta, em volta de (cx, cy), do raio r1 ao r2. */
function Rays({
  cx,
  cy,
  r1,
  r2,
  n = 12,
  w = 1.6,
  fill,
  pulse,
}: {
  cx: number;
  cy: number;
  r1: number;
  r2: number;
  n?: number;
  w?: number;
  fill: string;
  pulse?: boolean;
}) {
  return (
    <g
      className={pulse ? 'dg-rays dg-rays--pulse' : 'dg-rays'}
      style={{ transformOrigin: `${cx}px ${cy}px` }}
      fill={fill}
    >
      {Array.from({ length: n }, (_, i) => {
        const long = i % 2 === 0;
        const r = long ? r2 : r1 + (r2 - r1) * 0.62;
        const a = (i * 360) / n;
        return (
          <path
            key={i}
            transform={`rotate(${a} ${cx} ${cy})`}
            d={`M${cx - w / 2} ${cy - r1}L${cx} ${cy - r}L${cx + w / 2} ${cy - r1}Z`}
          />
        );
      })}
    </g>
  );
}

/** Estrela de quatro pontas (brilho) centrada em (x, y). */
function Spark({
  x,
  y,
  s = 1,
  d = 0,
  fill = '#FFF4C2',
}: {
  x: number;
  y: number;
  s?: number;
  d?: number;
  fill?: string;
}) {
  const k = 2.6 * s;
  const w = 0.55 * s;
  return (
    <path
      className="dg-star"
      fill={fill}
      style={{ animationDelay: `${d}s`, transformOrigin: `${x}px ${y}px` }}
      d={`M${x} ${y - k}Q${x + w} ${y - w} ${x + k} ${y}Q${x + w} ${y + w} ${x} ${y + k}Q${x - w} ${y + w} ${x - k} ${y}Q${x - w} ${y - w} ${x} ${y - k}Z`}
    />
  );
}

/**
 * Nuvem fofa em camadas (22 × 16 na escala 1, com o pé em y = 0): degradê de cima para baixo,
 * um brilho no alto e a sombra embaixo.
 */
function Cloud({
  id,
  x,
  y,
  s = 1,
  top,
  bottom,
  shine = 0.75,
  drift,
}: {
  id: string;
  x: number;
  y: number;
  s?: number;
  top: string;
  bottom: string;
  shine?: number;
  drift?: boolean;
}) {
  const g = `cl-${id}`;
  return (
    <g className={drift ? 'dg-cloud' : undefined}>
      <g transform={`translate(${x} ${y}) scale(${s})`}>
        <defs>
          <linearGradient id={g} x1="0" y1="-16" x2="0" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor={top} />
            <stop offset="1" stopColor={bottom} />
          </linearGradient>
        </defs>
        <ellipse cx="11" cy="1" rx="10.5" ry="1.7" fill="#0B1533" opacity="0.12" />
        <g fill={`url(#${g})`}>
          <rect x="0" y="-6.5" width="22" height="6.5" rx="3.25" />
          <circle cx="6" cy="-5.6" r="5" />
          <circle cx="12.4" cy="-9" r="7" />
          <circle cx="18" cy="-5.4" r="4.4" />
        </g>
        <ellipse cx="10.4" cy="-12.6" rx="3.4" ry="1.9" fill="#fff" opacity={shine} />
        <ellipse cx="4.6" cy="-8" rx="1.8" ry="1.1" fill="#fff" opacity={shine * 0.7} />
      </g>
    </g>
  );
}

export function DayGlyph({ hour, size = 40 }: { hour: number; size?: number }) {
  const part = dayPart(hour);
  const id = useId().replace(/:/g, '');
  const g = (n: string) => `${n}-${id}`;
  const [s0, s1, s2] = SKY[part];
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
          <linearGradient id={g('sky')} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={s0} />
            <stop offset="0.55" stopColor={s1} />
            <stop offset="1" stopColor={s2} />
          </linearGradient>
          <linearGradient id={g('gloss')} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#fff" stopOpacity="0.34" />
            <stop offset="0.5" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <radialGradient id={g('sun')} cx="0.36" cy="0.32" r="0.78">
            <stop offset="0" stopColor="#FFFBE0" />
            <stop offset="0.35" stopColor="#FFE27A" />
            <stop offset="0.75" stopColor="#FFB627" />
            <stop offset="1" stopColor="#F59008" />
          </radialGradient>
          <radialGradient id={g('glow')} cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="#FFF1B0" stopOpacity="0.95" />
            <stop offset="0.55" stopColor="#FFE07A" stopOpacity="0.35" />
            <stop offset="1" stopColor="#FFE07A" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={g('moon')} cx="0.32" cy="0.3" r="0.85">
            <stop offset="0" stopColor="#FFFDF2" />
            <stop offset="0.5" stopColor="#FFF0B8" />
            <stop offset="1" stopColor="#F4C95A" />
          </radialGradient>
          <radialGradient id={g('moonglow')} cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="#FFF3C4" stopOpacity="0.55" />
            <stop offset="1" stopColor="#FFF3C4" stopOpacity="0" />
          </radialGradient>
          <clipPath id={g('tile')}>
            <rect width="48" height="48" rx="14" />
          </clipPath>
        </defs>

        <g clipPath={`url(#${g('tile')})`}>
          <rect width="48" height="48" fill={`url(#${g('sky')})`} />

          {part === 'manha' && (
            <>
              {/* Sol subindo atrás do morro, com a nuvem na frente. */}
              <circle className="dg-halo" cx="29" cy="22" r="15" fill={`url(#${g('glow')})`} />
              <g className="dg-rise">
                <Rays cx={29} cy={22} r1={10.5} r2={15} fill="#FFD25E" pulse />
                <circle cx="29" cy="22" r="8.6" fill={`url(#${g('sun')})`} />
                <ellipse cx="26.2" cy="18.6" rx="2.9" ry="1.8" fill="#fff" opacity="0.6" />
              </g>
              <path d="M-2 40C8 33 17 33 26 37C33 34 42 33 50 36V50H-2Z" fill="#7BCB8E" />
              <path d="M-2 44C10 39 22 40 32 43C39 41 45 41 50 42V50H-2Z" fill="#4FAE6B" />
              <path
                d="M4 41.4C8 39.6 12 39.2 16 39.8"
                stroke="#C7F0CF"
                strokeWidth="1.2"
                strokeLinecap="round"
                fill="none"
                opacity="0.8"
              />
              <Cloud id={g('c1')} x={5} y={33} s={0.95} top="#FFFFFF" bottom="#DCEBFA" drift />
            </>
          )}

          {part === 'tarde' && (
            <>
              {/* Sol forte no alto, com brilho em volta e uma nuvem passando. */}
              <circle className="dg-halo" cx="23" cy="21" r="19" fill={`url(#${g('glow')})`} />
              <Rays cx={23} cy={21} r1={12.2} r2={18} n={16} w={2} fill="#FFE17D" />
              <circle cx="23" cy="21" r="10.4" fill={`url(#${g('sun')})`} />
              <circle
                cx="23"
                cy="21"
                r="10.4"
                fill="none"
                stroke="#FFF6CF"
                strokeWidth="0.8"
                opacity="0.7"
              />
              <ellipse cx="19.6" cy="16.8" rx="3.6" ry="2.2" fill="#fff" opacity="0.6" />
              <Cloud id={g('c1')} x={21} y={42} s={1.12} top="#FFFFFF" bottom="#D6E8FA" drift />
              <Cloud id={g('c2')} x={2} y={44} s={0.62} top="#F4FAFF" bottom="#C9DFF6" />
            </>
          )}

          {part === 'entardecer' && (
            <>
              {/* Sol se pondo no mar, com o reflexo e os pássaros voltando. */}
              <circle className="dg-halo" cx="24" cy="31" r="17" fill={`url(#${g('glow')})`} />
              <defs>
                <clipPath id={g('horizon')}>
                  <rect x="0" y="0" width="48" height="32" />
                </clipPath>
                <linearGradient id={g('sea')} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#7C4DCF" />
                  <stop offset="1" stopColor="#3B2A8C" />
                </linearGradient>
              </defs>
              <g clipPath={`url(#${g('horizon')})`}>
                <g className="dg-set">
                  <circle cx="24" cy="31.5" r="11" fill={`url(#${g('sun')})`} />
                  <ellipse cx="20.4" cy="25.6" rx="3.2" ry="1.9" fill="#fff" opacity="0.55" />
                </g>
              </g>
              <rect x="0" y="32" width="48" height="16" fill={`url(#${g('sea')})`} />
              <path d="M0 32h48" stroke="#FFD08A" strokeWidth="1" opacity="0.9" />
              <g stroke="#FFC37A" strokeLinecap="round" opacity="0.9">
                <path d="M15 35.5h18" strokeWidth="1.6" />
                <path d="M18 38.8h12" strokeWidth="1.4" opacity="0.8" />
                <path d="M21 42h6" strokeWidth="1.2" opacity="0.6" />
              </g>
              <Cloud
                id={g('c1')}
                x={26}
                y={17}
                s={0.78}
                top="#FFD6E4"
                bottom="#F08BB4"
                shine={0.5}
                drift
              />
              <path
                className="dg-bird"
                d="M8 13.5q1.7-1.7 3.4 0q1.7-1.7 3.4 0M14.5 9.5q1.2-1.2 2.4 0q1.2-1.2 2.4 0"
                fill="none"
                stroke="#3B1D6E"
                strokeWidth="1.3"
                strokeLinecap="round"
                opacity="0.75"
              />
            </>
          )}

          {(part === 'noite' || part === 'madrugada') && (
            <>
              {/* Lua crescente com crateras e brilho, estrelas e (de madrugada) a cadente. */}
              <defs>
                <mask id={g('bite')}>
                  <rect width="48" height="48" fill="#fff" />
                  <circle
                    cx={part === 'noite' ? 27.5 : 31}
                    cy={part === 'noite' ? 15 : 12.5}
                    r={part === 'noite' ? 10.5 : 8.6}
                    fill="#000"
                  />
                </mask>
              </defs>
              {part === 'madrugada' && (
                <g fill="#C9D3FF">
                  <circle cx="7" cy="27" r="0.6" />
                  <circle cx="13" cy="7" r="0.5" />
                  <circle cx="42" cy="30" r="0.55" />
                  <circle cx="35" cy="4.5" r="0.5" />
                  <circle cx="21" cy="40" r="0.45" />
                  <path
                    d="M30 26.5L41 21.5"
                    stroke="#E6EAFF"
                    strokeWidth="1"
                    strokeLinecap="round"
                    opacity="0.85"
                  />
                  <circle cx="41" cy="21.5" r="1" fill="#fff" />
                </g>
              )}
              <circle
                className="dg-glow"
                cx={part === 'noite' ? 21 : 25}
                cy={part === 'noite' ? 22 : 19}
                r={part === 'noite' ? 17 : 14}
                fill={`url(#${g('moonglow')})`}
              />
              <g className="dg-moon">
                <g mask={`url(#${g('bite')})`}>
                  <circle
                    cx={part === 'noite' ? 21 : 25}
                    cy={part === 'noite' ? 22 : 19}
                    r={part === 'noite' ? 11.5 : 9.5}
                    fill={`url(#${g('moon')})`}
                  />
                  <g fill="#E3B54A" opacity="0.5">
                    <circle
                      cx={part === 'noite' ? 14.8 : 19.6}
                      cy={part === 'noite' ? 24 : 21}
                      r="2"
                    />
                    <circle
                      cx={part === 'noite' ? 18.6 : 22.6}
                      cy={part === 'noite' ? 30 : 25.6}
                      r="1.3"
                    />
                    <circle
                      cx={part === 'noite' ? 13.6 : 18.6}
                      cy={part === 'noite' ? 18.4 : 16.4}
                      r="1"
                    />
                  </g>
                </g>
              </g>
              <Spark x={37} y={8} s={1.25} />
              <Spark x={42} y={20} s={0.8} d={0.9} />
              <Spark x={part === 'noite' ? 8 : 9} y={part === 'noite' ? 8 : 34} s={0.7} d={1.6} />
              {part === 'noite' && <Spark x={33} y={30} s={0.55} d={0.4} />}
              <Cloud
                id={g('c1')}
                x={part === 'noite' ? 22 : 2}
                y={part === 'noite' ? 44 : 46}
                s={part === 'noite' ? 1.05 : 0.9}
                top={part === 'noite' ? '#AEB8E8' : '#7D86BF'}
                bottom={part === 'noite' ? '#6C77B5' : '#454C8A'}
                shine={0.35}
                drift
              />
            </>
          )}

          {/* Brilho de vidro no alto do quadradinho. */}
          <rect width="48" height="48" fill={`url(#${g('gloss')})`} />
        </g>
        <rect
          x="0.5"
          y="0.5"
          width="47"
          height="47"
          rx="13.5"
          fill="none"
          stroke="#fff"
          strokeOpacity="0.22"
        />
      </svg>
    </span>
  );
}
