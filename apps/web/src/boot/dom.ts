/**
 * Montador de tela sem React, para a primeira tela da abertura (first-menu.ts): cria os elementos
 * direto no navegador. O texto entra sempre como texto (nunca como HTML), então nome de produto
 * ou de loja com símbolos não vira código na página.
 */
export type Kid = Node | string | number | false | null | undefined | Kid[];
type Value = string | number | boolean | null | undefined;
type Props = Record<string, Value>;

const SVG = 'http://www.w3.org/2000/svg';

function fill(el: Element, props: Props | null | undefined, kids: Kid[]) {
  for (const k in props) {
    const v = props[k];
    // `true` como o React escreve: data-on="true", aria-hidden="true", disabled="".
    if (v !== false && v != null)
      el.setAttribute(k, v !== true ? String(v) : /-/.test(k) ? 'true' : '');
  }
  const add = (kid: Kid): void => {
    if (Array.isArray(kid)) kid.forEach(add);
    else if (kid !== false && kid != null) el.append(kid instanceof Node ? kid : String(kid));
  };
  add(kids);
}

/** `h('button.pcard', { 'aria-label': 'Combo' }, 'texto', outroElemento)`. */
export function h(tag: string, props?: Props | null, ...kids: Kid[]): HTMLElement {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name!);
  if (classes[0]) el.className = classes.join(' ');
  fill(el, props, kids);
  return el;
}

/** Desenho de um ícone do lucide (a lista de traços que o próprio pacote traz). */
export type IconNode = [string, Record<string, string>][];

/** O mesmo `<svg>` que o componente do lucide-react desenha. */
export function icon(
  node: IconNode,
  size = 24,
  o: { stroke?: number; fill?: boolean; cls?: string; label?: string } = {},
): SVGElement {
  const el = document.createElementNS(SVG, 'svg');
  fill(
    el,
    {
      class: `lucide${o.cls ? ` ${o.cls}` : ''}`,
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: o.fill ? 'currentColor' : 'none',
      stroke: 'currentColor',
      'stroke-width': o.stroke ?? 2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      ...(o.label ? { role: 'img', 'aria-label': o.label } : { 'aria-hidden': true }),
    },
    node.map(([tag, { key: _key, ...attrs }]) => {
      const part = document.createElementNS(SVG, tag);
      fill(part, attrs, []);
      return part;
    }),
  );
  return el;
}

/** Quadro de foto: o estado (carregou, inteira) é de quem está na tela. */
const PHOTO = '.ph, .cy-media';
const photoUrl = (el: Element) => {
  const img = el.querySelector<HTMLImageElement>('img:not([aria-hidden])');
  // data-src: longe da tela, ainda não foi pedida (first-menu.ts).
  return img?.getAttribute('src') ?? img?.dataset.src;
};

/**
 * Leva a tela que está à vista (`now`) para como ela deve ficar (`next`) mexendo só no que mudou:
 * a foto que já carregou fica quieta quando chega o nome do cliente, o post ou o preço novo.
 */
export function patch(now: Element, next: Element): void {
  if (now.tagName !== next.tagName || now.className !== next.className)
    return void now.replaceWith(next);
  if (now.matches(PHOTO)) {
    if (!photoUrl(next) || photoUrl(now) !== photoUrl(next)) now.replaceWith(next);
    return;
  }
  for (const { name } of [...now.attributes])
    if (!next.hasAttribute(name)) now.removeAttribute(name);
  for (const { name, value } of [...next.attributes])
    if (now.getAttribute(name) !== value) now.setAttribute(name, value);
  const was = [...now.childNodes];
  const will = [...next.childNodes];
  will.forEach((kid, i) => {
    const old = was[i];
    if (!old) now.append(kid);
    else if (old instanceof Element && kid instanceof Element) patch(old, kid);
    else if (old.nodeType !== kid.nodeType || old.textContent !== kid.textContent)
      old.replaceWith(kid);
  });
  was.slice(will.length).forEach((kid) => kid.remove());
}
