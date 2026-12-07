import { validateTenantSlug } from '@comandou/shared';

/** Textos do site público (comandou.com). Tudo aqui descreve o que o sistema já faz hoje. */

/**
 * A base do sistema na grade "Tudo o que o restaurante usa" (vem sempre). As partes da assinatura
 * entram depois, com o texto do `landing` de `PLAN_MODULES` (shared), só as ligadas no Super Admin.
 * O ícone fica em SiteApp.tsx.
 */
export interface Module {
  key: string;
  title: string;
  text: string;
}
export const MODULES: Module[] = [
  { key: 'pdv', title: 'PDV', text: 'Balcão, mesa, retirada e delivery numa tela, com atalhos.' },
  {
    key: 'salao',
    title: 'Salão e garçom',
    text: 'Mapa das mesas, comandas e o garçom lançando pelo celular.',
  },
  {
    key: 'caixa',
    title: 'Caixa',
    text: 'Abertura, sangria, troco e fechamento que bate com a gaveta.',
  },
  {
    key: 'equipe',
    title: 'Equipe e pagamentos',
    text: 'Acesso por função, dias trabalhados, comissão e salário.',
  },
  {
    key: 'impressao',
    title: 'Impressão',
    text: 'App para Windows que acha a impressora sozinho, até sem driver.',
  },
];

export const SITE_FAQ: { q: string; a: string }[] = [
  {
    q: 'O que acontece depois dos dias de teste?',
    a: 'Fechou com a gente, tudo continua no ar. Não fechou, o restaurante sai do ar sozinho e nada é cobrado.',
  },
  {
    q: 'Preciso de cartão para testar?',
    a: 'Não. Só o nome do restaurante, o seu nome e um e-mail.',
  },
  {
    q: 'Como o meu cardápio entra?',
    a: 'Pelo link do seu site, pelo PDF ou por fotos. A inteligência artificial lê tudo e você confere antes de publicar.',
  },
  {
    q: 'E se a internet cair?',
    a: 'O caixa continua vendendo e tudo sobe sozinho quando a conexão volta.',
  },
  {
    q: 'Recebe os pedidos do iFood e dos outros aplicativos?',
    a: 'Sim. Você liga a loja do iFood, 99Food, Keeta, Rappi ou aiqfome e os pedidos entram direto na cozinha do Comandou. Outros aplicativos que usam o padrão Open Delivery também funcionam.',
  },
  {
    q: 'Emite nota fiscal?',
    a: 'Sim, NFC-e direto do caixa. A emissão das notas é cobrada à parte.',
  },
];

/**
 * Aplicativos de delivery ligados ao Comandou (seção Aplicativos do site). `id` é o canal do sistema
 * (o mesmo do `AppLogo`, que desenha o logo oficial de cada um).
 */
export const DELIVERY_APPS: { id: string; name: string }[] = [
  { id: 'ifood', name: 'iFood' },
  { id: '99food', name: '99Food' },
  { id: 'keeta', name: 'Keeta' },
  { id: 'rappi', name: 'Rappi' },
  { id: 'aiqfome', name: 'aiqfome' },
  { id: 'opendelivery', name: 'Open Delivery' },
];

/** O que dá para fazer com os pedidos dos aplicativos sem abrir o portal de cada um. */
export const APP_FEATURES: { title: string; text: string }[] = [
  { title: 'Uma fila só', text: 'Salão, balcão, cardápio online e aplicativos na mesma cozinha.' },
  {
    title: 'Aceite, pronto e cancelamento',
    text: 'Você responde ao aplicativo daqui, com o motivo que ele pede.',
  },
  { title: 'Entregador na tela', text: 'Quem vai buscar e quando chega, sem abrir o portal.' },
  {
    title: 'Loja e cardápio em dia',
    text: 'Fechou a loja no Comandou, pausa nos aplicativos. Acabou no estoque, sai do iFood.',
  },
  {
    title: 'Repasse conferido',
    text: 'O que o aplicativo paga e a taxa que fica entram no financeiro.',
  },
];

