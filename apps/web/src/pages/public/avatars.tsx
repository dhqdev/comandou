import { autoAvatar, type CustomerAvatar } from '@comandou/shared';
import { useId, useState, type CSSProperties, type ReactNode } from 'react';
import './avatars.css';

/**
 * Avatares do cliente, no mesmo estilo das ilustrações do cardápio (traço escuro, cores
 * chapadas, a cor da loja na roupa ou no boné). Cada um é uma combinação de pele, cabelo,
 * roupa e um detalhe; quem não escolheu ganha um fixo pelo id da conta.
 */

const SKIN = ['#ffd9b8', '#f2c094', '#d9975e', '#a86b3c', '#6e4227'] as const;
const HAIR = {
  preto: '#2b1d16',
  castanho: '#6b3d2a',
  ruivo: '#b5523b',
  loiro: '#e9b44c',
  grisalho: '#b9b2ac',
} as const;
// Roupa, boné e fundo só nos tons da cor da loja (o admin troca a cor e os avatares acompanham).
const BRAND = 'var(--cm-brand-500)';
const ACCENT = 'var(--cm-brand-700)';
const SHIRT_SOFT = 'color-mix(in oklab, var(--cm-brand-500) 45%, #fff)';
/**
 * Fundos (0.314.1, David: "melhore os avatares"): cada avatar com um tom pastel próprio, em
 * degradê, para a grade de escolha não virar um monte de círculos da mesma cor. A roupa continua
 * na cor da loja.
 */
const BG = {
  menta: '#d3f0e2',
  ceu: '#d5e8fb',
  lilas: '#e5dcfa',
  manteiga: '#fbeec4',
  pessego: '#fddccb',
  rosa: '#f9d6e2',
} as const;

type Hair = 'curto' | 'cacheado' | 'longo' | 'coque' | 'crespo' | 'lateral' | 'nenhum';
type Hat = 'chef' | 'bone' | 'gorro' | 'capacete';
interface Look {
  label: string;
  skin: string;
  hair: Hair;
  hairColor: string;
  hat?: Hat;
  shirt: string;
  bg: string;
  glasses?: boolean;
  beard?: boolean;
  mustache?: boolean;
  earrings?: boolean;
  /** Olhos: bolinha que pisca (padrão) ou fechados de alegria (^ ^). */
  eyes?: 'dot' | 'happy';
  /** Boca: sorriso (padrão), sorriso aberto com os dentes ou de lado. */
  mouth?: 'smile' | 'grin' | 'smirk';
}

export const AVATAR_LOOKS: Record<CustomerAvatar, Look> = {
  curto: {
    label: 'Cabelo curto',
    skin: SKIN[0],
    hair: 'curto',
    hairColor: HAIR.castanho,
    shirt: BRAND,
    bg: BG.ceu,
    mouth: 'grin',
  },
  cacheado: {
    label: 'Cabelo cacheado',
    skin: SKIN[2],
    hair: 'cacheado',
    hairColor: HAIR.preto,
    shirt: ACCENT,
    bg: BG.pessego,
    mouth: 'smile',
    eyes: 'happy',
  },
  chef: {
    label: 'Chef',
    skin: SKIN[1],
    hair: 'curto',
    hairColor: HAIR.preto,
    hat: 'chef',
    mustache: true,
    shirt: '#ffffff',
    bg: BG.manteiga,
    mouth: 'grin',
  },
  bone: {
    label: 'Boné',
    skin: SKIN[3],
    hair: 'curto',
    hairColor: HAIR.preto,
    hat: 'bone',
    shirt: SHIRT_SOFT,
    bg: BG.menta,
    mouth: 'smirk',
  },
  oculos: {
    label: 'Óculos',
    skin: SKIN[0],
    hair: 'longo',
    hairColor: HAIR.ruivo,
    glasses: true,
    shirt: SHIRT_SOFT,
    bg: BG.lilas,
    mouth: 'smile',
  },
  coque: {
    label: 'Coque',
    skin: SKIN[4],
    hair: 'coque',
    hairColor: HAIR.preto,
    earrings: true,
    shirt: ACCENT,
    bg: BG.rosa,
    mouth: 'grin',
    eyes: 'happy',
  },
  barba: {
    label: 'Barba',
    skin: SKIN[1],
    hair: 'lateral',
    hairColor: HAIR.castanho,
    beard: true,
    shirt: ACCENT,
    bg: BG.manteiga,
    mouth: 'grin',
  },
  gorro: {
    label: 'Gorro',
    skin: SKIN[2],
    hair: 'curto',
    hairColor: HAIR.castanho,
    hat: 'gorro',
    shirt: BRAND,
    bg: BG.ceu,
    mouth: 'smile',
    eyes: 'happy',
  },
  crespo: {
    label: 'Cabelo crespo',
    skin: SKIN[4],
    hair: 'crespo',
    hairColor: HAIR.preto,
    shirt: SHIRT_SOFT,
    bg: BG.menta,
    mouth: 'grin',
  },
  capacete: {
    label: 'Capacete',
    skin: SKIN[1],
    hair: 'nenhum',
    hairColor: HAIR.preto,
    hat: 'capacete',
    shirt: ACCENT,
    bg: BG.pessego,
    mouth: 'grin',
  },
  grisalho: {
    label: 'Cabelo grisalho',
    skin: SKIN[0],
    hair: 'coque',
    hairColor: HAIR.grisalho,
    glasses: true,
    shirt: SHIRT_SOFT,
    bg: BG.lilas,
    mouth: 'smile',
  },
  longo: {
    label: 'Cabelo longo',
    skin: SKIN[1],
    hair: 'longo',
    hairColor: HAIR.loiro,
    shirt: BRAND,
    bg: BG.rosa,
    mouth: 'smirk',
  },
};

