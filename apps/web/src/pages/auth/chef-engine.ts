import {
  CHEFS,
  ChefFrame,
  ChefMood,
  ChefSim,
  Pt,
  browPath,
  clamp,
  headTransform,
  lashPath,
  lidPath,
  lowLidPath,
  moodOf,
  mouthShape,
} from './chef-rig';

/**
 * Motor dos cozinheiros do login (0.356): lê a tela de entrada (foco, digitação, erro, Entrar e o
 * mouse), passa para o `ChefSim` de cada um e desenha o quadro no SVG a cada `requestAnimationFrame`.
 * Escreve só atributos que mudaram e, com tudo parado, desenha a 30 quadros por segundo. Com
 * movimento reduzido não há laço: cada evento desenha a pose nova de uma vez.
 *
 * Nada do que se digita é guardado nem sai do navegador: o motor só mede onde está o cursor do
 * campo (para onde olhar). Senha vira bolinhas antes de medir.
 */

const VIEW_W = 680;
const VIEW_H = 620;
const r1 = (n: number) => Math.round(n * 10) / 10;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Dedos: meio de cada um (lado de fora = +x) e quanto abrem para espiar. */
export const FINGERS: readonly { x: number; len: number; spread: number }[] = [
  { x: -13.5, len: 21, spread: -26 },
  { x: -4.5, len: 26, spread: -14 },
  { x: 4.5, len: 25, spread: 14 },
  { x: 13.5, len: 20, spread: 26 },
];
export const FINGER_BASE = -30;

/** Escreve o atributo só se mudou (o navegador não refaz nada à toa). */
function put(el: Element | null | undefined, name: string, v: string) {
  if (!el) return;
  const rec = el as unknown as Record<string, string | undefined>;
  const key = `__ck_${name}`;
  if (rec[key] === v) return;
  rec[key] = v;
  el.setAttribute(name, v);
}

class View {
  private q: (name: string) => Element | null;
  private p: Record<string, Element | null>;
  private eyes: {
    eye: Element | null;
    pupil: Element | null;
    lid: Element | null;
    lash: Element | null;
    low: Element | null;
    brow: Element | null;
  }[];
  private arms: {
    ink: Element | null;
    sleeve: Element | null;
    cuffInk: Element | null;
    cuff: Element | null;
    hand: Element | null;
    fingers: Element[];
  }[];

  constructor(root: Element) {
    this.q = (name) => root.querySelector(`[data-part="${name}"]`);
    const names = [
      'body',
      'head',
      'back',
      'hair',
      'hat',
      'face',
      'nose',
      'mouth',
      'mclip',
      'mline',
      'tongue',
      'teeth',
      'blush',
      'stache',
      'curls',
      'sweat',
    ];
    this.p = Object.fromEntries(names.map((n) => [n, this.q(n)]));
    this.eyes = ['l', 'r'].map((k) => ({
      eye: this.q(`eye-${k}`),
      pupil: this.q(`pupil-${k}`),
      lid: this.q(`lid-${k}`),
      lash: this.q(`lash-${k}`),
      low: this.q(`low-${k}`),
      brow: this.q(`brow-${k}`),
    }));
    this.arms = ['l', 'r'].map((k) => {
      const arm = this.q(`arm-${k}`);
      const a = (n: string) => arm?.querySelector(`[data-a="${n}"]`) ?? null;
      return {
        ink: a('ink'),
        sleeve: a('sleeve'),
        cuffInk: a('cuff-ink'),
        cuff: a('cuff'),
        hand: a('hand'),
        fingers: arm ? Array.from(arm.querySelectorAll('[data-f]')) : [],
      };
    });
  }

