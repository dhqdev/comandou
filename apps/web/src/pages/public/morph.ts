/**
 * O item do cardápio que abre e fecha de verdade (0.285, David: "quero que as animações de
 * expandir e diminuir o item sejam mais realistas, que realmente ele abra e feche o item").
 *
 * Ao tocar no cartão, ele guarda onde estavam o cartão inteiro, a foto e o arredondado. A tela do
 * produto nasce recortada no formato do cartão (clip-path) e cresce até a tela toda, com a foto
 * saindo da foto do cartão (FLIP). Ao fechar, faz o caminho de volta até o mesmo cartão e só então
 * volta ao cardápio, que reaparece com o cartão no lugar. Só transform e clip-path (sem piscar a
 * opacidade da página no iPhone); com "reduzir movimento", nada anima.
 */
export interface MorphFrom {
  /** Foto do cartão. */
  photo: DOMRect;
  /** O cartão inteiro (sem ele, só a foto cresce, como antes). */
  card: DOMRect | null;
  /** Arredondado do cartão, em px. */
  radius: number;
}

let pending: { id: string; from: MorphFrom; at: number } | null = null;
/** De onde o produto aberto agora veio, para fechar de volta no mesmo cartão. */
let opened: { id: string; from: MorphFrom } | null = null;

export function setMorph(id: string, photo: DOMRect, card: DOMRect | null = null, radius = 18) {
  pending = { id, from: { photo, card, radius }, at: Date.now() };
}

export function takeMorph(id: string): MorphFrom | null {
  const p = pending;
  pending = null;
  const from = p && p.id === id && Date.now() - p.at < 1000 ? p.from : null;
  // Abrir de novo o mesmo produto sem cartão (efeito rodando duas vezes, voltar e avançar) mantém
  // o cartão de onde ele veio; outro produto aberto por link esquece.
  if (from) opened = { id, from };
  else if (opened?.id !== id) opened = null;
  return from;
}

/** Para onde fechar: o cartão de onde o produto abriu (null = abriu por link, só some). */
export function closeTarget(id: string): MorphFrom | null {
  return opened && opened.id === id ? opened.from : null;
}

export const reducedMotion = () =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** Recorte (inset) do elemento `box` que deixa à vista só o retângulo `r` da tela. */
export function insetFor(box: DOMRect, r: DOMRect, radius: number) {
  const top = Math.max(0, r.top - box.top);
  const left = Math.max(0, r.left - box.left);
  const right = Math.max(0, box.right - r.right);
  const bottom = Math.max(0, box.bottom - r.bottom);
  return `inset(${top}px ${right}px ${bottom}px ${left}px round ${radius}px)`;
}

/** Leva o retângulo `from` até `to` (translate + scale), para a foto. */
export function flipFrom(from: DOMRect, to: DOMRect) {
  return `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`;
}