/** Círculos que viram uma forma só (cachos, nuvem do chapéu): contorno por fora, sem riscos dentro. */
function Puffs({ c, fill }: { c: [number, number, number][]; fill: string }) {
  return (
    <>
      {c.map(([x, y, r], i) => (
        <circle key={`o${i}`} cx={x} cy={y} r={r} className="av-ink-fill" strokeWidth="4.4" />
      ))}
      {c.map(([x, y, r], i) => (
        <circle key={`f${i}`} cx={x} cy={y} r={r} fill={fill} />
      ))}
    </>
  );
}

const CURLS: [number, number, number][] = [
  [32, 40, 8],
  [34, 30, 8.5],
  [42, 23, 9],
  [52, 21, 9],
  [61, 25, 8.5],
  [67, 33, 8],
  [69, 42, 7],
];
const AFRO: [number, number, number][] = [
  [50, 34, 24],
  [30, 42, 11],
  [70, 42, 11],
  [36, 22, 12],
  [64, 22, 12],
];

function backHair(l: Look): ReactNode {
  const f = l.hairColor;
  if (l.hat === 'capacete') return null;
  switch (l.hair) {
    case 'longo':
      return (
        <path
          className="av-ink"
          fill={f}
          d="M28 46 C26 26 37 17 50 17 C63 17 74 26 72 46 L75 80 C66 86 34 86 25 80 Z"
        />
      );
    case 'coque':
      return <circle className="av-ink" fill={f} cx="50" cy="15" r="9" />;
    case 'crespo':
      return <Puffs c={AFRO} fill={f} />;
    default:
      return null;
  }
}

/** Brilho do cabelo liso (curto, de lado e longo): um risco claro no alto da cabeça. */
function hairShine(l: Look): ReactNode {
  if (l.hat || !['curto', 'lateral', 'longo', 'coque'].includes(l.hair)) return null;
  return <path className="av-hairshine" d="M38 31 C40.5 27.5 44 25.5 48.5 25" />;
}

function frontHair(l: Look): ReactNode {
  const f = l.hairColor;
  if (l.hat === 'capacete') return null;
  switch (l.hair) {
    case 'curto':
    case 'coque':
      return (
        <path
          className="av-ink"
          fill={f}
          d="M31 45 C29 30 38 21 50 21 C62 21 71 30 69 45 C66 37 60 31 50 31 C42 31 35 36 31 45 Z"
        />
      );
    case 'lateral':
      return (
        <path
          className="av-ink"
          fill={f}
          d="M31 45 C28 29 38 20 51 20 C64 20 72 29 69 45 C66 38 62 33 56 31 C50 36 40 37 31 45 Z"
        />
      );
    case 'longo':
      return (
        <path
          className="av-ink"
          fill={f}
          d="M31 47 C30 30 39 21 50 21 C61 21 70 30 69 47 C65 38 58 32 51 29 C46 35 38 40 31 47 Z"
        />
      );
    case 'cacheado':
      return <Puffs c={CURLS} fill={f} />;
    case 'crespo':
      return (
        <path
          fill={f}
          d="M31 44 C30 32 38 24 50 24 C62 24 70 32 69 44 C64 37 58 34 50 34 C42 34 36 37 31 44 Z"
        />
      );
    default:
      return null;
  }
}

