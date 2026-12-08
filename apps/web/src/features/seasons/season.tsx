import {
  isSeasonKey,
  localDay,
  pickSeason,
  SEASONS,
  seasonHeadline,
  upcomingSeasons,
  type SeasonKey,
  type SeasonNow,
  type SeasonPick,
} from '@comandou/shared';
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { SEASON_ART } from './season-art';
import './seasons.css';

/**
 * Épocas do ano (0.367, pedido do David). Peças que enfeitam o sistema sozinhas, 30 dias antes de
 * cada data e até o dia dela (regra e encavaladas em `packages/shared/src/seasons.ts`):
 *
 * | Peça              | Onde mora                                                   |
 * | ----------------- | ----------------------------------------------------------- |
 * | `SeasonBadge`     | canto da logo do restaurante (menu lateral, trilho do tablet, topo do cardápio) |
 * | `SeasonGreeting`  | tela Hoje do celular e do tablet ("Faltam 16 dias para o Natal") |
 * | `SeasonChip`      | barra do PDV no notebook (a mesma frase, curta)             |
 * | `SeasonGarland`   | varal fino no alto da tela Hoje / PDV e do cardápio         |
 * | `SeasonSky`       | chuva de 5 s ao abrir o app (uma vez por dia neste aparelho) |
 *
 * Tudo desliga com "reduzir movimento" (fica parado; a chuva não aparece) e nada se toca:
 * `pointer-events: none` e `aria-hidden` nos enfeites; só a frase da saudação é lida.
 */

interface SeasonState extends SeasonPick {
  /** Prévia (Super Admin ou `?epoca=`): a chuva toca sempre, sem lembrar do dia. */
  preview: boolean;
}

const NONE: SeasonState = { season: null, next: null, preview: false };
const Ctx = createContext<SeasonState>(NONE);

/** Prévia pelo endereço: `?epoca=natal` mostra o Natal hoje; `?epoca=nenhuma` volta ao normal. */
const PREVIEW_KEY = 'cm-season-preview';

function previewFromUrl(): SeasonKey | null {
  if (typeof window === 'undefined') return null;
  try {
    const q = new URLSearchParams(window.location.search).get('epoca');
    if (q === 'nenhuma') sessionStorage.removeItem(PREVIEW_KEY);
    else if (isSeasonKey(q)) sessionStorage.setItem(PREVIEW_KEY, q);
    const saved = sessionStorage.getItem(PREVIEW_KEY);
    return isSeasonKey(saved) ? saved : null;
  } catch {
    return null;
  }
}

function deviceDay(): string {
  try {
    return localDay(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone);
  } catch {
    return localDay(new Date());
  }
}

/** A época escolhida como se fosse a de agora (prévias): a próxima vez dela a partir de hoje. */
export function forcedSeason(key: SeasonKey, day = deviceDay()): SeasonNow {
  return upcomingSeasons(day).find((s) => s.key === key)!;
}

/**
 * Dá a época de hoje para as peças de dentro. `allowed` = épocas liberadas no Super Admin
 * (`me.seasons` no app da equipe, `menu.seasons` no cardápio); `forced` = prévia fixa.
 */
