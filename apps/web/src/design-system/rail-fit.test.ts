import { describe, expect, it } from 'vitest';
import { contentHeight, pickLevel, trailFit } from './rail-fit';

describe('menu lateral que cabe na tela (0.285)', () => {
  it('aperta só o necessário e solta quando volta a caber', () => {
    // Cabe no normal: fica no normal.
    expect(pickLevel(0, () => false)).toBe(0);
    // Só cabe apertando um passo.
    expect(pickLevel(0, (n) => n < 1)).toBe(1);
    // Nem apertando tudo cabe: fica no último passo (e o grupo aberto vem à vista).
    expect(pickLevel(0, () => true)).toBe(2);
    // Estava apertado e o grupo fechou: volta ao normal.
    expect(pickLevel(2, () => false)).toBe(0);
    // Estava no passo 2, mas o 1 já basta.
    expect(pickLevel(2, (n) => n < 1)).toBe(1);
  });
});

describe('altura do conteúdo do menu (0.288.1)', () => {
  const rect = (top: number, height: number) =>
    ({ top, bottom: top + height, height, width: 200, left: 0, right: 200 }) as DOMRect;

  it('mede os itens, não a altura visível do menu', () => {
    // Menu de 700px com só 400px de itens: o scrollHeight diria 700 e a folga parecia ocupada.
    const nav = document.createElement('nav');
    nav.getBoundingClientRect = () => rect(60, 700);
    for (const [top, h] of [
      [60, 40],
      [100, 200],
      [300, 160],
    ]) {
      const kid = document.createElement('div');
      kid.getBoundingClientRect = () => rect(top, h);
      nav.append(kid);
    }
    expect(contentHeight(nav)).toBe(400);
  });
});

describe('trilho do tablet com as telas que cabem (0.298)', () => {
  it('mostra mais telas quanto mais alta a tela, nunca menos que as do dia a dia', () => {
    // iPad Air em pé (1180) e deitado (820); iPad de 10" deitado (768); iPad mini deitado (744).
    expect(trailFit(1180)).toBe(15);
    expect(trailFit(820)).toBe(9);
    expect(trailFit(768)).toBe(8);
    expect(trailFit(744)).toBe(8);
    // Janela baixa (teclado aberto, tela dividida): as seis de sempre, o trilho rola.
    expect(trailFit(500)).toBe(6);
  });
});