function hat(l: Look): ReactNode {
  switch (l.hat) {
    case 'chef':
      return (
        <>
          <Puffs
            c={[
              [37, 24, 9.5],
              [50, 17, 11],
              [63, 24, 9.5],
            ]}
            fill="#fff"
          />
          <rect className="av-ink" fill="#fff" x="32" y="25" width="36" height="12" rx="3" />
        </>
      );
    case 'bone':
      // Mais alto que antes (0.337): a aba não cobre mais os olhos.
      return (
        <>
          <path
            className="av-ink"
            fill={BRAND}
            d="M29.5 37 C29.5 23 38.5 16 50 16 C61.5 16 70.5 23 70.5 37 Z"
          />
          <path
            className="av-ink"
            fill="var(--cm-brand-600)"
            d="M50 37 H80 C83.5 37 83.5 42 79.5 42 H50 Z"
          />
          <circle
            className="av-ink"
            fill="var(--cm-brand-600)"
            cx="50"
            cy="16"
            r="3"
            strokeWidth="2"
          />
          <path className="av-shine" d="M37 29 C39 25 42 23 46 22" />
        </>
      );
    case 'gorro':
      return (
        <>
          <circle className="av-ink av-pom" fill="#fff" cx="50" cy="10" r="5.5" />
          <path
            className="av-ink"
            fill={ACCENT}
            d="M29.5 36 C29.5 21 38.5 13 50 13 C61.5 13 70.5 21 70.5 36 Z"
          />
          <rect
            className="av-ink"
            fill={ACCENT}
            x="27.5"
            y="31"
            width="45"
            height="9.5"
            rx="4.75"
          />
          <path
            className="av-rib"
            d="M36 33 V38.5 M44 33 V38.5 M52 33 V38.5 M60 33 V38.5 M66 33 V38.5"
          />
        </>
      );
    case 'capacete':
      // Capacete aberto (0.337): o rosto aparece; a viseira fica levantada e às vezes desce.
      return (
        <>
          <path
            className="av-ink"
            fill="#fff"
            d="M26 54 C24 31 36 16 50 16 C64 16 76 31 74 54 C74 58 71 60 68 60 H66.5 C67.5 44 61 33.5 50 33.5 C39 33.5 32.5 44 33.5 60 H32 C29 60 26 58 26 54 Z"
          />
          <path className="av-stripe" d="M29.5 41 C31.5 29 39.5 21.5 50 20.5" />
          <path className="av-strap" d="M33.6 59 Q37 65.5 44 65" />
          <g className="av-visor">
            <path
              className="av-ink"
              fill="var(--av-ink)"
              d="M32.5 32 C35.5 23.5 42.5 20 50 20 C57.5 20 64.5 23.5 67.5 32 C62.5 29 56.5 28 50 28 C43.5 28 37.5 29 32.5 32 Z"
            />
            <path className="av-visor-shine" d="M40 25.5 C43 24 47 23.4 50 23.4" />
          </g>
        </>
      );
    default:
      return null;
  }
}

/** Boca de cada um: sorriso, sorriso aberto (com os dentes) ou de lado. */
function mouth(l: Look): ReactNode {
  if (l.mouth === 'grin')
    return (
      <g className="av-grin">
        <path d="M44 55.6 Q50 63.5 56 55.6 Q50 57.2 44 55.6 Z" />
        <path className="av-teeth" d="M45.6 56.5 Q50 57.8 54.4 56.5 L54 57.5 Q50 58.8 46 57.5 Z" />
      </g>
    );
  const d = l.mouth === 'smirk' ? 'M45 56.8 Q51 59.8 56 55.2' : 'M44.5 56 Q50 61 55.5 56';
  return <path className={l.beard ? 'av-mouth av-mouth--beard' : 'av-mouth'} d={d} />;
}

