import type { SeasonKey } from '@comandou/shared';
import type { ReactNode } from 'react';

/**
 * Desenhos de cada época do ano (0.367). Tudo em SVG feito à mão, sem imagem nem biblioteca.
 * As cores são da própria época (como as cores de dado dos gráficos), escolhidas para ler no
 * claro e no escuro; nunca a cor da loja, que pode brigar com o vermelho do Natal.
 *
 * Cada época tem:
 * - `Icon` (48 × 48): o desenho grande da saudação e do Super Admin, com uma parte que mexe;
 * - `Badge` (24 × 24): o enfeite pequeno que pousa no canto da logo do restaurante;
 * - `ornaments`: peças do varal (`SeasonGarland`), que se alternam ao longo do fio;
 * - `particles`: o que cai (ou sobe, nos balões) na chuva de 5 s (`SeasonSky`).
 *
 * Classes com `ssn-m-*` são as partes animadas (CSS em `seasons.css`, só `transform`).
 */

export interface Ornament {
  /** Largura e altura da peça, com o ponto de pendurar no meio do topo. */
  w: number;
  h: number;
  node: ReactNode;
}

export interface SeasonArt {
  /** Cores da época, da principal para as de apoio. */
  colors: string[];
  Icon: () => ReactNode;
  Badge: () => ReactNode;
  /** Peças do varal; `flags` = presas direto no fio (bandeirinhas), sem cordinha. */
  ornaments: Ornament[];
  flags?: boolean;
  /** Espaço entre as peças do varal. */
  gap: number;
  /** Desenho das partículas (12 × 12), recebe a cor. */
  particle: (color: string, i: number) => ReactNode;
  /** Partículas sobem (balões) em vez de cair. */
  rise?: boolean;
}

const INK = 'var(--ssn-ink)';

// ---------- peças reaproveitadas ----------

function bulb(color: string): Ornament {
  return {
    w: 14,
    h: 24,
    node: (
      <>
        <rect x="4.5" y="0" width="5" height="6" rx="1.2" fill="#8C96A3" />
        <g className="ssn-m-glow">
          <circle cx="7" cy="15" r="7" fill={color} opacity="0.22" />
        </g>
        <path d="M7 5c3.6 0 5 4.2 5 7.6S10 21 7 21s-5-4.8-5-8.4S3.4 5 7 5z" fill={color} />
        <ellipse cx="5" cy="11" rx="1.3" ry="2.4" fill="#fff" opacity="0.55" />
      </>
    ),
  };
}

function heart(color: string, size = 18): Ornament {
  const s = size / 18;
  return {
    w: size,
    h: size + 4,
    node: (
      <g transform={`translate(0 4) scale(${s})`}>
        <path
          d="M9 16.5S1.5 11.6 1.5 6.4A3.9 3.9 0 0 1 9 4.6a3.9 3.9 0 0 1 7.5 1.8C16.5 11.6 9 16.5 9 16.5z"
          fill={color}
        />
        <path
          d="M4.6 5.6a2 2 0 0 1 2-1.4"
          stroke="#fff"
          strokeWidth="1.3"
          fill="none"
          opacity="0.6"
          strokeLinecap="round"
        />
      </g>
    ),
  };
}

function star(color: string, size = 18): Ornament {
  return {
    w: size,
    h: size + 4,
    node: (
      <g transform={`translate(0 4) scale(${size / 18})`}>
        <path
          d="M9 1.2l2.3 4.9 5.3.7-3.9 3.7 1 5.3L9 13.2l-4.7 2.6 1-5.3L1.4 6.8l5.3-.7z"
          fill={color}
          stroke={INK}
          strokeOpacity="0.12"
          strokeWidth="0.8"
          strokeLinejoin="round"
        />
      </g>
    ),
  };
}

function flag(color: string, w = 20): Ornament {
  return {
    w,
    h: 24,
    node: (
      <>
        <path d={`M0 0H${w}L${w / 2} 22z`} fill={color} />
        <path
          d={`M3 3H${w - 3}`}
          stroke="#fff"
          strokeOpacity="0.45"
          strokeWidth="1.2"
          strokeDasharray="2 2.4"
        />
      </>
    ),
  };
}

