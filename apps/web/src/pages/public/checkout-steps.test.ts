import { describe, expect, it } from 'vitest';
import { backToCart, cartAfterLogin, cartView, nextNav, prevNav } from './checkout-steps';

const phone = { toFix: false, split: true, delivered: true };

describe('Etapas da sacola', () => {
  it('no celular vai dos itens para a entrega e da entrega para o pagamento', () => {
    expect(cartView(null, phone)).toBe('cart');
    const deliver = nextNav(null, 'cart');
    expect(cartView(deliver, phone)).toBe('deliver');
    const pay = nextNav(deliver, 'deliver');
    expect(cartView(pay, phone)).toBe('pay');
    expect(pay.depth).toBe(2);
  });
  it('tablet, notebook e mesa: uma página só', () => {
    expect(cartView({ checkout: true }, { ...phone, split: false })).toBe('all');
    expect(cartView({ checkout: true, part: 'pay' }, { ...phone, split: false })).toBe('all');
  });
  it('sem nome ou endereço não abre o pagamento; item para acertar volta para a lista', () => {
    expect(cartView({ checkout: true, part: 'pay' }, { ...phone, delivered: false })).toBe(
      'deliver',
    );
    expect(cartView({ checkout: true, part: 'pay' }, { ...phone, toFix: true })).toBe('cart');
  });
  it('voltar de quem chegou direto cai na etapa de antes', () => {
    expect(prevNav('pay')).toEqual({ checkout: true });
    expect(prevNav('deliver')).toBeNull();
    expect(prevNav('all')).toBeNull();
  });
  it('quem saiu para entrar na conta volta para onde estava', () => {
    expect(cartAfterLogin('pay')).toEqual({ checkout: true, part: 'pay' });
    expect(cartAfterLogin('checkout')).toEqual({ checkout: true });
    expect(backToCart('pay')).toBe(true);
    expect(backToCart('reserve')).toBe(false);
    expect(backToCart(undefined)).toBe(false);
  });
});
