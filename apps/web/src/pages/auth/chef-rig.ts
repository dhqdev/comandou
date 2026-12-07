/**
 * Esqueleto e física dos cozinheiros do login (0.356, pedido do David: "realmente uma animação,
 * como se fossem personagens de desenho"). Tudo aqui é puro (sem DOM): molas, o braço de dois
 * ossos, as formas que mudam (boca, pálpebras, sobrancelhas), as poses e o `ChefSim`, que anda o
 * tempo de cada cozinheiro. O `chef-engine.ts` liga isso aos eventos da tela e ao SVG.
 *
 * Princípios de desenho animado usados:
 * - preparo antes do gesto (antecipação): as mãos descem um pouco antes de subir para os olhos;
 * - sobra de movimento (follow-through): molas com pouco amortecimento passam do ponto e voltam;
 * - estica e amassa: a cabeça amassa no preparo e estica no gesto, mantendo o volume;
 * - movimento secundário: chapéu, cachos e bigode atrasam e balançam atrás da cabeça;
 * - ação sobreposta: cada cozinheiro começa um pouco depois do outro e cada peça tem o seu tempo;
 * - virada de cabeça desenhada: olhos, nariz e boca deslizam mais que o rosto (efeito de 3D).
 */

export type ChefId = 'bia' | 'leo' | 'ze';
export type ChefMood = 'idle' | 'watch' | 'hide' | 'peek' | 'oops';

/** Pose dos cozinheiros pelo que está acontecendo na tela. */
export function moodOf(s: {
  /** Campo com o foco: texto comum, senha escondida ou senha à mostra. */
  field: 'text' | 'password' | 'shown' | null;
  /** PIN sendo digitado (bolinhas acesas). */
  pin: boolean;
  /** Erro acabou de aparecer. */
  oops: boolean;
}): ChefMood {
  if (s.oops) return 'oops';
  if (s.pin || s.field === 'password') return 'hide';
  if (s.field === 'shown') return 'peek';
  if (s.field === 'text') return 'watch';
  return 'idle';
}

export interface Pt {
  x: number;
  y: number;
}

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const f1 = (n: number) => Math.round(n * 10) / 10;
const f3 = (n: number) => Math.round(n * 1000) / 1000;
/** Diferença entre dois ângulos (graus), sempre entre −180 e 180. */
export const wrapDeg = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
const deg = (rad: number) => (rad * 180) / Math.PI;

/* ------------------------------------------------------------------ mola */

/**
 * Mola amortecida (integração semi-implícita, em passos de até 1/120 s). Com amortecimento abaixo
 * do crítico ela passa do ponto e volta: é a sobra de movimento do desenho animado.
 */
export class Spring {
  v = 0;
  target: number;
  constructor(
    public x: number,
    public k = 170,
    public d = 16,
  ) {
    this.target = x;
  }
  step(dt: number) {
    let left = Math.min(dt, 0.1);
    while (left > 1e-6) {
      const h = Math.min(left, 1 / 120);
      const a = -this.k * (this.x - this.target) - this.d * this.v;
      this.v += a * h;
      this.x += this.v * h;
      left -= h;
    }
  }
  /** Impulso: empurra a mola sem mudar para onde ela vai. */
  kick(v: number) {
    this.v += v;
  }
  /** Vai direto para o alvo (movimento reduzido). */
  snap() {
    this.x = this.target;
    this.v = 0;
  }
  get moving() {
    return Math.abs(this.v) > 0.05 || Math.abs(this.x - this.target) > 0.02;
  }
}

/* ------------------------------------------------------------------ formas que mudam */

/**
 * Boca pelo sorriso (−1 triste … 1 rindo), abertura (0 … 1) e largura (−1 … 1): duas curvas entre
 * os cantos, o lábio de cima e o de baixo. Fechada vira um risco; triste vira um arco para baixo.
 * `top` e `bottom` são os lábios no meio (para a língua e os dentes).
 */
export function mouthShape(smile: number, open: number, wide: number) {
  const w = 14 + wide * 8;
  const cy = -smile * 5;
  const uy = cy + smile * 6 - open * 4;
  const ly = uy + 3 + open * 26 + Math.max(0, smile) * 4;
  return {
    d: `M${f1(-w)} ${f1(cy)}Q0 ${f1(uy)} ${f1(w)} ${f1(cy)}Q0 ${f1(ly)} ${f1(-w)} ${f1(cy)}Z`,
    w,
    top: (cy + uy) / 2,
    bottom: (cy + ly) / 2,
  };
}