function egg(color: string, stripe: string): Ornament {
  return {
    w: 16,
    h: 24,
    node: (
      <>
        <path
          d="M8 3.5c3.6 0 6.4 6 6.4 10.4S11.6 21 8 21s-6.4-2.6-6.4-7.1S4.4 3.5 8 3.5z"
          fill={color}
        />
        <path
          d="M2 12.4c2 1.4 4 1.4 6 0s4-1.4 6 0"
          stroke={stripe}
          strokeWidth="1.8"
          fill="none"
          strokeLinecap="round"
        />
        <path
          d="M2.4 16.2c1.9 1.1 3.8 1.1 5.6 0s3.7-1.1 5.6 0"
          stroke="#fff"
          strokeOpacity="0.7"
          strokeWidth="1.2"
          fill="none"
          strokeDasharray="0.1 2.6"
          strokeLinecap="round"
        />
      </>
    ),
  };
}

function balloon(color: string): Ornament {
  return {
    w: 16,
    h: 28,
    node: (
      <>
        <path d="M8 0v8" stroke="#8C96A3" strokeWidth="0.9" />
        <ellipse cx="8" cy="15" rx="6.6" ry="7.6" fill={color} />
        <path d="M6.8 22.4h2.4L8 24.2z" fill={color} />
        <ellipse cx="5.6" cy="12" rx="1.6" ry="2.6" fill="#fff" opacity="0.5" />
      </>
    ),
  };
}

function flower(petal: string, core: string): Ornament {
  const petals = [0, 72, 144, 216, 288];
  return {
    w: 18,
    h: 24,
    node: (
      <g transform="translate(9 14)">
        {petals.map((a) => (
          <ellipse
            key={a}
            cx="0"
            cy="-4.6"
            rx="3.2"
            ry="4.4"
            fill={petal}
            transform={`rotate(${a})`}
          />
        ))}
        <circle r="2.8" fill={core} />
      </g>
    ),
  };
}

function tag(color: string, text: string): Ornament {
  return {
    w: 20,
    h: 28,
    node: (
      <>
        <path d="M10 0v5" stroke="#8C96A3" strokeWidth="0.9" />
        <path d="M4 7.5L10 4.5l6 3V26a1.6 1.6 0 0 1-1.6 1.6H5.6A1.6 1.6 0 0 1 4 26z" fill={color} />
        <circle cx="10" cy="8.4" r="1.2" fill="var(--cm-surface, #fff)" />
        <text
          x="10"
          y="21"
          textAnchor="middle"
          fontSize="8.6"
          fontWeight="800"
          fill="#fff"
          fontFamily="inherit"
        >
          {text}
        </text>
      </>
    ),
  };
}

function tie(color: string, knot: string): Ornament {
  return {
    w: 14,
    h: 28,
    node: (
      <>
        <path d="M4 3h6l-1 4H5z" fill={knot} />
        <path d="M5 7h4l2.6 13.4L7 26l-4.6-5.6z" fill={color} />
        <path d="M5.6 11l4 2.4M4.6 16l5.6 3" stroke="#fff" strokeOpacity="0.35" strokeWidth="1.1" />
      </>
    ),
  };
}

function mask(color: string, trim: string): Ornament {
  return {
    w: 22,
    h: 20,
    node: (
      <>
        <path
          d="M1.5 8.5C3 5 7 5.2 11 7.2c4-2 8-2.2 9.5 1.3.8 2-.4 6-4 6.2-2.4.1-3.6-1.8-5.5-1.8s-3.1 1.9-5.5 1.8c-3.6-.2-4.8-4.2-4-6.2z"
          fill={color}
        />
        <ellipse cx="6.4" cy="10" rx="2.2" ry="1.4" fill="var(--cm-surface, #fff)" />
        <ellipse cx="15.6" cy="10" rx="2.2" ry="1.4" fill="var(--cm-surface, #fff)" />
        <path
          d="M1.8 8.4C3.4 5.6 7 5.8 11 7.8c4-2 7.6-2.2 9.2.6"
          stroke={trim}
          strokeWidth="1.2"
          fill="none"
        />
      </>
    ),
  };
}

