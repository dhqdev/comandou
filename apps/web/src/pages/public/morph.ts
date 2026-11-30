/**
 * A foto do item que abre e fecha (0.285.1, David: "o efeito de abrir e fechar no cardápio tem
 * que ser só na foto, de uma maneira mais bonita"). Ao tocar no cartão, ele guarda onde a foto
 * estava e o arredondado dela. A tela do produto mostra a foto grande saindo exatamente da foto
 * do cartão: cresce com o mesmo enquadramento (escala por igual + recorte, sem esticar a imagem) e
 * os cantos vão de arredondados a retos. A folha com o nome e as opções sobe depois (CSS). Ao
 * fechar, a folha desce e a foto volta para o lugar da foto do cartão, e só então o cardápio
 * reaparece, com o cartão ali. Só transform e clip-path numa foto (leve, sem travar).
 */
export interface MorphFrom {
  /** Foto do cartão, na tela. */
  photo: DOMRect;
  /** Arredondado da foto do cartão, em px. */
  radius: number;
}

let pending: { id: string; from: MorphFrom; at: number } | null = null;
/** De onde o produto aberto agora veio, para fechar de volta na mesma foto. */
let opened: { id: string; from: MorphFrom } | null = null;

export function setMorph(id: string, photo: DOMRect, radius = 12) {
  pending = { id, from: { photo, radius }, at: Date.now() };
}

export function takeMorph(id: string): MorphFrom | null {
  const p = pending;
  pending = null;
  const from = p && p.id === id && Date.now() - p.at < 1000 ? p.from : null;
  // Abrir de novo o mesmo produto sem cartão (efeito rodando duas vezes, voltar e avançar) mantém
  // a foto de onde ele veio; outro produto aberto por link esquece.
  if (from) opened = { id, from };
  else if (opened?.id !== id) opened = null;
  return from;
}

/** Para onde fechar: a foto do cartão de onde o produto abriu (null = abriu por link). */
export function closeTarget(id: string): MorphFrom | null {
  return opened && opened.id === id ? opened.from : null;
}

export const reducedMotion = () =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

type Box = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>;

/**
 * Quadro da foto grande (`to`, com transform-origin no canto de cima à esquerda) desenhado no
 * lugar e no formato da foto do cartão (`from`): escala por igual até cobrir a foto do cartão e
 * recorta o meio no tamanho dela, como o `object-fit: cover` dos dois faz com a mesma imagem.
 */
export function photoFrame(from: Box, to: Box, radius: number) {
  const s = Math.max(from.width / to.width, from.height / to.height);
  const ix = Math.max(0, (to.width - from.width / s) / 2);
  const iy = Math.max(0, (to.height - from.height / s) / 2);
  const tx = from.left - to.left - ix * s;
  const ty = from.top - to.top - iy * s;
  const r = (radius / s).toFixed(2);
  const n = (v: number) => Number(v.toFixed(2));
  return {
    transform: `translate(${n(tx)}px, ${n(ty)}px) scale(${n(s * 10000) / 10000})`,
    clipPath: `inset(${n(iy)}px ${n(ix)}px ${n(iy)}px ${n(ix)}px round ${r}px)`,
  };
}

/** O quadro final da foto grande (inteira, com o arredondado dela). */
export const photoRest = (radius: number) => ({
  transform: 'none',
  clipPath: `inset(0px 0px 0px 0px round ${radius}px)`,
});