/** Pálpebra de cima, recortada pelo olho: 0 aberta (some acima do olho), 1 fechada. */
export function lidPath(v: number) {
  const y = -26 + 44 * clamp(v, 0, 1);
  return `M-20 -24H20V${f1(y)}Q0 ${f1(y + 7)} -20 ${f1(y)}Z`;
}
/** Traço da borda da pálpebra (some com o olho aberto). */
export function lashPath(v: number) {
  const y = -26 + 44 * clamp(v, 0, 1);
  return `M-20 ${f1(y)}Q0 ${f1(y + 7)} 20 ${f1(y)}`;
}
/** Pálpebra de baixo (olho sorrindo): 0 nada, 1 sobe até o meio do olho. */
export function lowLidPath(v: number) {
  const y = 24 - 20 * clamp(v, 0, 1);
  return `M-20 24H20V${f1(y)}Q0 ${f1(y - 7)} -20 ${f1(y)}Z`;
}

/**
 * Sobrancelha: `raise` sobe (0 … 1), `sad` levanta a ponta de dentro (−1 brava … 1 preocupada).
 * `side` −1 é a da esquerda de quem olha.
 */
export function browPath(side: number, raise: number, sad: number) {
  const base = -31 - raise * 7;
  const outer = { x: side * 40, y: base + 2 + sad * 3 };
  const inner = { x: side * 12, y: base - sad * 8 };
  const mx = (outer.x + inner.x) / 2;
  const my = Math.min(outer.y, inner.y) - 7 + sad * 4;
  return `M${f1(outer.x)} ${f1(outer.y)}Q${f1(mx)} ${f1(my)} ${f1(inner.x)} ${f1(inner.y)}`;
}

/* ------------------------------------------------------------------ esqueleto */

/** Ombro direito (o esquerdo é o espelho), braço e antebraço, nas medidas do cozinheiro. */
export const SHOULDER: Pt = { x: 86, y: 116 };
export const UPPER = 58;
export const FORE = 96;

/**
 * Braço de dois ossos: com o ombro `s` e o punho `h`, onde fica o cotovelo. Das duas dobras
 * possíveis fica a que aponta para `hint` (para fora e para baixo, por exemplo). Longe demais, o
 * braço estica em linha reta (o desenho deixa).
 */
export function reach(s: Pt, h: Pt, l1: number, l2: number, hint: Pt): Pt {
  const dx = h.x - s.x;
  const dy = h.y - s.y;
  const d0 = Math.hypot(dx, dy) || 0.001;
  const d = clamp(d0, Math.abs(l1 - l2) + 0.5, l1 + l2 - 0.01);
  const ux = dx / d0;
  const uy = dy / d0;
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const hh = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const px = -uy;
  const py = ux;
  const side = px * hint.x + py * hint.y >= 0 ? 1 : -1;
  return { x: s.x + ux * a + px * hh * side, y: s.y + uy * a + py * hh * side };
}

export interface HeadPose {
  x: number;
  y: number;
  /** graus, em volta do pescoço */
  tilt: number;
  /** largura e altura (estica e amassa) */
  sx: number;
  sy: number;
}

/** Pescoço: a cabeça gira, estica e amassa em volta dele. */
export const NECK: Pt = { x: 0, y: 60 };

/** Leva um ponto do rosto para o corpo do cozinheiro (a mão acha o olho onde ele estiver). */
export function headPoint(p: Pt, hp: HeadPose): Pt {
  const qx = (p.x - NECK.x) * hp.sx;
  const qy = (p.y - NECK.y) * hp.sy;
  const r = (hp.tilt * Math.PI) / 180;
  return {
    x: NECK.x + qx * Math.cos(r) - qy * Math.sin(r) + hp.x,
    y: NECK.y + qx * Math.sin(r) + qy * Math.cos(r) + hp.y,
  };
}

/** O mesmo como `transform` do SVG. */
export function headTransform(hp: HeadPose) {
  return (
    `translate(${f1(hp.x)} ${f1(hp.y)}) rotate(${f1(hp.tilt)} 0 60) ` +
    `translate(0 60) scale(${f3(hp.sx)} ${f3(hp.sy)}) translate(0 -60)`
  );
}

