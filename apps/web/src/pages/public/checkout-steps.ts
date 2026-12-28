/**
 * Etapas da sacola (0.390): itens → entrega → pagamento.
 *
 * No celular a finalização são duas telas curtas ("Entrega" e "Pagamento"); no tablet, no notebook
 * e na mesa ela continua numa página só. A etapa mora na entrada do histórico: o "voltar" do
 * celular volta uma etapa, em vez de sair da sacola.
 */
export interface CartNav {
  /** Já passou da lista de itens. */
  checkout?: boolean;
  /** Segunda etapa do celular (a primeira é a entrega). */
  part?: 'pay';
  /** Quantas etapas esta tela pôs no histórico (para sair de todas de uma vez no fim). */
  depth?: number;
}

/** O que a sacola mostra: os itens, uma das etapas do celular ou a página inteira (`all`). */
export type CartView = 'cart' | 'deliver' | 'pay' | 'all';

export function cartView(
  nav: CartNav | null,
  o: {
    /** Item para tirar ou escolher de novo: só dá para resolver na lista. */
    toFix: boolean;
    /** Duas etapas (celular, fora da mesa). */
    split: boolean;
    /** Nome, WhatsApp e endereço já preenchidos: sem eles não há pagamento. */
    delivered: boolean;
  },
): CartView {
  if (!nav?.checkout || o.toFix) return 'cart';
  if (!o.split) return 'all';
  return nav.part === 'pay' && o.delivered ? 'pay' : 'deliver';
}

const depthOf = (nav: CartNav | null) => nav?.depth ?? 0;

/** Entrada do histórico da próxima etapa. */
export const nextNav = (nav: CartNav | null, view: CartView): CartNav => ({
  checkout: true,
  ...(view === 'deliver' ? { part: 'pay' as const } : {}),
  depth: depthOf(nav) + 1,
});

/** Etapa anterior de quem chegou direto (sem uma entrada nossa no histórico para voltar). */
export const prevNav = (view: CartView): CartNav | null =>
  view === 'pay' ? { checkout: true } : null;

/* ------------------------------------------------------------------ ir entrar na conta e voltar */

/** De onde a pessoa saiu para entrar na conta: `pay` é a etapa do pagamento da finalização. */
export type LoginBack = 'checkout' | 'pay' | 'reserve';

export const backToCart = (b: LoginBack | undefined): b is 'checkout' | 'pay' =>
  b === 'checkout' || b === 'pay';

/** Estado da sacola para quem volta da conta: abre na etapa em que estava. */
export const cartAfterLogin = (b: LoginBack | undefined): CartNav => ({
  checkout: true,
  ...(b === 'pay' ? { part: 'pay' as const } : {}),
});
