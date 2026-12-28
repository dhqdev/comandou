// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { firstCss, phoneMedia, splitSelectors } from './first-menu';

/** Código da primeira tela no teste: as classes e atributos que ela usa. */
const CODE = `h('main.sf',{'data-layout':'phone'},h('div.pcard',{'data-soldout':true},h('strong')));
el.dataset.ready='true'`;
const css = (text: string) => firstCss(text, CODE);

describe('Estilo da primeira tela, recortado do CSS do app', () => {
  it('fica com as regras do que ela usa, só dentro dela', () => {
    expect(css('.pcard{color:red}.outra{color:blue}')).toBe('#cm-first .pcard{color:red}');
    expect(css('.pcard strong{font-weight:700}.pcard em{color:red}')).toBe(
      '#cm-first .pcard strong{font-weight:700}',
    );
  });

  it('numa lista de seletores, tira só os que não servem', () => {
    expect(css('.outra,.pcard,.sf > .pcard{gap:4px}')).toBe(
      '#cm-first .pcard,#cm-first .sf>.pcard{gap:4px}',
    );
  });

  it('conhece atributo e o valor dele', () => {
    expect(css('.sf[data-layout="phone"]{gap:1px}.sf[data-layout="desktop"]{gap:2px}')).toBe(
      '#cm-first .sf[data-layout="phone"]{gap:1px}',
    );
    // dataset.ready no código é data-ready no CSS.
    expect(css('.pcard[data-ready]{gap:1px}.pcard[data-outro]{gap:2px}')).toBe(
      '#cm-first .pcard[data-ready]{gap:1px}',
    );
  });

  it('o que é da página inteira continua na página', () => {
    expect(css('html.sf-root .pcard{gap:1px}')).toBe('');
    expect(css(':root[data-theme="dark"] .pcard{gap:1px}')).toBe(
      ':root[data-theme="dark"] #cm-first .pcard{gap:1px}',
    );
    expect(css('body{margin:0}')).toBe('body{margin:0}');
    // Filho direto do <body> não é a primeira tela.
    expect(css('body > .pcard{gap:1px}')).toBe('');
  });

  it('o que valia por estar dentro de #root vale na primeira tela com a mesma força', () => {
    expect(css('#root .pcard{gap:1px}')).toBe('#cm-first#cm-first .pcard{gap:1px}');
  });

  it('sem estado de mouse, foco, impressão nem telas grandes', () => {
    expect(css('.pcard:hover{gap:1px}.pcard:focus-visible{gap:1px}')).toBe('');
    expect(css('@media print{.pcard{gap:1px}}')).toBe('');
    expect(css('@media (min-width:900px){.pcard{gap:1px}}')).toBe('');
    expect(css('@media (max-width:699px){.pcard{gap:1px}}')).toBe(
      '@media (max-width:699px){#cm-first .pcard{gap:1px}}',
    );
  });

  it('variáveis, animações e fontes só se alguma regra que ficou usa', () => {
    const out = css(`
      :root{--a:var(--b);--b:1px;--c:2px}
      @keyframes entra{from{opacity:0}}
      @keyframes outra{from{opacity:1}}
      @font-face{font-family:"Inter";src:url(/i.woff2)}
      @font-face{font-family:"Outra";src:url(/o.woff2)}
      .pcard{gap:var(--a);animation:entra 1s;font-family:Inter,sans-serif}`);
    expect(out).toContain('--a:var(--b);--b:1px');
    expect(out).not.toContain('--c');
    expect(out).toContain('@keyframes entra');
    expect(out).not.toContain('@keyframes outra');
    expect(out).toContain('/i.woff2');
    expect(out).not.toContain('/o.woff2');
  });

  it('o estilo da própria abertura vai inteiro, sem recorte', () => {
    expect(firstCss('', '', 'html[data-first] #root{visibility:hidden}')).toBe(
      'html[data-first] #root{visibility:hidden}',
    );
  });
});

describe('phoneMedia', () => {
  it.each([
    ['(max-width: 699px)', true],
    ['(min-width: 700px)', false],
    ['(min-width: 360px) and (max-width: 640px)', true],
    ['(hover: hover) and (pointer: fine)', false],
    ['(prefers-reduced-motion: no-preference)', true],
    ['print', false],
    // Vale se uma das alternativas valer.
    ['(min-width: 1100px), (max-width: 480px)', true],
  ])('%s → %s', (query, phone) => {
    expect(phoneMedia(query)).toBe(phone);
  });
});

describe('splitSelectors', () => {
  it('só divide nas vírgulas de fora', () => {
    expect(splitSelectors('.a, .b:is(.c, .d) > e, [data-x="1,2"]')).toEqual([
      '.a',
      '.b:is(.c, .d) > e',
      '[data-x="1,2"]',
    ]);
  });
});
