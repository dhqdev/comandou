import { describe, expect, it } from 'vitest';
import { isVisitorPath } from './visitor';

describe('isVisitorPath', () => {
  it('cardápio, pedido, rastreio, mesa e preços são de quem não é da equipe', () => {
    for (const p of ['/pedir', '/pedir/cardapio', '/pedido/x', '/rastreio/x', '/mesa/1', '/precos'])
      expect(isVisitorPath(p), p).toBe(true);
    expect(isVisitorPath('/pre%C3%A7os')).toBe(true);
  });

  it('o sistema da equipe, inclusive o link do entregador, guarda o app para abrir sem internet', () => {
    for (const p of ['/', '/pedidos', '/mesas', '/garcom/mesas', '/cozinha', '/entregador/abc'])
      expect(isVisitorPath(p), p).toBe(false);
    expect(isVisitorPath('/%E0%A4%A')).toBe(false);
  });
});
