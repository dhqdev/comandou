/**
 * JellyRadio — React Bits (https://reactbits.dev/components/jelly-radio), de David Haz.
 * Licença MIT + Commons Clause: pode ser usado dentro do Comandou; não pode ser revendido como
 * componente. O movimento é o original (o escolhido incha primeiro na largura e depois na altura,
 * os vizinhos abrem espaço com um atraso por distância e todos encolhem um pouco), com as mesmas
 * molas (`stiffness`, `damping = 2√(k·m)·(1 − bounce)`); passado do `motion` para um laço de
 * quadros próprio, sem dependência nova, e só com transform. Com "reduzir movimento", pula direto
 * para o fim.
 *
 * Diferença do original: com `animateOutside`, o valor controlado que muda de fora (o menu do site
 * acompanhando a rolagem) também anima, em vez de pular.
 */
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { calmMotion } from './motion';
import './JellyRadio.css';

export type JellyItem =
  string | { value: string; label: ReactNode; icon?: ReactNode; disabled?: boolean };

const DEFAULT_ITEMS: JellyItem[] = ['Off', 'Low', 'Medium', 'High', 'Max'];
const SIZES = { sm: [28, 12, 12], md: [36, 13, 16], lg: [44, 14, 20] } as const;

/* ---------------------------------------------------------------- molas */

interface Spring {
  value: number;
  vel: number;
  target: number;
  k: number;
  c: number;
  m: number;
  start: number;
  rest: number;
  owner: () => void;
}

const running = new Set<Spring>();
let raf = 0;
let last = 0;

function frame(now: number) {
  const dt = Math.min(1 / 30, Math.max(0, (now - last) / 1000));
  last = now;
  const dirty = new Set<() => void>();
  for (const s of running) {
    if (now < s.start) continue;
    // Passos curtos: a mola dura (580) não explode com um quadro lento.
    const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      const a = (-s.k * (s.value - s.target) - s.c * s.vel) / s.m;
      s.vel += a * h;
      s.value += s.vel * h;
    }
    if (Math.abs(s.vel) < s.rest * 10 && Math.abs(s.value - s.target) < s.rest) {
      s.value = s.target;
      s.vel = 0;
      running.delete(s);
    }
    dirty.add(s.owner);
  }
  dirty.forEach((paint) => paint());
  raf = running.size ? requestAnimationFrame(frame) : 0;
}

function spring(value: number, rest: number, owner: () => void): Spring {
  return { value, vel: 0, target: value, k: 1, c: 1, m: 1, start: 0, rest, owner };
}

function jump(s: Spring, to: number) {
  running.delete(s);
  s.value = to;
  s.target = to;
  s.vel = 0;
}

