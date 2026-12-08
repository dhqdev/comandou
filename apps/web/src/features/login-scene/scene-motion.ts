/**
 * Partes puras dos personagens 3D da tela de entrada (0.372): o humor que a tela pede, molas com
 * sobra de movimento e o que cada humor quer do corpo. Sem three.js e sem DOM, para testar.
 */

/** O que os personagens estão fazendo agora. */
export type SceneMood = 'idle' | 'watch' | 'hide' | 'peek' | 'oops';

/** Humor a partir do que está acontecendo na tela de entrada. */
export function moodOf(s: {
  /** Campo com o foco: texto comum, senha escondida ou senha à mostra. */
  field: 'text' | 'password' | 'shown' | null;
  /** PIN ou código sendo digitado (bolinhas acesas). */
  pin: boolean;
  /** Erro acabou de aparecer. */
  oops: boolean;
}): SceneMood {
  if (s.oops) return 'oops';
  if (s.pin || s.field === 'password') return 'hide';
  if (s.field === 'shown') return 'peek';
  if (s.field === 'text') return 'watch';
  return 'idle';
}

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Mola de um número: `k` é a dureza e `d` o amortecimento (pouco = passa do ponto e volta, que é
 * o que dá vida). Passo fixo por dentro, para não explodir quando a aba volta do fundo.
 */
export class Spring {
  v = 0;
  constructor(
    public x: number,
    public target = x,
    public k = 120,
    public d = 12,
  ) {}
  step(dt: number) {
    let left = Math.min(dt, 0.1);
    while (left > 0) {
      const h = Math.min(left, 1 / 120);
      const a = this.k * (this.target - this.x) - this.d * this.v;
      this.v += a * h;
      this.x += this.v * h;
      left -= h;
    }
    return this.x;
  }
  /** Parado no alvo (para desenhar menos quadros com tudo calmo). */
  get still() {
    return Math.abs(this.v) < 1e-3 && Math.abs(this.target - this.x) < 1e-3;
  }
  /** Vai direto (movimento reduzido). */
  snap() {
    this.x = this.target;
    this.v = 0;
  }
  /** Empurrão (pulo, susto): soma velocidade. */
  kick(v: number) {
    this.v += v;
  }
}

/** Pose que cada humor pede (números de 0 a 1, ou ângulos em radianos). */
export interface PoseGoal {
  /** Mãos no rosto (0 = apoiadas, 1 = tampando os olhos). */
  cover: number;
  /** Dedos abertos para espiar (só com `cover`). */
  peek: number;
  /** Olhos: 1 abertos, 0 fechados (piscada feliz). */
  open: number;
  /** Sorriso (1) ou boca triste (-1). */
  smile: number;
  /** Cabeça para baixo (radianos, + = olha para baixo). */
  nod: number;
  /** Quanto o corpo afunda (tampa da cloche desce, batatas se escondem). */
  sink: number;
}

export function poseFor(mood: SceneMood): PoseGoal {
  switch (mood) {
    case 'hide':
      return { cover: 1, peek: 0, open: 0, smile: 0.4, nod: 0.12, sink: 1 };
    case 'peek':
      return { cover: 1, peek: 1, open: 1, smile: 0.7, nod: 0.05, sink: 0.4 };
    case 'oops':
      return { cover: 0, peek: 0, open: 1, smile: -1, nod: 0.18, sink: 0.15 };
    case 'watch':
      return { cover: 0, peek: 0, open: 1, smile: 0.85, nod: 0.06, sink: 0 };
    default:
      return { cover: 0, peek: 0, open: 1, smile: 1, nod: 0, sink: 0 };
  }
}

/** Ponto 2D (pixels da tela). */
export interface Pt {
  x: number;
  y: number;
}

/** Retângulo em pixels, relativo ao palco. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Onde cada personagem fica no palco (pixels; `z` em unidades do tamanho dele). */
export interface Spot {
  /** Meio da base do personagem, em pixels do palco. */
  x: number;
  y: number;
  /** Altura do personagem em pixels. */
  size: number;
  /** Na frente (+) ou atrás (−) do cartão do login. */
  z: number;
  /** Virado para o lado (radianos). */
  turn: number;
}

/** Jeito do palco: ao lado (computador), empilhado (tablet e celular) ou no cardápio. */
export type SceneMode = 'side' | 'stack' | 'menu';

export interface SceneLayout {
  kind: SceneMode;
  chef: Spot | null;
  cloche: Spot | null;
  fries: Spot | null;
  burger: Spot | null;
  /** Balcão de madeira (só ao lado, no computador): topo em `y`, de `x` até `x + w`. */
  counter: Box | null;
  /** Mãos do chef em cima da borda do cartão (só empilhado). */
  grip: boolean;
}