/**
 * Quanto a pupila anda para olhar um ponto a (dx, dy) do olho (unidades do desenho): na direção
 * do ponto, até `max`, e menos quando o ponto está perto.
 */
export function gaze(dx: number, dy: number, max = 6): [number, number] {
  const d = Math.hypot(dx, dy);
  if (d < 1) return [0, 0];
  const k = Math.min(1, d / 120) * max;
  return [f1((dx / d) * k), f1((dy / d) * k * 0.8)];
}

/* ------------------------------------------------------------------ poses */

/**
 * Onde a mão quer ficar: em cima do balcão, ou num ponto do rosto (segue a cabeça), com o ângulo
 * da mão e o lado para onde o cotovelo dobra. `x` do rosto já tem o lado; `angle` e `hint.x` são
 * do lado direito e espelham sozinhos no esquerdo.
 */
export type HandAim =
  { at: 'rest' } | { at: 'face'; x: number; y: number; angle: number; hint: Pt };

export interface Pose {
  hands: [HandAim, HandAim];
  /** dedos abertos (0 … 1), para espiar entre eles */
  spread: [number, number];
  brow: number;
  sad: number;
  smile: number;
  open: number;
  wide: number;
  /** pálpebras de cada olho */
  lids: [number, number];
  low: number;
  eye: number;
  headY: number;
  tilt: number;
  blush: number;
}

const REST: HandAim = { at: 'rest' };
/** Mão em cima do olho: dedos tampando o olho e a palma na bochecha. */
const cover = (side: number, out = 0): HandAim => ({
  at: 'face',
  x: side * (40 + out),
  y: 40,
  angle: -24,
  hint: { x: 1, y: -0.35 },
});
/** Mão no queixo, cotovelo no balcão. */
const chin = (x: number, y: number, angle: number): HandAim => ({
  at: 'face',
  x,
  y,
  angle,
  hint: { x: 0.25, y: 1 },
});

const BASE: Pose = {
  hands: [REST, REST],
  spread: [0, 0],
  brow: 0,
  sad: 0,
  smile: 0.6,
  open: 0.12,
  wide: 0,
  lids: [0, 0],
  low: 0.25,
  eye: 1,
  headY: 0,
  tilt: 0,
  blush: 0.3,
};

/** Pose de cada cozinheiro em cada momento. */
export function poseFor(id: ChefId, mood: ChefMood): Pose {
  const p: Pose = { ...BASE, hands: [REST, REST], spread: [0, 0], lids: [0, 0] };
  if (mood === 'idle') {
    if (id === 'leo')
      // Rosto apoiado na mão, de lado, sorrindo.
      Object.assign(p, {
        hands: [chin(-34, 98, 38), REST],
        tilt: -7,
        smile: 0.85,
        open: 0.22,
        low: 0.4,
      });
    if (id === 'ze') p.smile = 0.5;
    return p;
  }
  if (mood === 'watch') {
    Object.assign(p, { brow: 0.75, eye: 1.08, low: 0, headY: -3 });
    if (id === 'leo') Object.assign(p, { smile: 0.9, open: 0.35 });
    else Object.assign(p, { smile: 0, open: 0.45, wide: -0.55 });
    return p;
  }
  if (mood === 'hide' || mood === 'peek') {
    Object.assign(p, {
      hands: [cover(-1), cover(1)],
      lids: [1, 1],
      smile: 1,
      open: 0.16,
      wide: 0.25,
      brow: 0.25,
      low: 0,
      headY: 3,
      blush: 1,
    });
    if (mood === 'peek') {
      if (id === 'leo')
        Object.assign(p, {
          hands: [cover(-1), cover(1, 10)],
          spread: [0, 1],
          lids: [1, 0],
          brow: 0.7,
        });
      if (id === 'bia')
        Object.assign(p, {
          hands: [cover(-1, 10), cover(1)],
          spread: [1, 0],
          lids: [0, 1],
          open: 0.32,
          smile: 0.4,
          brow: 0.6,
        });
      if (id === 'ze')
        Object.assign(p, {
          hands: [chin(-36, 74, 18), cover(1)],
          lids: [0, 1],
          smile: 0,
          open: 0.42,
          wide: -0.45,
          brow: 0.9,
        });
    }
    return p;
  }
  // Erro: tristes, de cabeça baixa.
  return Object.assign(p, {
    sad: 1,
    smile: -0.85,
    open: 0.1,
    wide: -0.1,
    low: 0,
    headY: 6,
    tilt: id === 'bia' ? 6 : id === 'ze' ? -5 : 0,
    blush: 0,
  });
}