// ---------- partículas ----------

const snow = () => (
  <g style={{ stroke: 'var(--ssn-snow)' }} strokeWidth="1.4" strokeLinecap="round" fill="none">
    <path d="M6 1v10M1.7 3.5l8.6 5M1.7 8.5l8.6-5" />
    <path d="M4.6 1.8L6 3l1.4-1.2M4.6 10.2L6 9l1.4 1.2" strokeWidth="1" />
  </g>
);
const dot = (c: string) => <circle cx="6" cy="6" r="3.6" fill={c} />;
const confetti = (c: string, i: number) =>
  i % 2 ? (
    <rect x="3.5" y="1" width="5" height="10" rx="1.2" fill={c} />
  ) : (
    <circle cx="6" cy="6" r="3.2" fill={c} />
  );
const starP = (c: string) => (
  <path d="M6 .8l1.5 3.3 3.6.4-2.7 2.5.7 3.6L6 8.9l-3.1 1.7.7-3.6L.9 4.5l3.6-.4z" fill={c} />
);
const heartP = (c: string) => (
  <path
    d="M6 11S.8 7.6.8 4.2a2.7 2.7 0 0 1 5.2-1.1 2.7 2.7 0 0 1 5.2 1.1C11.2 7.6 6 11 6 11z"
    fill={c}
  />
);
const petalP = (c: string) => (
  <ellipse cx="6" cy="6" rx="3" ry="5.2" fill={c} transform="rotate(30 6 6)" />
);
const eggP = (c: string) => (
  <path d="M6 1.2c2.6 0 4.4 4 4.4 6.6S8.6 11 6 11s-4.4-.6-4.4-3.2S3.4 1.2 6 1.2z" fill={c} />
);
const flagP = (c: string) => <path d="M1 1.5h10L6 11z" fill={c} />;
const balloonP = (c: string) => (
  <>
    <ellipse cx="6" cy="5" rx="4" ry="4.6" fill={c} />
    <path d="M6 9.6v2.4" stroke="#8C96A3" strokeWidth="0.8" />
  </>
);
const tagP = (c: string) => (
  <>
    <path d="M2.5 3.5L6 1.5l3.5 2V11h-7z" fill={c} />
    <circle cx="6" cy="4" r="0.9" fill="#fff" />
  </>
);

// ---------- épocas ----------