/**
 * Desenho de um avatar (quadrado, recortado em círculo). Desde a 0.337 (pedido do David: "mais
 * bonitos, trabalhe bem no rosto de cada um, uma animação em cada um") a figura é 10% maior no
 * círculo, os olhos e a boca são quase pretos (aparecem em toda pele), cada um tem a sua
 * expressão e, com `live`, a sua animação (só transform; parada com "reduzir movimento"):
 * piscar, inclinar a cabeça, cachos e coque que pulam, chapéu que balança, boné que cumprimenta,
 * brilho nos óculos, viseira que desce, cabelo que balança.
 */
export function AvatarArt({
  id,
  className = '',
  live,
}: {
  id: CustomerAvatar;
  className?: string;
  /** Anima (escolha do avatar e foto grande do perfil); nas listas fica parado. */
  live?: boolean;
}) {
  const key = id in AVATAR_LOOKS ? id : 'curto';
  const l = AVATAR_LOOKS[key];
  const clip = useId().replace(/:/g, '');
  const helmet = l.hat === 'capacete';
  const dark = l.skin === SKIN[3] || l.skin === SKIN[4];
  const order = Object.keys(AVATAR_LOOKS).indexOf(key);
  return (
    <svg
      className={`av ${className}`}
      viewBox="0 0 100 100"
      aria-hidden
      focusable="false"
      data-anim={key}
      data-live={live || undefined}
      data-tone={dark ? 'dark' : undefined}
      style={
        {
          '--av-skin': l.skin,
          '--av-d': `${(order * 0.37).toFixed(2)}s`,
        } as CSSProperties
      }
    >
      <defs>
        <clipPath id={clip}>
          <circle cx="50" cy="50" r="50" />
        </clipPath>
        <clipPath id={`${clip}f`}>
          <ellipse cx="50" cy="44" rx="19" ry="21" />
        </clipPath>
        <clipPath id={`${clip}l`}>
          <circle cx="43.5" cy="46" r="5.6" />
          <circle cx="56.5" cy="46" r="5.6" />
        </clipPath>
        <radialGradient id={`${clip}g`} cx="35%" cy="28%" r="80%">
          <stop offset="0" stopColor="#fff" stopOpacity="0.75" />
          <stop offset="0.6" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g clipPath={`url(#${clip})`}>
        <rect width="100" height="100" fill={l.bg} />
        <rect width="100" height="100" fill={`url(#${clip}g)`} />
        {/* A figura inteira 10% maior, com a cabeça no meio do círculo. */}
        <g transform="translate(50 46) scale(1.1) translate(-50 -44)">
          <g className="av-back">{backHair(l)}</g>
          <path
            className="av-ink"
            fill={l.shirt}
            d="M10 106 C12 82 29 71 50 71 C71 71 88 82 90 106 Z"
          />
          <path className="av-ink av-skin" d="M43 60 V72 C46 76 54 76 57 72 V60 Z" />
          {/* Sombra do queixo no pescoço. */}
          <path className="av-shade" d="M43 61 Q50 69 57 61 V66 Q50 71 43 66 Z" />
          <path className="av-collar" d="M42 73 Q50 82 58 73" />
          {l.hat === 'chef' && (
            <g className="av-buttons">
              <circle cx="45" cy="87" r="1.6" />
              <circle cx="55" cy="87" r="1.6" />
              <circle cx="45" cy="95" r="1.6" />
              <circle cx="55" cy="95" r="1.6" />
            </g>
          )}
          <g className="av-head">
            {!helmet && (
              <>
                <circle className="av-ink av-skin" cx="31" cy="47" r="5" />
                <circle className="av-ink av-skin" cx="69" cy="47" r="5" />
              </>
            )}
            {l.earrings && (
              <>
                <circle className="av-ink" fill={BRAND} cx="30" cy="55" r="2.6" strokeWidth="1.6" />
                <circle className="av-ink" fill={BRAND} cx="70" cy="55" r="2.6" strokeWidth="1.6" />
              </>
            )}
            <ellipse className="av-ink av-skin" cx="50" cy="44" rx="19" ry="21" />
            {/* Sombra leve do lado direito do rosto (volume). */}
            <ellipse
              className="av-shade"
              cx="58"
              cy="49"
              rx="17"
              ry="20"
              clipPath={`url(#${clip}f)`}
            />
            {l.beard && (
              <path
                className="av-ink"
                fill={l.hairColor}
                d="M31.5 46 C32 61 40 66 50 66 C60 66 68 61 68.5 46 C66 54 60 56 50 56 C40 56 34 54 31.5 46 Z"
              />
            )}
            <path className="av-brow" d="M39.5 40 Q43.5 37.6 47 39.4" />
            <path className="av-brow" d="M53 39.4 Q56.5 37.6 60.5 40" />
            {l.eyes === 'happy' ? (
              <g className="av-happy">
                <path d="M41 46.8 Q43.5 43.4 46 46.8" />
                <path d="M54 46.8 Q56.5 43.4 59 46.8" />
              </g>
            ) : (
              <g className="av-eyes">
                <ellipse className="av-eye" cx="43.5" cy="46" rx="2.5" ry="3.1" />
                <ellipse className="av-eye" cx="56.5" cy="46" rx="2.5" ry="3.1" />
                <circle className="av-sparkle" cx="44.4" cy="44.8" r="0.95" />
                <circle className="av-sparkle" cx="57.4" cy="44.8" r="0.95" />
              </g>
            )}
            <path className="av-nose" d="M49 50.5 Q50.5 52 52 50.5" />
            <circle className="av-blush" cx="38" cy="52.5" r="3.6" />
            <circle className="av-blush" cx="62" cy="52.5" r="3.6" />
            {mouth(l)}
            {l.mustache && (
              <path
                className="av-ink"
                fill={l.hairColor}
                strokeWidth="1.8"
                d="M42 53.5 C45 50.5 48.5 51 50 53 C51.5 51 55 50.5 58 53.5 C55 56.5 51.5 55.5 50 54.5 C48.5 55.5 45 56.5 42 53.5 Z"
              />
            )}
            {l.glasses && (
              <g className="av-glasses">
                <circle cx="43.5" cy="46" r="6.2" />
                <circle cx="56.5" cy="46" r="6.2" />
                <path d="M49.7 46 H50.3 M37.3 45 L32 43.5 M62.7 45 L68 43.5" />
                <g clipPath={`url(#${clip}l)`}>
                  <path className="av-glint" d="M36 52 L44 38 M40 52 L46 41.5" />
                </g>
              </g>
            )}
            <g className="av-hair">{frontHair(l)}</g>
            {hairShine(l)}
            <g className="av-hat">{hat(l)}</g>
          </g>
        </g>
      </g>
      <circle className="av-rim" cx="50" cy="50" r="48.5" />
    </svg>
  );
}

