import type { PublicBanner, PublicMenu } from './store';

/**
 * Regras do Início no estilo de app (0.289, fase 1 do cardápio social), sem React: o que o
 * Início mostra em cada jeito e para onde vai o cardápio. Testadas em `social-home.test.ts`.
 */

/** Jeito do Início: quem vem ao restaurante (Salão) ou quem pede em casa (Delivery). */
export type HomeMode = 'salao' | 'delivery';

/** O Início novo vale só no cardápio online com a opção ligada (na mesa, o cardápio abre direto). */
export const socialHomeOn = (menu: Pick<PublicMenu, 'appearance' | 'table'>) =>
  !!menu.appearance.socialHome && !menu.table;

/** Onde mora o cardápio: com o Início novo ele vira `/pedir/cardapio`. */
export const menuPathOf = (menu: Pick<PublicMenu, 'appearance' | 'table'>) =>
  socialHomeOn(menu) ? '/pedir/cardapio' : '/pedir';

/** Caminho que é o cardápio (para as telas de escolher produto: sacola ao lado, pílula). */
export const isMenuPath = (pathname: string, social: boolean) =>
  social ? /^\/pedir\/cardapio\/?$/.test(pathname) : /^\/pedir\/?$/.test(pathname);

/**
 * Jeitos que a loja tem: Salão com mesas ou reservas, Delivery com entrega ou retirada. Um só:
 * o Início não mostra a troca.
 */
export function homeModes(
  menu: Pick<PublicMenu, 'store'>,
  opts: { reservations: boolean },
): HomeMode[] {
  const salao = !!menu.store.tables || opts.reservations;
  const delivery = menu.store.acceptsDelivery || menu.store.acceptsPickup;
  return [...(salao ? (['salao'] as const) : []), ...(delivery ? (['delivery'] as const) : [])];
}

/** Jeito que abre: o escolhido antes (se a loja ainda tem), senão Delivery, senão Salão. */
export function startMode(modes: HomeMode[], saved: string | null): HomeMode {
  if (saved && (modes as string[]).includes(saved)) return saved as HomeMode;
  return modes.includes('delivery') ? 'delivery' : (modes[0] ?? 'delivery');
}

/** Banners do jeito escolhido (os de "todos" aparecem nos dois). */
export const bannersFor = (banners: PublicBanner[], mode: HomeMode) =>
  banners.filter((b) => !b.audience || b.audience === 'all' || b.audience === mode);

/** "Bom dia", "Boa tarde" ou "Boa noite" pela hora do aparelho. */
export function greeting(hour: number) {
  if (hour >= 5 && hour < 12) return 'Bom dia';
  if (hour >= 12 && hour < 18) return 'Boa tarde';
  return 'Boa noite';
}