/**
 * Pedidos de exemplo que chegam na fila da seção Aplicativos, um de cada vez, em roda (0.357): um
 * de cada aplicativo, com o cliente, os itens e o valor. A fila mostra o aplicativo pelo logo.
 */
export interface AppOrder {
  app: string;
  n: string;
  who: string;
  items: string;
  total: string;
  /** Entrega ou retirada (o que aparece embaixo do nome). */
  kind: 'Entrega' | 'Retirada';
}
export const APP_ORDERS: AppOrder[] = [
  {
    app: 'ifood',
    n: '7421',
    who: 'Isadora Q.',
    items: '2× Smash duplo, Batata',
    total: '71,80',
    kind: 'Entrega',
  },
  {
    app: '99food',
    n: '3108',
    who: 'Bruno M.',
    items: 'Fumaça (o da casa)',
    total: '38,90',
    kind: 'Entrega',
  },
  {
    app: 'keeta',
    n: '5530',
    who: 'Lívia S.',
    items: 'Combo Fumaça, Limonada',
    total: '54,90',
    kind: 'Retirada',
  },
  {
    app: 'rappi',
    n: '9914',
    who: 'Caio R.',
    items: '3× Smash duplo',
    total: '98,70',
    kind: 'Entrega',
  },
  {
    app: 'aiqfome',
    n: '2276',
    who: 'Elisa F.',
    items: 'Batata frita, Milkshake',
    total: '41,00',
    kind: 'Entrega',
  },
  {
    app: 'opendelivery',
    n: '0815',
    who: 'Rafa T.',
    items: 'Bacon lover, Coca 600',
    total: '47,40',
    kind: 'Retirada',
  },
  {
    app: 'ifood',
    n: '7422',
    who: 'Marcos P.',
    items: 'Smash simples, Onion rings',
    total: '44,90',
    kind: 'Entrega',
  },
  {
    app: 'keeta',
    n: '5531',
    who: 'Bia L.',
    items: '2× Combo Fumaça',
    total: '109,80',
    kind: 'Entrega',
  },
];

/** Item escrito pela pessoa ("X-Burger 28,90"): nome e, quando veio, o preço. */
export interface MockItem {
  name: string;
  price?: string;
}

/** "X-Burger 28,90" por linha vira item com preço (conversa de criar sem IA, `/criar`). */
export function parseItems(text: string, max = 6): MockItem[] {
  return text
    .split(/\n|;/)
    .map((l) => l.trim())
    .filter((l) => l.length > 1)
    .slice(0, max)
    .map((l) => {
      const m = /^(.*?)[\s\-–:=.]*(?:R\$\s*)?(\d{1,4}(?:[.,]\d{1,2})?)\s*(?:reais)?$/i.exec(l);
      if (!m || !m[1]!.trim()) return { name: l.slice(0, 40) };
      const [int, dec = ''] = m[2]!.replace('.', ',').split(',');
      return { name: m[1]!.trim().slice(0, 40), price: `${int},${dec.padEnd(2, '0')}` };
    });
}

/** Parece um endereço de site? (aceita sem https://) */
export function looksLikeUrl(v: string): boolean {
  return /^(https?:\/\/)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(v.trim());
}

/**
 * Prévia do endereço do restaurante enquanto a pessoa digita o nome: a mesma regra da API
 * (`trialSlug` em apps/api/src/platform/site/site-util.ts). Se o endereço já tiver dono, a API
 * acrescenta um número e a tela final mostra o certo.
 */
export function slugPreview(name: string): string {
  let s = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30)
    .replace(/-+$/, '');
  if (!s) return '';
  if (s.length < 3) s = `restaurante-${s}`.replace(/-+$/, '');
  if (!validateTenantSlug(s).ok) s = `meu-${s}`.slice(0, 34).replace(/-+$/, '');
  return s;
}