/** Quem aparece no perfil: a foto (se pôs), o avatar escolhido ou o automático da conta. */
export function avatarOf(c: { id: string; avatar?: string | null }): CustomerAvatar {
  return c.avatar && c.avatar in AVATAR_LOOKS ? (c.avatar as CustomerAvatar) : autoAvatar(c.id);
}

/** Foto ou avatar do cliente, redondo. Se a foto não carregar, cai no avatar. */
export function CustomerAvatar({
  customer,
  size = 40,
  className = '',
  decorative,
  live,
}: {
  customer: { id: string; name: string; avatar?: string | null; photoUrl?: string | null };
  /** Avatar desenhado animado (foto grande do perfil). */
  live?: boolean;
  size?: number;
  className?: string;
  /** Ao lado do nome (aba, lista): o leitor de tela pula a imagem. */
  decorative?: boolean;
}) {
  const [broken, setBroken] = useState<string | null>(null);
  const photo = customer.photoUrl && broken !== customer.photoUrl ? customer.photoUrl : null;
  return (
    <span
      className={`cavatar ${className}`}
      style={{ width: size, height: size }}
      role={decorative ? undefined : 'img'}
      aria-hidden={decorative || undefined}
      aria-label={decorative ? undefined : `Foto de ${customer.name}`}
    >
      {photo ? (
        <img src={photo} alt="" onError={() => setBroken(photo)} decoding="async" />
      ) : (
        <AvatarArt id={avatarOf(customer)} live={live} />
      )}
    </span>
  );
}