export function SeasonProvider({
  allowed,
  forced,
  children,
}: {
  allowed?: readonly SeasonKey[] | null;
  forced?: SeasonKey | null;
  children: ReactNode;
}) {
  const [day, setDay] = useState(deviceDay);
  const [urlPreview] = useState(previewFromUrl);
  // Passou da meia-noite com o app aberto: a época troca sozinha (confere a cada 10 min).
  useEffect(() => {
    if (forced) return;
    const t = setInterval(() => setDay(deviceDay()), 10 * 60_000);
    return () => clearInterval(t);
  }, [forced]);
  const key = forced ?? urlPreview;
  const value = useMemo<SeasonState>(() => {
    if (key) return { season: forcedSeason(key, day), next: null, preview: true };
    if (!allowed?.length) return NONE;
    return { ...pickSeason(day, allowed), preview: false };
  }, [key, day, allowed?.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSeason(): SeasonState {
  return useContext(Ctx);
}

function reducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// ---------- desenho grande ----------

/** O desenho da época (48 × 48), com a parte que mexe. */
export function SeasonIcon({ season, size = 40 }: { season: SeasonKey; size?: number }) {
  const { Icon } = SEASON_ART[season];
  return (
    <svg
      className="ssn-icon"
      data-season={season}
      viewBox="0 0 48 48"
      width={size}
      height={size}
      aria-hidden
      focusable="false"
    >
      <Icon />
    </svg>
  );
}

// ---------- enfeite da logo ----------

/**
 * Enfeite pequeno que pousa no canto da logo (gorro, chapéu de palha, orelhas, coração…). Mora
 * dentro de um pai com `position: relative` (o `.ssn-mark` de `SeasonMark`).
 */
export function SeasonBadge({ season }: { season?: SeasonKey | null }) {
  const ctx = useSeason();
  const key = season ?? ctx.season?.key;
  if (!key) return null;
  const { Badge } = SEASON_ART[key];
  return (
    <span className="ssn-badge" data-season={key} aria-hidden>
      <svg viewBox="0 0 24 24" focusable="false">
        <Badge />
      </svg>
    </span>
  );
}

/** Envolve a logo para o enfeite pousar no canto dela. */
export function SeasonMark({
  children,
  season,
}: {
  children: ReactNode;
  season?: SeasonKey | null;
}) {
  return (
    <span className="ssn-mark">
      {children}
      <SeasonBadge season={season} />
    </span>
  );
}

// ---------- saudação ----------

function nextText(next: SeasonNow | null): string | null {
  if (!next) return null;
  const d = next.start;
  return `Depois: ${SEASONS[next.key].name} em ${d.slice(8, 10)}/${d.slice(5, 7)}`;
}

/**
 * Linha da saudação da tela Hoje: o desenho, "Faltam 16 dias para o Natal" e a dica da época
 * (no dia: "Feliz Natal!"). A seguinte, se já está nos 30 dias dela, entra como "Depois: …".
 */
export function SeasonGreeting({
  compact,
  garland,
  season: own,
  next: ownNext,
}: {
  compact?: boolean;
  /** Varal pendurado no alto do cartão (tela Hoje). */
  garland?: boolean;
  season?: SeasonNow | null;
  next?: SeasonNow | null;
}) {
  const ctx = useSeason();
  const season = own ?? ctx.season;
  const next = own ? (ownNext ?? null) : ctx.next;
  if (!season) return null;
  const info = SEASONS[season.key];
  const after = nextText(next);
  return (
    <section
      className="ssn-greet"
      aria-label={info.name}
      data-season={season.key}
      data-today={season.today || undefined}
      data-compact={compact || undefined}
      data-garland={garland || undefined}
    >
      {garland && (
        <div className="ssn-greet__garland">
          <SeasonGarland season={season.key} />
        </div>
      )}
      <div className="ssn-greet__row">
        <SeasonIcon season={season.key} size={compact ? 34 : 44} />
        <div className="ssn-greet__text">
          <strong className="ssn-greet__title">{seasonHeadline(season)}</strong>
          <span className="ssn-greet__sub">
            {info.tip}
            {after && !compact && <span className="ssn-greet__next"> · {after}</span>}
          </span>
        </div>
      </div>
    </section>
  );
}

/** A mesma frase numa pílula, para a barra do PDV no notebook (a dica fica no `title`). */
export function SeasonChip({ season: own }: { season?: SeasonNow | null }) {
  const ctx = useSeason();
  const season = own ?? ctx.season;
  if (!season) return null;
  const info = SEASONS[season.key];
  const short = season.today
    ? info.greeting
    : season.daysLeft === 1
      ? `${info.name} amanhã`
      : `${season.daysLeft} dias para ${info.article} ${info.name}`;
  const after = own ? null : nextText(ctx.next);
  return (
    <span
      className="ssn-chip"
      data-season={season.key}
      title={[info.tip, after].filter(Boolean).join(' · ')}
    >
      <SeasonIcon season={season.key} size={24} />
      <span className="ssn-chip__text">{short}</span>
    </span>
  );
}

// ---------- varal ----------

interface Hung {
  x: number;
  y: number;
  angle: number;
  i: number;
}

/** Pontos do varal: fios em curva entre ganchos e as peças espalhadas ao longo deles. */
export function garlandLayout(
  width: number,
  season: SeasonKey,
  sag = 9,
): { rope: string; items: Hung[] } {
  const art = SEASON_ART[season];
  const top = 3;
  const segments = Math.max(1, Math.round(width / 190));
  const span = width / segments;
  const avg = art.ornaments.reduce((s, o) => s + o.w, 0) / art.ornaments.length;
  const perSeg = Math.max(1, Math.floor(span / (avg + art.gap)));
  let rope = `M0 ${top}`;
  const items: Hung[] = [];
  let i = 0;
  for (let s = 0; s < segments; s++) {
    const x0 = s * span;
    const cx = x0 + span / 2;
    const x1 = x0 + span;
    const cy = top + sag * 2;
    rope += ` Q${cx.toFixed(1)} ${cy} ${x1.toFixed(1)} ${top}`;
    for (let k = 0; k < perSeg; k++) {
      const t = (k + 0.5) / perSeg;
      const u = 1 - t;
      const x = u * u * x0 + 2 * u * t * cx + t * t * x1;
      const y = u * u * top + 2 * u * t * cy + t * t * top;
      const dx = 2 * u * (cx - x0) + 2 * t * (x1 - cx);
      const dy = 2 * u * (cy - top) + 2 * t * (top - cy);
      items.push({ x, y, angle: (Math.atan2(dy, dx) * 180) / Math.PI, i: i++ });
    }
  }
  return { rope, items };
}

/**
 * Varal fino que corre de ponta a ponta no alto da tela (luzinhas no Natal, bandeirinhas na
 * Festa Junina…). Mede a própria largura e espalha as peças; cada uma balança devagar.
 */
export function SeasonGarland({ season: own }: { season?: SeasonKey | null }) {
  const ctx = useSeason();
  const key = own ?? ctx.season?.key ?? null;
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(Math.round(el.getBoundingClientRect().width));
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [key]);
  if (!key) return null;
  const art = SEASON_ART[key];
  const { rope, items } = width > 0 ? garlandLayout(width, key) : { rope: '', items: [] };
  const height = Math.max(...art.ornaments.map((o) => o.h)) + (art.flags ? 14 : 20);
  return (
    <div className="ssn-garland" data-season={key} ref={ref} aria-hidden style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} focusable="false">
          <path className="ssn-garland__rope" d={rope} />
          {items.map((it) => {
            const o = art.ornaments[it.i % art.ornaments.length];
            const delay = `${((it.i * 0.37) % 2.2).toFixed(2)}s`;
            return (
              <g
                key={it.i}
                transform={
                  art.flags
                    ? `translate(${it.x.toFixed(1)} ${it.y.toFixed(1)}) rotate(${it.angle.toFixed(1)})`
                    : `translate(${it.x.toFixed(1)} ${it.y.toFixed(1)})`
                }
              >
                {!art.flags && <path className="ssn-garland__thread" d="M0 0v5" />}
                <g className="ssn-garland__item" style={{ ['--d' as string]: delay }}>
                  <g transform={`translate(${-o.w / 2} ${art.flags ? 0 : 4})`}>{o.node}</g>
                </g>
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

// ---------- chuva ----------

const SKY_KEY = 'cm-season-sky';
const SKY_MS = 7_000;

/** Partículas espalhadas sem sorteio (mesmo desenho em toda abertura e nos testes). */
export function skyParticles(count: number, rise = false) {
  return Array.from({ length: count }, (_, i) => {
    const f = (i * 0.618034) % 1;
    const g = (i * 0.414214 + 0.27) % 1;
    return {
      i,
      left: 2 + f * 96,
      size: 10 + Math.round(g * 7),
      dur: 3.4 + g * 2.2,
      delay: ((i * 0.29) % 1.7) + (rise ? 0.2 : 0),
      dx: Math.round((f - 0.5) * 80),
      rot: Math.round((g - 0.5) * 540),
    };
  });
}

/**
 * Chuva da época por 5 s (neve, confete, pétalas, corações, balões que sobem). No app e no
 * cardápio toca uma vez por dia neste aparelho; `contained` = dentro do pai (prévia do Super
 * Admin), que toca de novo a cada `replay`.
 */
export function SeasonSky({
  season: own,
  contained,
  replay = 0,
}: {
  season?: SeasonKey | null;
  contained?: boolean;
  replay?: number;
}) {
  const ctx = useSeason();
  const key = own ?? ctx.season?.key ?? null;
  const [run, setRun] = useState(0);
  useEffect(() => {
    if (!key || reducedMotion()) return;
    if (!contained && !ctx.preview) {
      const mark = `${key}:${deviceDay()}`;
      try {
        if (localStorage.getItem(SKY_KEY) === mark) return;
        localStorage.setItem(SKY_KEY, mark);
      } catch {
        return;
      }
    }
    setRun((n) => n + 1);
    const t = setTimeout(() => setRun(0), SKY_MS);
    return () => clearTimeout(t);
  }, [key, contained, replay, ctx.preview]);
  if (!key || run === 0) return null;
  const art = SEASON_ART[key];
  const narrow = typeof innerWidth === 'number' && innerWidth < 640;
  const layer = (
    <div
      key={run}
      className="ssn-sky"
      data-season={key}
      data-contained={contained || undefined}
      data-rise={art.rise || undefined}
      aria-hidden
    >
      {skyParticles(contained || narrow ? 12 : 18, art.rise).map((p) => (
        <span
          key={p.i}
          className="ssn-sky__p"
          style={
            {
              left: `${p.left}%`,
              width: p.size,
              height: p.size,
              '--dur': `${p.dur.toFixed(2)}s`,
              '--delay': `${p.delay.toFixed(2)}s`,
              '--dx': `${p.dx}px`,
              '--rot': `${p.rot}deg`,
            } as CSSProperties
          }
        >
          <svg viewBox="0 0 12 12" focusable="false">
            {art.particle(art.colors[p.i % art.colors.length], p.i)}
          </svg>
        </span>
      ))}
    </div>
  );
  return contained ? layer : createPortal(layer, document.body);
}
