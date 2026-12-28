/**
 * Fotos do Comandou em tamanho de cartão. A API devolve a miniatura com `?w=` (lado maior em
 * px: 320, 640 ou 1080; GET /media/<id>, `media-thumbs.ts` da API): o cartão de 160 px não precisa
 * baixar a original de até 1600 px. Endereço que não é foto do Comandou (blob:, data:, outro
 * site) volta como está.
 */
export type MediaWidth = 320 | 640 | 1080;

const MEDIA_RE = /^\/api\/v1\/media\/[0-9a-f-]{36}$/i;

export function sizedMedia<T extends string | null | undefined>(src: T, w: MediaWidth): T {
  return (src && MEDIA_RE.test(src) ? `${src}?w=${w}` : src) as T;
}

/**
 * As larguras da foto para o navegador escolher (`srcset`): ele pega a menor que fica nítida no
 * tamanho em que a foto aparece e na densidade da tela (celular 2–3×, notebook 1–2×). Com
 * `full`, entra também a original (até 1600 px), para a foto grande do tablet e do computador.
 * A miniatura nunca é maior que a original: foto pequena volta igual em todas as larguras.
 */
export function mediaSrcSet(src: string | null | undefined, full = false): string | undefined {
  if (!src || !MEDIA_RE.test(src)) return undefined;
  const set = ([320, 640, 1080] as const).map((w) => `${src}?w=${w} ${w}w`);
  if (full) set.push(`${src} 1600w`);
  return set.join(', ');
}

/**
 * Quanto a foto ocupa na tela, para o `srcset` (`sizes`). Foto com carregamento preguiçoso usa o
 * tamanho medido de verdade (`auto`, Chrome/Edge/Android); a lista é o plano B (Safari, iPhone).
 * Quem pede 320 mostra a foto miúda (logo, categoria, linha da sacola): 106 px na tela 3× dão os
 * 320, então o iPhone também fica com o arquivo pequeno (com `30vw` ele baixava o de 640).
 */
export function mediaSizes(w: MediaWidth | 'full', lazy: boolean): string {
  const guess =
    w === 320
      ? '106px'
      : w === 640
        ? '(max-width: 700px) 50vw, 320px'
        : '(max-width: 700px) 100vw, (max-width: 1200px) 60vw, 640px';
  return lazy ? `auto, ${guess}` : guess;
}

/**
 * O que vai na etiqueta da foto: endereço, larguras e quanto ela ocupa na tela. O cardápio
 * (`Photo`) e a primeira tela da abertura (`src/boot/first-menu.ts`) usam a mesma conta: a foto
 * que uma baixou é exatamente a que a outra mostra, sem baixar de novo.
 */
export function photoSource(
  original: string | null | undefined,
  o: { w: MediaWidth | 'full'; eager?: boolean; sizes?: string },
): { src: string | null; srcSet?: string; sizes?: string } {
  const src = (o.w === 'full' ? original : sizedMedia(original, o.w)) || null;
  // Foto grande (1080 ou a original): no tablet e no computador de tela 2× entra a original também.
  const srcSet = mediaSrcSet(original, o.w === 'full' || o.w === 1080);
  if (!src || !srcSet) return { src };
  const sizes = !o.sizes ? mediaSizes(o.w, !o.eager) : o.eager ? o.sizes : `auto, ${o.sizes}`;
  return { src, srcSet, sizes };
}
