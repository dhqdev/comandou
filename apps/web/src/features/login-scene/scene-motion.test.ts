import { describe, expect, it } from 'vitest';
import { layoutFor, moodOf, poseFor, splitPitch, Spring } from './scene-motion';

describe('moodOf', () => {
  it('erro vence tudo; senha e PIN tampam os olhos; senha à mostra espia', () => {
    expect(moodOf({ field: 'password', pin: true, oops: true })).toBe('oops');
    expect(moodOf({ field: 'password', pin: false, oops: false })).toBe('hide');
    expect(moodOf({ field: null, pin: true, oops: false })).toBe('hide');
    expect(moodOf({ field: 'shown', pin: false, oops: false })).toBe('peek');
    expect(moodOf({ field: 'text', pin: false, oops: false })).toBe('watch');
    expect(moodOf({ field: null, pin: false, oops: false })).toBe('idle');
  });

  it('só tampa os olhos quando esconde a senha', () => {
    expect(poseFor('hide').cover).toBe(1);
    expect(poseFor('peek').peek).toBe(1);
    expect(poseFor('watch').cover).toBe(0);
    expect(poseFor('oops').smile).toBeLessThan(0);
  });
});

describe('Spring', () => {
  it('chega ao alvo passando um pouco do ponto, e para', () => {
    const s = new Spring(0, 1);
    let max = 0;
    for (let i = 0; i < 240; i++) max = Math.max(max, s.step(1 / 60));
    expect(max).toBeGreaterThan(1); // passou do ponto (é o que dá vida)
    expect(s.x).toBeCloseTo(1, 3);
    expect(s.still).toBe(true);
  });

  it('não explode quando a aba volta do fundo com um passo enorme', () => {
    const s = new Spring(0, 1);
    s.step(30);
    expect(Number.isFinite(s.x)).toBe(true);
    expect(Math.abs(s.x)).toBeLessThan(3);
  });

  it('snap vai direto e kick empurra', () => {
    const s = new Spring(0, 5);
    s.snap();
    expect(s.x).toBe(5);
    expect(s.still).toBe(true);
    s.kick(3);
    expect(s.still).toBe(false);
  });
});

describe('layoutFor', () => {
  const phone = { w: 390, h: 844 };
  const card = (y: number, h = 420) => ({ x: 16, y, w: 358, h });

  it('celular: Touco segura a borda de cima e a cloche fica na quina', () => {
    const l = layoutFor(phone, card(300), 'stack');
    expect(l.kind).toBe('stack');
    expect(l.grip).toBe(true);
    expect(l.chef).not.toBeNull();
    expect(l.chef!.y).toBeGreaterThan(300); // a base fica atrás do cartão
    expect(l.cloche!.x).toBeGreaterThan(l.chef!.x);
    expect(l.counter).toBeNull();
  });

  it('celular baixinho (PIN): sem espaço em cima, o Touco some e fica a cloche', () => {
    const l = layoutFor({ w: 320, h: 568 }, { x: 16, y: 64, w: 288, h: 540 }, 'stack');
    expect(l.chef).toBeNull();
    expect(l.grip).toBe(false);
    expect(l.cloche).not.toBeNull();
  });

  it('o Touco encolhe para não cobrir a frase de cima', () => {
    const free = layoutFor(phone, card(360), 'stack');
    const under = layoutFor(phone, card(360), 'stack', 200);
    expect(under.chef!.size).toBeLessThan(free.chef!.size);
    // ~96% do tamanho aparece acima da borda: cabe entre a frase e o cartão.
    expect(360 - under.chef!.size * 0.96).toBeGreaterThanOrEqual(200);
    expect(layoutFor(phone, card(360), 'stack', 300).chef).toBeNull();
  });

  it('hambúrguer e batata só aparecem com espaço embaixo do cartão', () => {
    expect(layoutFor(phone, card(300, 420), 'stack').fries).not.toBeNull();
    expect(layoutFor(phone, card(300, 540), 'stack').fries).toBeNull();
  });

  it('computador: todos no balcão, à direita do cartão', () => {
    const c = { x: 110, y: 200, w: 440, h: 420 };
    const l = layoutFor({ w: 1440, h: 900 }, c, 'side');
    expect(l.counter).not.toBeNull();
    expect(l.grip).toBe(false);
    for (const s of [l.chef!, l.cloche!, l.burger!, l.fries!]) {
      expect(s.x - s.size * 0.5).toBeGreaterThan(c.x + c.w);
      expect(s.y).toBeGreaterThanOrEqual(l.counter!.y);
    }
  });

  it('cardápio: só o Touco, à direita do cartão, se houver espaço em cima', () => {
    const l = layoutFor(phone, card(220), 'menu');
    expect(l.chef!.x).toBeGreaterThan(16 + 358 / 2);
    expect(l.cloche).toBeNull();
    expect(layoutFor(phone, card(40), 'menu').chef).toBeNull();
  });
});

describe('splitPitch', () => {
  it('quebra antes de uma palavra pequena', () => {
    expect(splitPitch('Mesas e pedidos na palma da mão')).toEqual([
      'Mesas e pedidos',
      'na palma da mão',
    ]);
    expect(splitPitch('Seu restaurante num lugar só')).toEqual(['Seu restaurante', 'num lugar só']);
  });

  it('frase curta fica numa linha só', () => {
    expect(splitPitch('  Bem-vindo  ')).toEqual(['Bem-vindo', '']);
    expect(splitPitch('Bateu a')).toEqual(['Bateu a', '']);
  });

  it('sem palavra pequena, divide no meio', () => {
    expect(splitPitch('Pizza artesanal forno lenha')).toEqual(['Pizza artesanal', 'forno lenha']);
  });
});