function animateTo(s: Spring, to: number, k: number, m: number, bounce: number, delay: number) {
  s.target = to;
  s.k = k;
  s.m = m;
  s.c = 2 * Math.sqrt(k * m) * (1 - bounce);
  s.start = performance.now() + delay * 1000;
  running.add(s);
  if (!raf) {
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
}

interface ChipMotion {
  x: Spring;
  sx: Spring;
  sy: Spring;
  el: HTMLButtonElement | null;
}

/* ---------------------------------------------------------------- componente */

export interface JellyRadioProps {
  items?: JellyItem[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string, index: number) => void;
  chipColor?: string;
  activeColor?: string;
  textColor?: string;
  activeTextColor?: string;
  size?: keyof typeof SIZES;
  gap?: number;
  radius?: number;
  swell?: number;
  barge?: number;
  shrink?: number;
  jelly?: number;
  bounce?: number;
  stagger?: number;
  stiffness?: number;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  /** O valor controlado que muda de fora também anima (no original, pula). */
  animateOutside?: boolean;
}

export default function JellyRadio({
  items = DEFAULT_ITEMS,
  value,
  defaultValue,
  onChange,
  chipColor = '#27272a',
  activeColor = '#f5f5f5',
  textColor = '#f5f5f5',
  activeTextColor = '#18181b',
  size = 'md',
  gap = 8,
  radius = 18,
  swell = 0.2,
  barge = 6,
  shrink = 0.05,
  jelly = 1,
  bounce = 0.25,
  stagger = 22,
  stiffness = 580,
  disabled = false,
  ariaLabel = 'Options',
  className = '',
  animateOutside = false,
}: JellyRadioProps) {
  const list = items.map((it) => (typeof it === 'string' ? { value: it, label: it } : it));
  const [inner, setInner] = useState(() => defaultValue ?? list[0]?.value);
  const current = value ?? inner;
  const at = Math.max(
    0,
    list.findIndex((it) => it.value === current),
  );
  const groupRef = useRef<HTMLDivElement>(null);
  const widths = useRef<number[]>([]);
  const chips = useRef<ChipMotion[]>([]);
  const applied = useRef(at);
  const cfg = useRef({
    swell,
    barge,
    shrink,
    jelly,
    bounce,
    stagger,
    stiffness,
    count: list.length,
  });
  cfg.current = { swell, barge, shrink, jelly, bounce, stagger, stiffness, count: list.length };
  const [h, font, px] = SIZES[size] ?? SIZES.md;
  const itemsKey = list.map((it) => it.value).join('|');

  const chipFor = (i: number): ChipMotion => {
    let c = chips.current[i];
    if (!c) {
      const paint = () => {
        const me = chips.current[i];
        if (me?.el)
          me.el.style.transform = `translateX(${me.x.value}px) scale(${me.sx.value}, ${me.sy.value})`;
      };
      c = {
        x: spring(0, 0.05, paint),
        sx: spring(1, 0.0005, paint),
        sy: spring(1, 0.0005, paint),
        el: null,
      };
      chips.current[i] = c;
    }
    return c;
  };

  const apply = (sel: number, instant: boolean) => {
    const C = cfg.current;
    const group = groupRef.current;
    const rtl = group ? getComputedStyle(group).direction === 'rtl' : false;
    const push = ((widths.current[sel] ?? 0) * C.swell) / 2 + C.barge;
    const reduce = calmMotion();
    for (let i = 0; i < C.count; i++) {
      const mv = chipFor(i);
      const on = i === sel;
      const far = Math.abs(i - sel);
      const dir = Math.sign(i - sel) * (rtl ? -1 : 1);
      const x = dir * push;
      const s = on ? 1 + C.swell : 1 - C.shrink;
      if (instant || reduce) {
        jump(mv.x, x);
        jump(mv.sx, s);
        jump(mv.sy, s);
        mv.x.owner();
        continue;
      }
      const k = C.stiffness * (1 - 0.12 * Math.min(far, 3));
      const inFlight = running.has(mv.x) || running.has(mv.sx) || running.has(mv.sy);
      const delay = inFlight ? 0 : (far * C.stagger) / 1000;
      const j = C.jelly;
      animateTo(mv.x, x, k, 0.9, C.bounce, delay);
      animateTo(
        mv.sx,
        s,
        k * (1 + 0.24 * j),
        0.9 - 0.1 * j,
        Math.min(0.85, C.bounce + 0.3 * j),
        delay,
      );
      animateTo(mv.sy, s, k * (1 - 0.14 * j), 0.9 + 0.05 * j, C.bounce, delay + 0.05 * j);
    }
  };

  const measure = () => {
    const group = groupRef.current;
    if (!group) return;
    widths.current = chips.current.map((c) => c?.el?.offsetWidth ?? 0);
    const chipH = chips.current[0]?.el?.offsetHeight ?? 0;
    const maxW = Math.max(0, ...widths.current);
    group.style.setProperty('--jr-pad-x', `${Math.ceil((maxW * swell * 1.3) / 2 + barge) + 2}px`);
    group.style.setProperty('--jr-pad-y', `${Math.ceil((chipH * swell) / 2) + 2}px`);
  };
  useLayoutEffect(() => {
    const settle = () => {
      measure();
      apply(applied.current, true);
    };
    settle();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(settle);
    if (groupRef.current) observer?.observe(groupRef.current);
    void document.fonts?.ready.then(settle);
    return () => observer?.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemsKey, size, gap, swell, barge, shrink]);
  useEffect(() => {
    if (applied.current === at) return;
    applied.current = at;
    apply(at, !animateOutside);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at]);
  useEffect(
    () => () =>
      chips.current.forEach((c) => {
        running.delete(c.x);
        running.delete(c.sx);
        running.delete(c.sy);
      }),
    [],
  );

  const commit = (i: number, instant: boolean) => {
    if (disabled || i === at || !list[i] || list[i].disabled) return;
    applied.current = i;
    apply(i, instant);
    if (value === undefined) setInner(list[i].value);
    onChange?.(list[i].value, i);
  };
  const stepFrom = (i: number, dir: number) => {
    const n = list.length;
    let j = i;
    for (let tries = 0; tries < n; tries++) {
      j = (j + dir + n) % n;
      if (!list[j].disabled) return j;
    }
    return i;
  };
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    let next: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = stepFrom(i, 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = stepFrom(i, -1);
    else if (e.key === 'Home') next = stepFrom(-1, 1);
    else if (e.key === 'End') next = stepFrom(list.length, -1);
    else if (e.key === ' ' || e.key === 'Enter') next = i;
    if (next === null) return;
    e.preventDefault();
    commit(next, true);
    chips.current[next]?.el?.focus();
  };

  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label={ariaLabel}
      data-disabled={disabled ? '' : undefined}
      className={`jelly-radio${className ? ` ${className}` : ''}`}
      style={
        {
          '--jr-chip': chipColor,
          '--jr-active': activeColor,
          '--jr-text': textColor,
          '--jr-active-text': activeTextColor,
          '--jr-gap': `${gap}px`,
          '--jr-radius': `${radius}px`,
          '--jr-h': `${h}px`,
          '--jr-font': `${font}px`,
          '--jr-px': `${px}px`,
        } as CSSProperties
      }
    >
      {list.map((it, i) => (
        <button
          key={it.value}
          ref={(el) => {
            chipFor(i).el = el;
          }}
          type="button"
          role="radio"
          aria-checked={i === at}
          tabIndex={i === at ? 0 : -1}
          disabled={disabled || !!it.disabled}
          className="jelly-radio__chip"
          data-on={i === at ? 'true' : 'false'}
          onClick={(e) => commit(i, e.detail === 0)}
          onKeyDown={(e) => onKeyDown(e, i)}
        >
          <span className="jelly-radio__skin">
            {'icon' in it && it.icon ? <span className="jelly-radio__icon">{it.icon}</span> : null}
            <span className="jelly-radio__label">{it.label}</span>
          </span>
        </button>
      ))}
    </div>
  );
}