/* ------------------------------------------------------------------ elenco */

export interface ChefSpec {
  id: ChefId;
  /** centro da cabeça no desenho e o tamanho */
  x: number;
  y: number;
  s: number;
  /** mãos no balcão: distância do meio */
  restX: number;
  /** ritmo da respiração (s) e a fase */
  breath: number;
  phase: number;
  /** atraso de cada um (ação sobreposta) */
  delay: number;
}

/** Linha do tampo do balcão no desenho. */
export const COUNTER_Y = 494;

/** Na ordem de desenhar: o Léo, maior e no meio, fica na frente. */
export const CHEFS: readonly ChefSpec[] = [
  { id: 'bia', x: 150, y: 356, s: 0.78, restX: 52, breath: 3.1, phase: 0.4, delay: 0.07 },
  { id: 'ze', x: 530, y: 340, s: 0.86, restX: 54, breath: 4.2, phase: 1.9, delay: 0.14 },
  { id: 'leo', x: 340, y: 330, s: 1, restX: 54, breath: 3.6, phase: 1.1, delay: 0 },
];

/** Tampo do balcão nas medidas de cada cozinheiro. */
export const counterOf = (c: ChefSpec) => (COUNTER_Y - c.y) / c.s;

/** Lugares que eles olham quando estão à toa (no desenho; null = para a frente). */
const SPOTS: (Pt | null)[] = [
  null,
  { x: -420, y: 300 }, // o formulário
  { x: 340, y: 92 }, // a placa
  { x: 622, y: 470 }, // o sino
  { x: 86, y: 460 }, // a caneca
  null,
];

/* ------------------------------------------------------------------ simulação */

export interface ArmFrame {
  /** ombro, cotovelo e punho */
  s: Pt;
  e: Pt;
  h: Pt;
  /** ângulo da mão (graus; 0 = dedos para cima) */
  angle: number;
  spread: number;
}

export interface ChefFrame {
  head: HeadPose;
  /** virada da cabeça (−1 … 1) */
  turn: Pt;
  pupils: [Pt, Pt];
  lids: [number, number];
  low: number;
  eye: number;
  brow: number;
  sad: number;
  smile: number;
  open: number;
  wide: number;
  blush: number;
  hat: { r: number; sy: number };
  curls: number;
  stache: number;
  body: Pt;
  sweat: number;
  arms: [ArmFrame, ArmFrame];
}

interface HandState {
  x: Spring;
  y: Spring;
  ex: Spring;
  ey: Spring;
  rot: Spring;
  spread: Spring;
}

const isFace = (a: HandAim) => a.at === 'face';

/** Valor da piscada no tempo `t` desde o começo dela (fecha rápido, abre mais devagar). */
export function blinkAt(t: number) {
  if (t < 0 || t > 0.2) return 0;
  if (t < 0.06) return t / 0.06;
  if (t < 0.1) return 1;
  return 1 - (t - 0.1) / 0.1;
}

/**
 * Um cozinheiro andando no tempo. `setMood` muda a pose (com preparo e sobra), `key` reage a uma
 * tecla, `cheer` comemora o Entrar e `step` anda o relógio e devolve o quadro (`frame`).
 */
export class ChefSim {
  mood: ChefMood = 'idle';
  pose: Pose;
  /** Para onde olhar (no desenho); null = à toa (olha em volta sozinho). */
  look: Pt | null = null;
  frame!: ChefFrame;