  render(f: ChefFrame) {
    const p = this.p;
    const { x: tx, y: ty } = f.turn;
    put(p.body, 'transform', `translate(${r1(f.body.x)} ${r1(f.body.y)})`);
    put(p.head, 'transform', headTransform(f.head));
    put(p.back, 'transform', `translate(${r1(-tx * 4)} ${r1(-ty * 2)})`);
    put(p.hair, 'transform', `translate(${r1(tx * 5)} ${r1(ty * 3)})`);
    put(
      p.hat,
      'transform',
      // A touca anda junto com o cabelo (0.374.1, David: ela deixava aparecer a cabeça quando o
      // mouse ia de um lado para o outro); só o balanço e o amasso dela são próprios.
      `translate(${r1(tx * 5)} ${r1(ty * 3)}) rotate(${r1(f.hat.r)} 0 -40) ` +
        `translate(0 -40) scale(1 ${r3(f.hat.sy)}) translate(0 40)`,
    );
    put(p.face, 'transform', `translate(${r1(tx * 9)} ${r1(ty * 6)})`);
    put(p.nose, 'transform', `translate(${r1(tx * 3)} ${r1(ty * 1.5)})`);

    this.eyes.forEach((e, i) => {
      const lid = f.lids[i]!;
      put(e.eye, 'transform', `scale(${r3(f.eye)})`);
      put(e.pupil, 'transform', `translate(${r1(f.pupils[i]!.x)} ${r1(f.pupils[i]!.y)})`);
      put(e.lid, 'd', lidPath(lid));
      put(e.lash, 'd', lashPath(lid));
      put(e.lash, 'opacity', lid > 0.04 ? '1' : '0');
      put(e.low, 'd', lowLidPath(f.low));
      put(e.brow, 'd', browPath(i ? 1 : -1, f.brow, f.sad));
    });

    const m = mouthShape(f.smile, f.open, f.wide);
    put(p.mouth, 'd', m.d);
    put(p.mclip, 'd', m.d);
    put(p.mline, 'd', m.d);
    const gap = m.bottom - m.top;
    const ry = 2 + f.open * 6;
    put(p.tongue, 'cy', String(r1(m.bottom - ry * 0.5)));
    put(p.tongue, 'rx', String(r1(m.w * 0.45)));
    put(p.tongue, 'ry', String(r1(ry)));
    put(p.tongue, 'opacity', String(r3(clamp((gap - 4) / 5, 0, 1))));
    put(p.teeth, 'x', String(r1(-m.w * 0.7)));
    put(p.teeth, 'y', String(r1(m.top - 5)));
    put(p.teeth, 'width', String(r1(m.w * 1.4)));
    put(p.teeth, 'opacity', String(f.smile > 0.3 ? r3(clamp((gap - 7) / 5, 0, 1)) : 0));

    put(p.blush, 'opacity', String(r3(0.35 + f.blush * 0.65)));
    put(
      p.stache,
      'transform',
      `translate(0 ${r1(-f.stache * 0.5)}) scale(${r3(1 + f.stache * 0.025)} ${r3(1 - f.stache * 0.012)})`,
    );
    put(p.curls, 'transform', `translate(0 ${r1(f.curls)})`);
    put(p.sweat, 'opacity', String(r3(f.sweat)));
    put(p.sweat, 'transform', `translate(0 ${r1(-8 + f.sweat * 12)})`);

    this.arms.forEach((a, i) => {
      const fr = f.arms[i]!;
      const side = i ? 1 : -1;
      const d = `M${r1(fr.s.x)} ${r1(fr.s.y)}L${r1(fr.e.x)} ${r1(fr.e.y)}L${r1(fr.h.x)} ${r1(fr.h.y)}`;
      put(a.ink, 'd', d);
      put(a.sleeve, 'd', d);
      const c = { x: fr.e.x + (fr.h.x - fr.e.x) * 0.8, y: fr.e.y + (fr.h.y - fr.e.y) * 0.8 };
      const cd = `M${r1(c.x)} ${r1(c.y)}L${r1(fr.h.x)} ${r1(fr.h.y)}`;
      put(a.cuffInk, 'd', cd);
      put(a.cuff, 'd', cd);
      put(
        a.hand,
        'transform',
        `translate(${r1(fr.h.x)} ${r1(fr.h.y)}) rotate(${r1(fr.angle)}) scale(${side} 1)`,
      );
      a.fingers.forEach((el, j) => {
        const fg = FINGERS[j];
        if (fg) put(el, 'transform', `rotate(${r1(fg.spread * fr.spread)} ${fg.x} ${FINGER_BASE})`);
      });
    });
  }
}

