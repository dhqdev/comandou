/**
 * Menu lateral aberto que cabe na tela (0.285, David: "quando clicar em algum tópico e ele
 * expandir, quero que mostre sempre todos os tópicos, que eu não precise ficar rolando"). No
 * notebook (ou com o zoom do navegador), abrir um grupo como Sistema empurrava Agenda e os outros
 * para baixo e o menu rolava. Aqui a barra mede a altura que os itens vão ter **depois** que o
 * grupo terminar de abrir e, só quando não cabe, aperta as linhas em dois passos
 * (`data-fit="1"`/`"2"` na `.cm-rail`, regras em app-frame.css). Coube de novo (grupo fechou,
 * janela cresceu), solta um passo de cada vez. Tudo na mesma leitura de layout, sem piscar.
 */

export const FIT_LEVELS = 2;

/**
 * Altura do que está dentro do menu agora. Não é o `scrollHeight`: ele nunca fica menor que a
 * altura visível, então com folga sobrando a conta de baixo somava o grupo que abre em cima da
 * folga, achava que não cabia, apertava as linhas e, no fim da animação, soltava de novo (o menu
 * "dava uma quebrada" e voltava ao normal, David na 0.288.1).
 */
export function contentHeight(nav: HTMLElement): number {
  const box = nav.getBoundingClientRect();
  const top = box.top + nav.clientTop - nav.scrollTop;
  let bottom = top;
  for (const kid of nav.children) {
    const r = kid.getBoundingClientRect();
    if (!r.height && !r.width) continue;
    bottom = Math.max(bottom, r.bottom + (parseFloat(getComputedStyle(kid).marginBottom) || 0));
  }
  return bottom - top + (parseFloat(getComputedStyle(nav).paddingBottom) || 0);
}

/**
 * Altura que o conteúdo do menu terá com os grupos parados (abertos inteiros, fechados em zero),
 * mesmo no meio da animação de abrir/fechar (0fr ↔ 1fr).
 */
export function settledHeight(nav: HTMLElement): number {
  let h = contentHeight(nav);
  for (const wrap of nav.querySelectorAll<HTMLElement>('.cm-rail__subwrap')) {
    const now = wrap.getBoundingClientRect().height;
    let final = 0;
    if (wrap.hasAttribute('data-show')) {
      const sub = wrap.querySelector<HTMLElement>('.cm-rail__sub');
      if (sub) {
        const cs = getComputedStyle(sub);
        final = sub.offsetHeight + parseFloat(cs.marginTop) + parseFloat(cs.marginBottom);
      }
    }
    h += final - now;
  }
  return h;
}

/** Passo de aperto que faz caber (0 = normal). `over(n)` diz se ainda passa da altura em n. */
export function pickLevel(current: number, over: (level: number) => boolean): number {
  let level = current;
  // Primeiro tenta soltar (o grupo fechou ou a janela cresceu).
  while (level > 0 && !over(level - 1)) level--;
  // Depois aperta até caber (ou até o último passo).
  while (level < FIT_LEVELS && over(level)) level++;
  return level;
}

/** Aplica o passo certo na barra. Barra recolhida (só ícones): sem aperto. */
export function fitRail(aside: HTMLElement | null, expanded: boolean) {
  if (!aside) return;
  const nav = aside.querySelector<HTMLElement>('.cm-rail__nav');
  const set = (n: number) => {
    if (n) aside.dataset.fit = String(n);
    else delete aside.dataset.fit;
  };
  const desktop =
    typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 1100px)').matches;
  if (!nav || !expanded || !desktop) return set(0);
  const current = Number(aside.dataset.fit ?? 0) || 0;
  const level = pickLevel(current, (n) => {
    set(n);
    return settledHeight(nav) > nav.clientHeight + 1;
  });
  set(level);
}

/**
 * Trilho do tablet (0.298, David: "não tem mais abas no iPad? ele tem só algumas?"): quantas telas
 * cabem entre o Vender e o Menu sem rolar. Logo, Vender, Menu e as margens somam ~220 px; cada
 * tela, 64 (62 do item + 2 de espaço). Nunca menos que `min` (as do dia a dia ficam sempre).
 */
export const TRAIL_CHROME_H = 220;
export const TRAIL_ITEM_H = 64;
export function trailFit(height: number, min = 6): number {
  return Math.max(min, Math.floor((height - TRAIL_CHROME_H) / TRAIL_ITEM_H));
}