export const SEASON_ART: Record<SeasonKey, SeasonArt> = {
  natal: {
    colors: ['#D93A3A', '#2F8F5B', '#E8B33E', '#9CC3E0'],
    Icon: () => (
      <>
        <rect x="21" y="38" width="6" height="7" rx="1.2" fill="#8A5A3B" />
        <path d="M24 8L10 26h6L8 38h32l-8-12h6z" fill="#2F8F5B" />
        <path
          d="M24 8l-7 9h4l-6 8"
          stroke="#3FAA6E"
          strokeWidth="1.6"
          fill="none"
          strokeLinejoin="round"
        />
        <path
          d="M14 33c5 2 13 2 20-1M17 23c3 1.6 9 1.6 14-.6"
          stroke="#E8B33E"
          strokeWidth="1.4"
          fill="none"
          strokeLinecap="round"
        />
        <circle
          className="ssn-m-blink"
          style={{ ['--d' as string]: '0s' }}
          cx="16"
          cy="34"
          r="2"
          fill="#D93A3A"
        />
        <circle
          className="ssn-m-blink"
          style={{ ['--d' as string]: '.5s' }}
          cx="30"
          cy="33"
          r="2"
          fill="#E8B33E"
        />
        <circle
          className="ssn-m-blink"
          style={{ ['--d' as string]: '1s' }}
          cx="24"
          cy="24"
          r="1.8"
          fill="#D93A3A"
        />
        <g className="ssn-m-twinkle">
          <path
            d="M24 2.5l1.7 3.6 3.9.5-2.9 2.7.7 3.9L24 11.3l-3.4 1.9.7-3.9-2.9-2.7 3.9-.5z"
            fill="#E8B33E"
          />
        </g>
      </>
    ),
    // Gorro do Papai Noel no canto da logo; o pompom balança.
    Badge: () => (
      <>
        <path d="M3 17c1-7 6-12 12-12 3 0 5 2 6 5l-4-1c-1 3-1 6 0 8z" fill="#D93A3A" />
        <rect
          x="1.5"
          y="15.5"
          width="17"
          height="5"
          rx="2.5"
          fill="#F4F4F2"
          stroke="#DADAD6"
          strokeWidth="0.6"
        />
        <g className="ssn-m-bob">
          <circle cx="20.5" cy="10.5" r="2.6" fill="#F4F4F2" stroke="#DADAD6" strokeWidth="0.6" />
        </g>
      </>
    ),
    ornaments: [bulb('#D93A3A'), bulb('#2F8F5B'), bulb('#E8B33E'), bulb('#4F8FD8')],
    gap: 30,
    // Neve, com uma estrelinha dourada de vez em quando.
    particle: (_c, i) => (i % 5 === 0 ? starP('#E8B33E') : snow()),
  },
  'ano-novo': {
    colors: ['#E2B13C', '#C9A24A', '#3E5BA9', '#AEB8C8'],
    Icon: () => (
      <>
        <path
          d="M15 8h18l-2 14a7 7 0 0 1-14 0z"
          fill="#F3D98B"
          stroke="#C9A24A"
          strokeWidth="1.4"
        />
        <path d="M16.6 15h14.8l-1 7a6.4 6.4 0 0 1-12.8 0z" fill="#E2B13C" />
        <path d="M24 29v10M17 41h14" stroke="#C9A24A" strokeWidth="2" strokeLinecap="round" />
        <g className="ssn-m-rise" style={{ ['--d' as string]: '0s' }}>
          <circle cx="21" cy="19" r="1.1" fill="#fff" />
        </g>
        <g className="ssn-m-rise" style={{ ['--d' as string]: '.7s' }}>
          <circle cx="26" cy="21" r="0.9" fill="#fff" />
        </g>
        <g className="ssn-m-rise" style={{ ['--d' as string]: '1.3s' }}>
          <circle cx="24" cy="18" r="0.8" fill="#fff" />
        </g>
        <g className="ssn-m-twinkle">
          <path
            d="M38 6l1.2 2.6 2.8.4-2 1.9.5 2.8L38 12.4l-2.5 1.3.5-2.8-2-1.9 2.8-.4z"
            fill="#E2B13C"
          />
        </g>
        <circle cx="9" cy="12" r="1.4" fill="#3E5BA9" />
        <circle cx="40" cy="22" r="1.1" fill="#AEB8C8" />
      </>
    ),
    Badge: () => (
      <g className="ssn-m-twinkle">
        <path
          d="M12 2l2.3 5.6 6 .5-4.6 3.9 1.4 5.9L12 14.8 6.9 17.9l1.4-5.9-4.6-3.9 6-.5z"
          fill="#E2B13C"
          stroke="#C9A24A"
          strokeWidth="0.7"
        />
      </g>
    ),
    ornaments: [star('#E2B13C'), bulb('#E2B13C'), star('#AEB8C8', 14), bulb('#3E5BA9')],
    gap: 30,
    particle: (c, i) => (i % 3 === 0 ? starP(c) : dot(c)),
  },
  carnaval: {
    colors: ['#E0457B', '#F5B82E', '#22A39F', '#7B4FD0'],
    Icon: () => (
      <>
        <g className="ssn-m-sway-slow">
          <path d="M33 16c2-8 7-11 11-11-3 3-4 8-6 12z" fill="#22A39F" />
          <path d="M31 17c0-7 3-11 6-12-1 4-1 8-2 12z" fill="#F5B82E" />
        </g>
        <path
          d="M4 22c2-6 9-6 16-2.6C27 16 34 16 37 22c1.6 3.6-.8 10-7 10.4-4.4.3-6.4-3-9.4-3s-5 3.3-9.4 3C4.8 32 2.4 25.6 4 22z"
          fill="#E0457B"
        />
        <ellipse cx="12.5" cy="24.4" rx="3.8" ry="2.6" fill="var(--cm-surface, #fff)" />
        <ellipse cx="28.5" cy="24.4" rx="3.8" ry="2.6" fill="var(--cm-surface, #fff)" />
        <path
          d="M5 21.6c2.6-4.6 9-4.6 15.6-1C27 17 33.6 17 36.6 21.6"
          stroke="#F5B82E"
          strokeWidth="1.6"
          fill="none"
        />
        <circle cx="20.6" cy="29.6" r="1.4" fill="#7B4FD0" />
        <path
          d="M8 40c3-2 6 2 9 0s6 2 9 0 6 2 9 0"
          stroke="#7B4FD0"
          strokeWidth="1.6"
          fill="none"
          strokeLinecap="round"
        />
      </>
    ),
    Badge: () => (
      <g className="ssn-m-sway-slow">
        <path
          d="M2 10c1-3 4.6-3 8-1.2 3.4-1.8 7-1.8 8 1.2.7 1.8-.4 5-3.4 5.2-2 .1-3-1.5-4.6-1.5S7.4 15.3 5.4 15.2C2.4 15 1.3 11.8 2 10z"
          fill="#E0457B"
        />
        <ellipse cx="6" cy="11.4" rx="1.8" ry="1.2" fill="#fff" />
        <ellipse cx="14" cy="11.4" rx="1.8" ry="1.2" fill="#fff" />
        <path d="M17 9c1-4 3.6-6 6-6-1.8 1.6-2.4 4-3.4 6.4z" fill="#22A39F" />
      </g>
    ),
    ornaments: [
      flag('#E0457B', 16),
      mask('#7B4FD0', '#F5B82E'),
      flag('#F5B82E', 16),
      flag('#22A39F', 16),
    ],
    gap: 22,
    particle: (c, i) => confetti(c, i),
  },
  pascoa: {
    colors: ['#A68BDB', '#7CCBA2', '#F2C94C', '#F29BB5'],
    Icon: () => (
      <>
        <ellipse cx="24" cy="43" rx="11" ry="2" fill={INK} opacity="0.08" />
        <g className="ssn-m-wobble">
          <path d="M24 6c8 0 13 12 13 20s-5.8 16-13 16-13-7-13-16S16 6 24 6z" fill="#A68BDB" />
          <path
            d="M11.6 22c4 3 8.2 3 12.4 0s8.4-3 12.4 0"
            stroke="#F2C94C"
            strokeWidth="3"
            fill="none"
            strokeLinecap="round"
          />
          <path
            d="M12 30c4 2.4 8 2.4 12 0s8-2.4 12 0"
            stroke="#7CCBA2"
            strokeWidth="2.6"
            fill="none"
            strokeLinecap="round"
          />
          <circle cx="18" cy="14" r="1.6" fill="#F29BB5" />
          <circle cx="28" cy="12" r="1.4" fill="#fff" opacity="0.8" />
          <circle cx="30" cy="37" r="1.5" fill="#F29BB5" />
          <ellipse cx="18" cy="17" rx="2" ry="4" fill="#fff" opacity="0.3" />
        </g>
      </>
    ),
    // Orelhas de coelho aparecendo atrás da logo.
    Badge: () => (
      <g className="ssn-m-wiggle">
        <path
          d="M7 22c-3-6-3-14 0-18 3 3 4 11 3 18z"
          fill="#F4F4F2"
          stroke="#DADAD6"
          strokeWidth="0.7"
        />
        <path d="M7.6 19c-1.6-4-1.6-9 0-12 1.6 2.4 2 7.4 1.4 12z" fill="#F29BB5" />
        <path
          d="M14 22c0-7 2-15 6-17 1.6 4 0 12-3 17z"
          fill="#F4F4F2"
          stroke="#DADAD6"
          strokeWidth="0.7"
        />
        <path d="M15.4 19c.4-4.6 1.6-9.6 4-11.4.6 3-.4 8-2.4 11.4z" fill="#F29BB5" />
      </g>
    ),
    ornaments: [
      egg('#A68BDB', '#F2C94C'),
      egg('#7CCBA2', '#fff'),
      egg('#F29BB5', '#A68BDB'),
      egg('#F2C94C', '#7CCBA2'),
    ],
    gap: 30,
    particle: (c) => eggP(c),
  },
  maes: {
    colors: ['#E2688C', '#F4A9BE', '#6BAF7E', '#F2C94C'],
    Icon: () => (
      <>
        <path d="M24 44V24" stroke="#6BAF7E" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M24 36c-6 0-10-4-11-9 6 0 10 3 11 9z" fill="#6BAF7E" />
        <path d="M24 32c5-1 8-5 8-9-5 .4-8 4-8 9z" fill="#83C394" />
        <g className="ssn-m-sway-slow">
          <path
            d="M24 26c-7 0-10-6-10-12 3 2 5 3 6 6 0-5 2-9 4-12 2 3 4 7 4 12 1-3 3-4 6-6 0 6-3 12-10 12z"
            fill="#E2688C"
          />
          <path d="M24 26c-3 0-5-3-5-7 2 1 3 2 5 5 2-3 3-4 5-5 0 4-2 7-5 7z" fill="#F4A9BE" />
        </g>
        <g className="ssn-m-beat" style={{ ['--d' as string]: '.3s' }}>
          <path
            d="M38 12s-4-2.6-4-5.4a2 2 0 0 1 4-1 2 2 0 0 1 4 1C42 9.4 38 12 38 12z"
            fill="#E2688C"
          />
        </g>
      </>
    ),
    Badge: () => (
      <g className="ssn-m-spin-slow">
        <g transform="translate(12 12)">
          {[0, 72, 144, 216, 288].map((a) => (
            <ellipse
              key={a}
              cx="0"
              cy="-5"
              rx="3.6"
              ry="5"
              fill="#E2688C"
              transform={`rotate(${a})`}
            />
          ))}
          <circle r="3.2" fill="#F2C94C" />
        </g>
      </g>
    ),
    ornaments: [
      flower('#E2688C', '#F2C94C'),
      heart('#F4A9BE', 14),
      flower('#F4A9BE', '#E2688C'),
      heart('#E2688C', 14),
    ],
    gap: 28,
    particle: (c, i) => (i % 3 === 0 ? heartP(c) : petalP(c)),
  },
  namorados: {
    colors: ['#E04A5F', '#F27C97', '#B8325A', '#F6C1CC'],
    Icon: () => (
      <>
        <g className="ssn-m-beat" style={{ ['--d' as string]: '0s' }}>
          <path
            d="M18 38S5 29.6 5 20.6A6.8 6.8 0 0 1 18 17.4a6.8 6.8 0 0 1 13 3.2C31 29.6 18 38 18 38z"
            fill="#E04A5F"
          />
          <path
            d="M10 18.6a3.4 3.4 0 0 1 3.4-2.4"
            stroke="#fff"
            strokeWidth="1.8"
            fill="none"
            opacity="0.6"
            strokeLinecap="round"
          />
        </g>
        <g className="ssn-m-beat" style={{ ['--d' as string]: '.25s' }}>
          <path
            d="M33 25s-8-5.2-8-10.8a4.2 4.2 0 0 1 8-2 4.2 4.2 0 0 1 8 2C41 19.8 33 25 33 25z"
            fill="#F27C97"
          />
        </g>
      </>
    ),
    Badge: () => (
      <g className="ssn-m-beat">
        <path
          d="M12 21S3 15.2 3 9a4.6 4.6 0 0 1 9-2.2A4.6 4.6 0 0 1 21 9c0 6.2-9 12-9 12z"
          fill="#E04A5F"
        />
        <path
          d="M6.6 8a2.3 2.3 0 0 1 2.3-1.7"
          stroke="#fff"
          strokeWidth="1.4"
          fill="none"
          opacity="0.6"
          strokeLinecap="round"
        />
      </g>
    ),
    ornaments: [heart('#E04A5F'), heart('#F27C97', 14), heart('#B8325A', 16), heart('#F27C97', 14)],
    gap: 26,
    particle: (c) => heartP(c),
  },
  junina: {
    colors: ['#D9483B', '#F2B632', '#2F7BC2', '#3F9D5A', '#EE7D2E'],
    Icon: () => (
      <>
        <path d="M10 41l28-7M10 34l28 7" stroke="#8A5A3B" strokeWidth="3.4" strokeLinecap="round" />
        <g className="ssn-m-flame" style={{ ['--d' as string]: '0s' }}>
          <path
            d="M24 34c-7 0-10-5-9-10 1 2 3 3 4 3-1-6 2-12 7-16-1 5 2 7 4 10 1-2 1-4 0-6 4 3 5 8 4 12-1 5-4 7-10 7z"
            fill="#EE7D2E"
          />
        </g>
        <g className="ssn-m-flame" style={{ ['--d' as string]: '.35s' }}>
          <path
            d="M24 34c-4 0-6-3-5-6 1 1 2 1 3 1-1-3 1-6 3-8 0 3 2 4 3 6 1-1 1-2 1-3 2 2 2 4 1 6s-2 4-6 4z"
            fill="#F2B632"
          />
        </g>
      </>
    ),
    // Chapéu de palha no canto da logo.
    Badge: () => (
      <g className="ssn-m-tilt">
        <ellipse
          cx="12"
          cy="16"
          rx="11"
          ry="3.6"
          fill="#E8C267"
          stroke="#B88A2E"
          strokeWidth="0.7"
        />
        <path
          d="M6.4 15.6C6.4 9 8.6 5.6 12 5.6s5.6 3.4 5.6 10z"
          fill="#F0CF7A"
          stroke="#B88A2E"
          strokeWidth="0.7"
        />
        <path d="M6.6 13.4h10.8" stroke="#D9483B" strokeWidth="1.6" />
        <path
          d="M3 16.6l1.4 1.2M7 18.6l.8 1.2M17 18.6l-.6 1.2M21 16.6l-1.4 1.2"
          stroke="#B88A2E"
          strokeWidth="0.7"
        />
      </g>
    ),
    ornaments: [
      flag('#D9483B'),
      flag('#F2B632'),
      flag('#2F7BC2'),
      flag('#3F9D5A'),
      flag('#EE7D2E'),
    ],
    flags: true,
    gap: 4,
    particle: (c) => flagP(c),
  },
  pais: {
    colors: ['#2F4A7A', '#4F7FC4', '#D99A3D', '#AEB8C8'],
    Icon: () => (
      <>
        <path d="M12 6l12 7 12-7v8l-12 5-12-5z" fill="#E7EAF0" stroke="#AEB8C8" strokeWidth="1" />
        <g className="ssn-m-sway-slow">
          <path d="M20.6 13h6.8l-1.4 5h-4z" fill="#D99A3D" />
          <path d="M22 18h4l3.6 17L24 42l-5.6-7z" fill="#2F4A7A" />
          <path d="M22.6 23l5 3M21.4 29l6.6 4" stroke="#4F7FC4" strokeWidth="1.8" />
        </g>
      </>
    ),
    // Gravata borboleta no canto da logo.
    Badge: () => (
      <g className="ssn-m-tilt">
        <path d="M12 12L3 6.5v11z" fill="#2F4A7A" />
        <path d="M12 12l9-5.5v11z" fill="#2F4A7A" />
        <path d="M4.5 9l5 2.2M19.5 9l-5 2.2" stroke="#4F7FC4" strokeWidth="1" />
        <rect x="9.6" y="9.4" width="4.8" height="5.2" rx="1.4" fill="#D99A3D" />
      </g>
    ),
    ornaments: [
      tie('#2F4A7A', '#D99A3D'),
      star('#D99A3D', 14),
      tie('#4F7FC4', '#2F4A7A'),
      star('#AEB8C8', 14),
    ],
    gap: 30,
    particle: (c) => starP(c),
  },
  criancas: {
    colors: ['#F05A5A', '#F7C548', '#4D9DE0', '#5CC27A'],
    Icon: () => (
      <>
        <path
          d="M17 26c1 6-2 10 0 17M30 22c-1 7 2 12 0 21"
          stroke="#8C96A3"
          strokeWidth="1.2"
          fill="none"
        />
        <g className="ssn-m-float" style={{ ['--d' as string]: '0s' }}>
          <ellipse cx="17" cy="17" rx="8" ry="9.4" fill="#F05A5A" />
          <path d="M15.6 26h2.8L17 28z" fill="#F05A5A" />
          <ellipse cx="14" cy="13.6" rx="2" ry="3.2" fill="#fff" opacity="0.45" />
        </g>
        <g className="ssn-m-float" style={{ ['--d' as string]: '.8s' }}>
          <ellipse cx="31" cy="13" rx="7" ry="8.2" fill="#4D9DE0" />
          <path d="M29.8 21h2.4L31 22.8z" fill="#4D9DE0" />
          <ellipse cx="28.4" cy="10" rx="1.8" ry="2.8" fill="#fff" opacity="0.45" />
        </g>
        <g className="ssn-m-float" style={{ ['--d' as string]: '1.4s' }}>
          <ellipse cx="38" cy="26" rx="5" ry="5.8" fill="#F7C548" />
          <path d="M37 31.6h2L38 33z" fill="#F7C548" />
        </g>
      </>
    ),
    Badge: () => (
      <g className="ssn-m-float">
        <path d="M14 15.6c.6 3-1 5 0 8" stroke="#8C96A3" strokeWidth="0.9" fill="none" />
        <ellipse cx="14" cy="8.6" rx="6.4" ry="7.4" fill="#4D9DE0" />
        <path d="M12.8 15.6h2.4L14 17.2z" fill="#4D9DE0" />
        <ellipse cx="11.6" cy="6" rx="1.6" ry="2.6" fill="#fff" opacity="0.5" />
      </g>
    ),
    ornaments: [balloon('#F05A5A'), balloon('#F7C548'), balloon('#4D9DE0'), balloon('#5CC27A')],
    gap: 30,
    particle: (c) => balloonP(c),
    rise: true,
  },
  'black-friday': {
    colors: ['#23272E', '#F2B632', '#E0457B', '#8C96A3'],
    Icon: () => (
      <>
        <g className="ssn-m-swing">
          <path d="M24 3v7" stroke="#8C96A3" strokeWidth="1.4" />
          <path
            d="M12 15l12-6 12 6v24a3 3 0 0 1-3 3H15a3 3 0 0 1-3-3z"
            fill="#23272E"
            stroke="#5A6270"
            strokeWidth="0.8"
          />
          <circle cx="24" cy="15" r="2" fill="var(--cm-surface, #fff)" />
          <text
            x="24"
            y="34"
            textAnchor="middle"
            fontSize="14"
            fontWeight="800"
            fill="#F2B632"
            fontFamily="inherit"
          >
            %
          </text>
        </g>
      </>
    ),
    Badge: () => (
      <g className="ssn-m-swing">
        <path
          d="M6 7l6-4 6 4v13a1.6 1.6 0 0 1-1.6 1.6H7.6A1.6 1.6 0 0 1 6 20z"
          fill="#23272E"
          stroke="#5A6270"
          strokeWidth="0.6"
        />
        <circle cx="12" cy="7.4" r="1.2" fill="#fff" />
        <text
          x="12"
          y="18"
          textAnchor="middle"
          fontSize="8"
          fontWeight="800"
          fill="#F2B632"
          fontFamily="inherit"
        >
          %
        </text>
      </g>
    ),
    ornaments: [tag('#23272E', '%'), tag('#F2B632', '%'), tag('#23272E', '−'), tag('#E0457B', '%')],
    gap: 30,
    particle: (c) => tagP(c),
  },
};