/** Ponto do cursor dentro do campo (onde a pessoa está digitando), na tela. */
let measure: CanvasRenderingContext2D | null | undefined;
function caretPoint(input: HTMLInputElement): Pt {
  const r = input.getBoundingClientRect();
  const cs = getComputedStyle(input);
  const padL = parseFloat(cs.paddingLeft) || 0;
  const padR = parseFloat(cs.paddingRight) || 0;
  const len = (input.value ?? '').length;
  // Só o tamanho do texto importa: a senha vira bolinhas antes de medir.
  const text = input.type === 'password' ? '•'.repeat(len) : (input.value ?? '');
  let pos = len;
  try {
    if (input.selectionStart != null) pos = input.selectionStart;
  } catch {
    // e-mail e número não têm seleção: o cursor fica no fim.
  }
  let w = pos * 8;
  try {
    if (measure === undefined) measure = document.createElement('canvas').getContext('2d');
    if (measure) {
      measure.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      w = measure.measureText(text.slice(0, pos)).width;
    }
  } catch {
    measure = null;
  }
  const x = r.left + padL + Math.max(0, Math.min(w - input.scrollLeft, r.width - padL - padR));
  return { x, y: r.top + r.height / 2 };
}

const center = (el: Element): Pt => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};

const TEXT_TYPES = new Set(['text', 'email', 'tel', 'number', 'search', 'url', 'password', '']);
const ERROR_SEL = '.cm-alert--danger, .pinpad__dots.is-wrong, .otp.is-wrong';

/** Campo de digitação com o foco dentro da tela de entrada e que tipo ele é. */
function focusedField(root: HTMLElement): {
  input: HTMLInputElement | null;
  kind: 'text' | 'password' | 'shown' | null;
} {
  const a = document.activeElement as HTMLElement | null;
  if (!a || !root.contains(a)) return { input: null, kind: null };
  // Senha: o campo ou o olho de mostrar/esconder dentro dele.
  const pw = a.closest('.login__password');
  if (pw) {
    const input = pw.querySelector('input');
    if (input) return { input, kind: input.type === 'password' ? 'password' : 'shown' };
  }
  if (a instanceof HTMLInputElement && TEXT_TYPES.has(a.type))
    return { input: a, kind: a.type === 'password' ? 'password' : 'text' };
  return { input: null, kind: null };
}