  private head = {
    x: new Spring(0, 120, 12),
    y: new Spring(0, 140, 13),
    tilt: new Spring(0, 110, 11),
  };
  /** estica (+) e amassa (−) a cabeça: mola mole, como gelatina */
  private q = new Spring(0, 260, 10);
  private turn = { x: new Spring(0, 70, 12), y: new Spring(0, 70, 12) };
  private pupils = [0, 1].map(() => ({ x: new Spring(0, 600, 46), y: new Spring(0, 600, 46) }));
  private lids = [new Spring(0, 420, 36), new Spring(0, 420, 36)];
  private low = new Spring(0.25, 200, 26);
  private eye = new Spring(1, 260, 15);
  private brow = new Spring(0, 220, 16);
  private sad = new Spring(0, 160, 20);
  private smile = new Spring(0.6, 160, 18);
  private open = new Spring(0.12, 230, 16);
  private wide = new Spring(0, 180, 20);
  private blush = new Spring(0.3, 60, 14);
  private hat = { r: new Spring(0, 90, 6), sy: new Spring(1, 170, 8) };
  private curls = new Spring(0, 140, 7);
  private stache = new Spring(0, 200, 9);
  private body = { x: new Spring(0, 90, 14), y: new Spring(0, 150, 12) };
  private sweat = new Spring(0, 120, 16);
  private hands: [HandState, HandState];
  /** todas as molas (para saber se ainda tem algo andando) e as que andam sem conta extra */
  private springs: Spring[];
  private core: Spring[];
  private curTurn: Pt = { x: 0, y: 0 };

  private pending: { at: number; mood: ChefMood } | null = null;
  private antic: { until: number; mood: ChefMood; dip: number; moving: [boolean, boolean] } | null =
    null;
  private keys: { at: number; del: boolean }[] = [];
  private blinkStart = -9;
  private nextBlink: number;
  private shakeStart = -9;
  private cheerUntil = -9;
  private tiltBias = 0;
  private tiltUntil = 0;
  private nextFidget: number;
  private glance: Pt | null = null;
  private nextGlance: number;

  constructor(
    public spec: ChefSpec,
    private reduced = false,
    private rand: () => number = Math.random,
  ) {
    this.pose = poseFor(spec.id, 'idle');
    this.nextBlink = 0.8 + rand() * 3;
    this.nextFidget = 3 + rand() * 4;
    this.nextGlance = 1 + rand() * 2;
    this.smile.x = this.smile.target = this.pose.smile;
    this.open.x = this.open.target = this.pose.open;
    this.low.x = this.low.target = this.pose.low;
    this.head.tilt.x = this.head.tilt.target = this.pose.tilt;
    const hp = this.headPose(0, 0);
    this.hands = [0, 1].map((i) => {
      const side = i ? 1 : -1;
      const h = this.aimPoint(this.pose.hands[i]!, side, hp);
      const s = this.shoulder(side, 0);
      const e = reach(s, h, UPPER, FORE, this.hint(this.pose.hands[i]!, side));
      return {
        x: new Spring(h.x, 110, 12),
        y: new Spring(h.y, 110, 12),
        ex: new Spring(e.x, 260, 22),
        ey: new Spring(e.y, 260, 22),
        rot: new Spring(0, 200, 18),
        spread: new Spring(0, 160, 12),
      };
    }) as [HandState, HandState];
    this.core = [
      ...Object.values(this.head),
      this.q,
      ...Object.values(this.turn),
      ...this.lids,
      this.low,
      this.eye,
      this.brow,
      this.sad,
      this.smile,
      this.open,
      this.wide,
      this.blush,
      ...Object.values(this.hat),
      this.curls,
      this.stache,
      ...Object.values(this.body),
      this.sweat,
    ];
    this.springs = [
      ...this.core,
      ...this.pupils.flatMap((p) => [p.x, p.y]),
      ...this.hands.flatMap((h) => Object.values(h) as Spring[]),
    ];
    this.step(0, 0);
    for (const h of this.hands) h.rot.snap();
    this.step(0, 0);
  }

  /** Alguma peça ainda se mexendo (para o motor desenhar mais devagar quando está tudo calmo). */
  get busy() {
    return (
      !!this.pending || !!this.antic || this.keys.length > 0 || this.springs.some((s) => s.moving)
    );
  }

  setMood(m: ChefMood, t: number) {
    if (m === this.mood && !this.pending && !this.antic) return;
    this.pending = { at: t + (this.reduced ? 0 : this.spec.delay), mood: m };
  }

  /** Uma tecla no campo: cada um reage um pouco depois do outro. */
  key(t: number, del = false) {
    if (this.reduced) return;
    this.keys.push({ at: t + this.spec.delay * 0.6 + this.rand() * 0.05, del });
  }

  /** Entrar: um pulinho de alegria. */
  cheer(t: number) {
    if (this.reduced) return;
    this.cheerUntil = t + 0.9;
    this.body.y.kick(-70);
    this.q.kick(1.6);
    this.blinkStart = t + 0.05;
  }