/**
 * Lugar de cada personagem conforme o tamanho do palco e onde está o cartão.
 * - `side` (computador, cartão à esquerda): todos num balcão de madeira à direita.
 * - `stack` (tablet e celular): o chef e a cloche espiam por cima do cartão (as mãos do chef
 *   seguram a borda), o hambúrguer e a batata nos cantos de baixo quando sobra espaço.
 * - `menu` (login do cardápio): o Touco espia à direita, ao lado do nome e da frase da loja.
 */
export function layoutFor(
  stage: { w: number; h: number },
  card: Box,
  mode: SceneMode,
  /** Onde acaba o que fica em cima do cartão (a frase): o Touco não passa daí. */
  ceiling = 0,
): SceneLayout {
  if (mode === 'menu') {
    const size = clamp(card.w * 0.44, 120, 196);
    const fits = card.y > size * 0.8;
    return {
      kind: 'menu',
      grip: fits,
      counter: null,
      chef: fits
        ? { x: card.x + card.w - size * 0.46, y: card.y + size * 0.15, size, z: -0.35, turn: -0.12 }
        : null,
      cloche: null,
      burger: null,
      fries: null,
    };
  }
  if (mode === 'side') {
    const left = card.x + card.w + 24;
    const w = Math.max(0, stage.w - left - 12);
    const top = stage.h - clamp(stage.h * 0.16, 70, 150);
    const room = Math.min(top - stage.h * 0.42, w * 0.42);
    const size = clamp(room, 150, 340);
    const mid = left + w * 0.52;
    return {
      kind: 'side',
      grip: false,
      counter: { x: -200, y: top, w: stage.w + 400, h: stage.h - top },
      chef: { x: mid, y: top, size, z: 0.1, turn: -0.12 },
      cloche: { x: mid - size * 1.02, y: top, size: size * 0.5, z: -0.5, turn: 0.3 },
      burger: { x: mid - size * 0.55, y: top + size * 0.04, size: size * 0.34, z: 0.6, turn: 0.4 },
      fries: { x: mid + size * 0.7, y: top + size * 0.02, size: size * 0.52, z: 0.25, turn: -0.35 },
    };
  }
  const want = clamp(card.w * 0.5, 130, 230);
  const below = stage.h - (card.y + card.h);
  const corner = clamp(card.w * 0.26, 70, 120);
  const roomTop = card.y;
  // O Touco aparece uns 96% do tamanho acima da borda: encolhe para caber entre a frase e o
  // cartão e, sem espaço (celular baixo com o teclado do PIN), some e fica só a cloche.
  const size = Math.min(want, (card.y - ceiling - 6) / 0.96);
  const chefFits = size >= 110;
  return {
    kind: 'stack',
    grip: chefFits,
    counter: null,
    chef: chefFits
      ? { x: card.x + card.w * 0.42, y: card.y + size * 0.15, size, z: -0.35, turn: 0.05 }
      : null,
    cloche:
      roomTop > 40
        ? {
            x: card.x + card.w * 0.8,
            y: card.y + 2,
            size: clamp(want * 0.42, 54, 100),
            z: 0.45,
            turn: -0.3,
          }
        : null,
    burger:
      below > corner * 0.45
        ? {
            x: card.x + corner * 0.32,
            y: stage.h + corner * 0.12,
            size: corner,
            z: 0.6,
            turn: 0.35,
          }
        : null,
    fries:
      below > corner * 0.45
        ? {
            x: card.x + card.w - corner * 0.3,
            y: stage.h + corner * 0.18,
            size: corner * 1.35,
            z: 0.6,
            turn: -0.35,
          }
        : null,
  };
}

const SMALL_WORDS = new Set([
  'na',
  'no',
  'num',
  'numa',
  'em',
  'de',
  'do',
  'da',
  'com',
  'para',
  'sem',
  'a',
  'o',
  'e',
]);

/**
 * Divide a frase em duas linhas (a segunda vai na cor da loja), de preferência antes de uma
 * palavra pequena ("Mesas e pedidos / na palma da mão").
 */
export function splitPitch(title: string): [string, string] {
  const words = title.trim().split(/\s+/);
  if (words.length < 3) return [title.trim(), ''];
  const mid = Math.ceil(words.length / 2);
  for (const i of [mid - 1, mid, mid - 2, mid + 1])
    if (i > 0 && i < words.length - 1 && SMALL_WORDS.has(words[i]!.toLowerCase()))
      return [words.slice(0, i).join(' '), words.slice(i).join(' ')];
  return [words.slice(0, mid).join(' '), words.slice(mid).join(' ')];
}