/** Liga os cozinheiros do `svg` à tela de entrada `host`. Devolve a função que desliga tudo. */
export function runChefs(svg: SVGSVGElement, host: HTMLElement): () => void {
  const reduced = !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  const sims = CHEFS.map((c) => new ChefSim(c, reduced));
  const views = sims.map((s) => {
    const el = svg.querySelector(`[data-chef="${s.spec.id}"]`);
    return el ? new View(el) : null;
  });

  const t0 = performance.now();
  const clock = () => (performance.now() - t0) / 1000;
  const schedule = (cb: () => void): number =>
    typeof window.requestAnimationFrame === 'function'
      ? window.requestAnimationFrame(cb)
      : window.setTimeout(cb, 16);
  const unschedule = (id: number) =>
    typeof window.cancelAnimationFrame === 'function'
      ? window.cancelAnimationFrame(id)
      : window.clearTimeout(id);

  let mood: ChefMood = 'idle';
  let field: HTMLInputElement | null = null;
  let oopsUntil = 0;
  let pointer: (Pt & { t: number }) | null = null;
  let lookAtButton = 0;
  let look: Pt | null = null;
  let lookFrom: 'button' | 'field' | 'pointer' | null = null;
  let frame = 0;
  let last = clock();
  let odd = false;
  const timers = new Set<number>();
  const later = (fn: () => void, ms: number) => {
    const t = window.setTimeout(() => {
      timers.delete(t);
      fn();
    }, ms);
    timers.add(t);
  };

  /** Ponto da tela nas medidas do desenho (viewBox 680×620, encostado embaixo e no meio). */
  const toSvg = (p: Pt): Pt | null => {
    const r = svg.getBoundingClientRect();
    const k = Math.min(r.width / VIEW_W, r.height / VIEW_H);
    if (!(k > 0)) return null;
    const ox = r.left + (r.width - VIEW_W * k) / 2;
    const oy = r.top + (r.height - VIEW_H * k);
    return { x: (p.x - ox) / k, y: (p.y - oy) / k };
  };

  /** Para onde todos olham agora (medido só quando algo muda, não a cada quadro). */
  const refreshLook = () => {
    const now = Date.now();
    let p: Pt | null = null;
    lookFrom = null;
    if (lookAtButton > now) {
      const b = host.querySelector('button[type="submit"]');
      if (b) [p, lookFrom] = [center(b), 'button'];
    } else if (field && mood !== 'idle' && mood !== 'oops') {
      [p, lookFrom] = [caretPoint(field), 'field'];
    } else if (pointer && now - pointer.t < 4000 && mood === 'idle') {
      [p, lookFrom] = [pointer, 'pointer'];
    }
    look = p ? toSvg(p) : null;
  };

  const tick = () => {
    frame = 0;
    const t = clock();
    const dt = clamp(t - last, 0, 0.1);
    last = t;
    if (lookFrom === 'pointer' && pointer && Date.now() - pointer.t >= 4000) refreshLook();
    if (lookFrom === 'button' && lookAtButton <= Date.now()) refreshLook();
    let busy = false;
    for (const s of sims) {
      // No erro cada um olha para baixo, na frente de si.
      s.look = mood === 'oops' ? { x: s.spec.x - 40, y: 900 } : look;
      s.step(t, dt);
      busy ||= s.busy;
    }
    // Tudo calmo (só respirando): metade dos quadros basta.
    odd = !odd;
    if (busy || !odd || reduced) sims.forEach((s, i) => views[i]?.render(s.frame));
    if (!reduced || busy) frame = schedule(tick);
  };
  const wake = () => {
    if (!frame) frame = schedule(tick);
  };

  const setMood = (m: ChefMood) => {
    if (m === mood) return;
    mood = m;
    svg.dataset.mood = m;
    const t = clock();
    for (const s of sims) s.setMood(m, t);
  };

  const evaluate = () => {
    const f = focusedField(host);
    field = f.input;
    setMood(
      moodOf({
        field: f.kind,
        pin: !!host.querySelector('.pinpad__dot.is-on'),
        oops: oopsUntil > Date.now(),
      }),
    );
    refreshLook();
    wake();
  };

  // Erro novo (quadro vermelho, PIN ou código que balança): ficam tristes um pouco.
  let errors = new Set(host.querySelectorAll(ERROR_SEL));
  const watchErrors = () => {
    const now = new Set(host.querySelectorAll(ERROR_SEL));
    for (const e of now)
      if (!errors.has(e)) {
        oopsUntil = Date.now() + 1800;
        later(evaluate, 1850);
        break;
      }
    errors = now;
  };
  const observer = new MutationObserver(() => {
    watchErrors();
    evaluate();
  });
  observer.observe(host, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['class', 'type'],
  });

  const onFocus = () => later(evaluate, 0);
  const onInput = (e: Event) => {
    const del = String((e as InputEvent).inputType ?? '').startsWith('delete');
    const t = clock();
    for (const s of sims) s.key(t, del);
    refreshLook();
    wake();
  };
  const onCaret = () => {
    refreshLook();
    wake();
  };
  const onSubmit = () => {
    lookAtButton = Date.now() + 1200;
    svg.removeAttribute('data-ring');
    void svg.getBoundingClientRect(); // reinicia a animação do sino
    svg.setAttribute('data-ring', '');
    later(() => svg.removeAttribute('data-ring'), 900);
    const t = clock();
    for (const s of sims) s.cheer(t);
    refreshLook();
    wake();
  };
  const onPointer = (e: PointerEvent) => {
    pointer = { x: e.clientX, y: e.clientY, t: Date.now() };
    if (mood === 'idle') {
      refreshLook();
      wake();
    }
  };
  host.addEventListener('focusin', onFocus);
  host.addEventListener('focusout', onFocus);
  host.addEventListener('input', onInput);
  host.addEventListener('keyup', onCaret);
  host.addEventListener('click', onFocus);
  host.addEventListener('submit', onSubmit, true);
  window.addEventListener('pointermove', onPointer, { passive: true });
  window.addEventListener('resize', onCaret);

  // Primeiro quadro na hora (sem esperar o navegador), depois o laço.
  sims.forEach((s, i) => views[i]?.render(s.frame));
  evaluate();

  return () => {
    observer.disconnect();
    host.removeEventListener('focusin', onFocus);
    host.removeEventListener('focusout', onFocus);
    host.removeEventListener('input', onInput);
    host.removeEventListener('keyup', onCaret);
    host.removeEventListener('click', onFocus);
    host.removeEventListener('submit', onSubmit, true);
    window.removeEventListener('pointermove', onPointer);
    window.removeEventListener('resize', onCaret);
    for (const t of timers) window.clearTimeout(t);
    if (frame) unschedule(frame);
    frame = -1;
  };
}