  private shoulder(side: number, breath: number): Pt {
    return {
      x: side * SHOULDER.x + this.body.x.x,
      y: SHOULDER.y + this.body.y.x + breath * 1.3,
    };
  }

  private hint(a: HandAim, side: number): Pt {
    return a.at === 'rest' ? { x: side, y: 0.8 } : { x: a.hint.x * side, y: a.hint.y };
  }

  private aimPoint(a: HandAim, side: number, hp: HeadPose): Pt {
    if (a.at === 'rest') return { x: side * this.spec.restX, y: counterOf(this.spec) - 14 };
    const t = this.curTurn;
    return headPoint({ x: a.x + t.x * 9, y: a.y + t.y * 6 }, hp);
  }

  private headPose(breathLag: number, shake: number): HeadPose {
    const q = this.q.x;
    return {
      x: this.head.x.x + this.body.x.x + shake * 5,
      y: this.head.y.x + this.body.y.x + breathLag * 1.2,
      tilt: this.head.tilt.x + shake * 3,
      sx: 1 - q * 0.45,
      sy: 1 + q,
    };
  }

  private begin(mood: ChefMood, t: number) {
    const prev = this.pose;
    const next = poseFor(this.spec.id, mood);
    const moving: [boolean, boolean] = [
      isFace(prev.hands[0]) !== isFace(next.hands[0]),
      isFace(prev.hands[1]) !== isFace(next.hands[1]),
    ];
    const covering = next.hands.some((h, i) => isFace(h) && !isFace(prev.hands[i]!));
    const uncovering = !covering && moving.some(Boolean);
    let dur = 0.06;
    let dip = 0;
    let squash = -0.03;
    if (mood === 'oops') dur = 0;
    else if (covering) [dur, dip, squash] = [0.12, 16, -0.06];
    else if (uncovering) [dur, dip, squash] = [0.08, -8, 0.02];
    else if (mood === 'watch' && this.mood !== 'watch') [dur, squash] = [0.1, -0.07];
    if (this.reduced) dur = 0;
    this.antic = { until: t + dur, mood, dip, moving };
    this.q.target = squash;
    if (dur === 0) this.release(t);
  }

  private release(t: number) {
    const a = this.antic!;
    this.antic = null;
    const prevMood = this.mood;
    const prev = this.pose;
    this.mood = a.mood;
    this.pose = poseFor(this.spec.id, a.mood);
    this.q.target = 0;
    if (this.reduced) return;
    const covering = this.pose.hands.some((h, i) => isFace(h) && !isFace(prev.hands[i]!));
    if (a.mood === 'oops') {
      // Susto: pula, estica, arregala os olhos e depois balança a cabeça que não.
      this.head.y.kick(-120);
      this.q.kick(2.6);
      this.eye.kick(2.4);
      this.shakeStart = t + 0.2;
    } else if (covering) {
      this.q.kick(1.8);
      this.head.y.kick(-40);
    } else if (a.moving.some(Boolean)) {
      this.q.kick(0.8);
    } else if (a.mood === 'watch' && prevMood !== 'watch') {
      // "Opa!": estica, sobe as sobrancelhas, arregala e pisca.
      this.q.kick(2.2);
      this.head.y.kick(-60);
      this.eye.kick(1.6);
      this.brow.kick(5);
      this.blinkStart = t + 0.12;
    } else {
      this.q.kick(0.6);
    }
  }

  private react(t: number, del: boolean) {
    const j = 0.7 + this.rand() * 0.6;
    if (this.mood === 'hide') {
      // Tampando os olhos: risadinha e as mãos tremem de leve.
      this.head.y.kick(18 * j);
      this.q.kick(-0.6 * j);
      this.smile.kick(1.5);
      for (const h of this.hands) {
        h.y.kick(-26 * j);
        h.rot.kick((this.rand() - 0.5) * 60);
      }
      return;
    }
    // Olhando: acompanham cada letra com a cabeça e mexem a boca.
    this.head.y.kick(26 * j);
    this.q.kick(-0.8 * j);
    this.open.kick(3.4 * j);
    if (this.spec.id === 'ze') this.stache.kick(5 * j);
    if (del) {
      this.brow.kick(5);
      this.turn.x.kick(this.rand() < 0.5 ? -1.2 : 1.2);
    }
    if (this.rand() < 0.08) this.blinkStart = t;
  }

  private fidget(t: number) {
    const r = this.rand();
    if (this.spec.id === 'leo') {
      // Tamborila os dedos no rosto e ergue a sobrancelha.
      this.hands[0].rot.kick(90);
      if (r < 0.5) this.brow.kick(4);
    } else if (this.spec.id === 'bia') {
      this.tiltBias = r < 0.5 ? -7 : 7;
      this.tiltUntil = t + 1.4 + this.rand();
      this.q.kick(0.8);
    } else {
      this.stache.kick(9);
      this.head.y.kick(30);
    }
  }

  step(t: number, dt: number) {
    if (this.pending && t >= this.pending.at) {
      const m = this.pending.mood;
      this.pending = null;
      if (m !== this.mood || this.antic) this.begin(m, t);
    }
    if (this.antic && t >= this.antic.until) this.release(t);
    if (this.keys.length) {
      const due = this.keys.filter((k) => t >= k.at);
      if (due.length) {
        this.keys = this.keys.filter((k) => t < k.at);
        for (const k of due) this.react(t, k.del);
      }
    }
    const calm = this.reduced;
    if (!calm) {
      if (t >= this.nextBlink) {
        this.blinkStart = t;
        this.nextBlink = t + (this.rand() < 0.2 ? 0.3 : 2.2 + this.rand() * 3.6);
      }
      if (this.mood === 'idle' && t >= this.nextFidget) {
        this.fidget(t);
        this.nextFidget = t + 3.5 + this.rand() * 5;
      }
      if (t >= this.nextGlance) {
        const pick = SPOTS[Math.floor(this.rand() * SPOTS.length)] ?? null;
        // Às vezes olham um para o outro.
        const other = CHEFS[Math.floor(this.rand() * CHEFS.length)]!;
        this.glance =
          this.rand() < 0.3 && other.id !== this.spec.id ? { x: other.x, y: other.y } : pick;
        this.nextGlance = t + 1.8 + this.rand() * 2.8;
      }
    }

    const p = this.pose;
    const cheer = t < this.cheerUntil;
    const br = calm ? 0 : Math.sin((2 * Math.PI * t) / this.spec.breath + this.spec.phase);
    const brLag = calm ? 0 : Math.sin((2 * Math.PI * t) / this.spec.breath + this.spec.phase - 0.6);

    // Olhar: a cabeça vira (rosto desliza) e as pupilas vão direto ao ponto.
    const target = this.look ?? (this.mood === 'idle' ? this.glance : null);
    let L: Pt | null = null;
    if (target)
      L = { x: (target.x - this.spec.x) / this.spec.s, y: (target.y - this.spec.y) / this.spec.s };
    this.turn.x.target = L ? clamp(L.x / 300, -1, 1) : 0;
    this.turn.y.target = L ? clamp(L.y / 380, -0.6, 0.9) : 0;

    // Expressão: a da pose, com a alegria do Entrar por cima.
    this.brow.target = cheer ? 0.6 : p.brow;
    this.sad.target = p.sad;
    this.smile.target = cheer ? 1 : p.smile;
    this.open.target = cheer ? 0.55 : p.open;
    this.wide.target = cheer ? 0.3 : p.wide;
    this.low.target = cheer ? 0.7 : p.low;
    this.eye.target = p.eye;
    this.blush.target = cheer ? 0.8 : p.blush;
    this.lids[0]!.target = p.lids[0];
    this.lids[1]!.target = p.lids[1];
    this.sweat.target = this.mood === 'oops' ? 1 : 0;
    if (t > this.tiltUntil) this.tiltBias = 0;
    this.head.tilt.target = p.tilt + this.tiltBias - this.turn.x.x * 2;
    this.head.y.target = p.headY + (this.antic && this.q.target < 0 ? 2.5 : 0);
    this.head.x.target = this.turn.x.x * 2;

    // Movimento secundário: chapéu, cachos e bigode atrasam atrás da cabeça.
    this.hat.r.target = clamp(
      -this.head.tilt.v * 0.06 - this.turn.x.v * 5 - this.head.x.v * 0.3,
      -14,
      14,
    );
    this.hat.sy.target = 1 + clamp(this.head.y.v * 0.0016 + this.q.v * 0.05, -0.14, 0.14);
    this.curls.target = clamp(this.head.y.v * 0.05 + this.q.v * 2, -9, 9);
    this.stache.target = clamp(this.open.v * 0.25, -6, 6);

    for (const s of this.core) {
      if (calm) s.snap();
      else s.step(dt);
    }

    const since = t - this.shakeStart;
    const shake =
      !calm && since >= 0 && since < 0.9
        ? 0.9 * Math.exp(-since / 0.3) * Math.sin((2 * Math.PI * since) / 0.26)
        : 0;
    const turn = { x: this.turn.x.x + shake, y: this.turn.y.x };
    this.curTurn = turn;
    const hp = this.headPose(brLag, shake);

    // Pupilas de cada olho (convergem um pouco quando o ponto está perto).
    const pupils = [0, 1].map((i) => {
      const side = i ? 1 : -1;
      const pp = this.pupils[i]!;
      if (L) {
        const [gx, gy] = gaze(L.x - (side * 26 + turn.x * 9), L.y - (2 + turn.y * 6), 6);
        pp.x.target = gx;
        pp.y.target = gy;
      } else {
        pp.x.target = 0;
        pp.y.target = 0;
      }
      for (const sp of [pp.x, pp.y]) {
        if (calm) sp.snap();
        else sp.step(dt);
      }
      return { x: pp.x.x, y: pp.y.x };
    }) as [Pt, Pt];

    // Braços: a mão vai para o alvo (com preparo), o cotovelo dobra pelo esqueleto.
    const arms = [0, 1].map((i) => {
      const side = i ? 1 : -1;
      const hs = this.hands[i]!;
      const aim = p.hands[i]!;
      const goal = this.aimPoint(aim, side, hp);
      if (this.antic?.moving[i]) goal.y += this.antic.dip;
      hs.x.target = goal.x;
      hs.y.target = goal.y;
      if (calm) {
        hs.x.snap();
        hs.y.snap();
      } else {
        hs.x.step(dt);
        hs.y.step(dt);
        // Mão que volta ao balcão quica nele em vez de atravessar.
        if (aim.at === 'rest' && hs.y.x > goal.y + 2) {
          hs.y.x = goal.y + 2;
          if (hs.y.v > 0) hs.y.v *= -0.35;
        }
      }
      const h = { x: hs.x.x, y: hs.y.x };
      const s = this.shoulder(side, br);
      const e0 = reach(s, h, UPPER, FORE, this.hint(aim, side));
      hs.ex.target = e0.x;
      hs.ey.target = e0.y;
      for (const sp of [hs.ex, hs.ey]) {
        if (calm) sp.snap();
        else sp.step(dt);
      }
      const e = { x: hs.ex.x, y: hs.ey.x };
      const fore = deg(Math.atan2(h.y - e.y, h.x - e.x)) + 90;
      const want =
        aim.at === 'face' ? aim.angle * side + wrapDeg(fore - aim.angle * side) * 0.15 : fore;
      hs.rot.target = hs.rot.x + wrapDeg(want - hs.rot.x);
      hs.spread.target = p.spread[i]!;
      for (const sp of [hs.rot, hs.spread]) {
        if (calm) sp.snap();
        else sp.step(dt);
      }
      return { s, e, h, angle: hs.rot.x, spread: clamp(hs.spread.x, -0.2, 1.3) };
    }) as [ArmFrame, ArmFrame];

    const blink = calm ? 0 : blinkAt(t - this.blinkStart);
    this.frame = {
      head: hp,
      turn,
      pupils,
      lids: [Math.max(this.lids[0]!.x, blink), Math.max(this.lids[1]!.x, blink)],
      low: this.low.x,
      eye: this.eye.x,
      brow: this.brow.x,
      sad: this.sad.x,
      smile: clamp(this.smile.x, -1.2, 1.3),
      open: clamp(this.open.x, 0, 1.1),
      wide: this.wide.x,
      blush: clamp(this.blush.x, 0, 1),
      hat: { r: this.hat.r.x, sy: this.hat.sy.x },
      curls: this.curls.x,
      stache: this.stache.x,
      body: { x: this.body.x.x, y: this.body.y.x + br * 1.3 },
      sweat: clamp(this.sweat.x, 0, 1),
      arms,
    };
  }
}
