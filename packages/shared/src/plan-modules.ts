/**
 * Partes do sistema que entram ou não na assinatura (0.339, pedido do David: "quero selecionar
 * quais partes do sistema vou liberar, quadrados no Super Admin, e que atualize na landing page").
 *
 * O Super Admin › Preço liga e desliga cada parte do valor único. O plano guarda só as desligadas
 * (`plans.modules_off`), então parte nova nasce ligada para todo mundo. Nota fiscal, WhatsApp e
 * domínio próprio continuam nas colunas antigas (`feature_*`), mas aparecem como quadrados iguais
 * aos outros. Sem assinatura viva nada fica desligado (como os limites de `plans.ts`).
 *
 * `landing` é o cartão da parte na landing page (seção "Tudo o que o restaurante usa"): ligar o
 * quadrado no Super Admin libera a parte para os restaurantes e já põe esse texto no site (0.342,
 * pedido do David: "quando tiver um item da assinatura flagrado já venha com um texto na landing
 * page e libere para o meu cliente").
 *
 * Parte nova: entrada aqui (com `paths` das telas do app e o `landing`), `@PlanModule('<chave>')`
 * nos controladores dela na API, o ícone em `PART_ICONS` do `SiteApp.tsx` e no `MODULE_ICON` do
 * `PlansPage.tsx` e, se o cardápio do cliente usa, a regra em `storeModuleRules`.
 */
export const PLAN_MODULES = [
  {
    key: 'store',
    label: 'Cardápio online',
    hint: 'Pedidos pelo celular, QR Code da mesa e app do cliente',
    site: 'Cardápio online e pedidos pelo celular',
    landing: {
      title: 'Cardápio online e QR Code',
      text: 'Loja com a sua marca: o cliente pede pelo celular, em casa ou na mesa, e paga pelo Pix.',
    },
    paths: ['loja-online'],
  },
  {
    key: 'delivery',
    label: 'Entregas',
    hint: 'Áreas e taxas, despacho e app do entregador',
    site: 'Delivery com rastreio e app do entregador',
    landing: { title: 'Entregas', text: 'Áreas no mapa, app do entregador, rastreio e acerto.' },
    paths: ['entregas'],
  },
  {
    key: 'channels',
    label: 'Aplicativos de delivery',
    hint: 'Pedidos do iFood, 99Food, Keeta, Rappi e aiqfome',
    site: 'Pedidos do iFood e outros aplicativos no mesmo lugar',
    landing: {
      title: 'iFood e outros apps',
      text: 'Pedidos dos aplicativos na mesma fila da cozinha.',
    },
    paths: ['integracoes'],
  },
  {
    key: 'kitchen',
    label: 'Tela da cozinha',
    hint: 'Pedidos na tela da cozinha, com o tempo de preparo',
    site: 'Tela da cozinha',
    landing: {
      title: 'Cozinha sem papel',
      text: 'Fila por setor, tempo de cada pedido e aviso de atraso.',
    },
    paths: ['cozinha'],
  },
  {
    key: 'stock',
    label: 'Estoque',
    hint: 'Insumos, fichas técnicas, compras e inventário',
    site: 'Estoque e ficha técnica',
    landing: {
      title: 'Estoque e ficha técnica',
      text: 'Custo médio, baixa na venda e quantos dias cada item dura.',
    },
    paths: ['estoque'],
  },
  {
    key: 'finance',
    label: 'Financeiro',
    hint: 'Contas a pagar e receber, conciliação e DRE',
    site: 'Financeiro com conciliação e DRE',
    landing: {
      title: 'Financeiro',
      text: 'Contas, conciliação bancária, DRE e o repasse das maquininhas.',
    },
    paths: ['financeiro'],
  },
  {
    key: 'reports',
    label: 'Relatórios',
    hint: 'Vendas, produtos, equipe e perdas',
    site: 'Relatórios de vendas',
    landing: {
      title: 'Relatórios',
      text: 'Vendas, perdas, cardápio e equipe, com exportação para Excel.',
    },
    paths: ['relatorios'],
  },
  {
    key: 'reservations',
    label: 'Reservas',
    hint: 'Calendário de reservas, pelo sistema e pelo cardápio',
    site: 'Reservas de mesa',
    landing: {
      title: 'Reservas',
      text: 'Calendário de dia, semana e mês, com arrastar para remarcar.',
    },
    paths: ['reservas'],
  },
  {
    key: 'loyalty',
    label: 'Fidelidade e cupons',
    hint: 'Pontos, níveis, recompensas, cupons e indique um amigo',
    site: 'Fidelidade com pontos e cupons',
    landing: {
      title: 'Fidelidade e cupons',
      text: 'Pontos, níveis, recompensas e cupons para o cliente voltar.',
    },
    paths: [],
  },
  {
    key: 'fiscal',
    label: 'Nota fiscal',
    hint: 'NFC-e e NF-e emitidas pelo sistema',
    site: 'Nota fiscal (NFC-e e NF-e)',
    landing: { title: 'Nota fiscal', text: 'NFC-e direto do caixa, sem outro programa.' },
    paths: ['fiscal'],
  },
  {
    key: 'whatsapp',
    label: 'WhatsApp',
    hint: 'Avisos do pedido, conversas e cardápio pelo WhatsApp',
    site: 'WhatsApp com avisos e cardápio',
    landing: {
      title: 'WhatsApp',
      text: 'Avisos do pedido, conversas e o cardápio direto no WhatsApp.',
    },
    paths: ['whatsapp'],
  },
  {
    key: 'ai',
    label: 'Assistente de IA',
    hint: 'Atendimento com IA no WhatsApp e a IA da equipe',
    site: 'Assistente de IA no atendimento',
    landing: {
      title: 'Atendimento com IA',
      text: 'Responde no WhatsApp, mostra o cardápio e faz reservas sozinho.',
    },
    paths: ['assistente-ia'],
  },
  {
    key: 'custom_domain',
    label: 'Domínio próprio',
    hint: 'O sistema e o cardápio no endereço do restaurante',
    site: 'Domínio próprio',
    landing: {
      title: 'Domínio próprio',
      text: 'O cardápio e o sistema no endereço do seu restaurante.',
    },
    paths: [],
  },
] as const;

export type PlanModule = (typeof PLAN_MODULES)[number]['key'];
export const PLAN_MODULE_KEYS: readonly PlanModule[] = PLAN_MODULES.map((m) => m.key);

/** O que vem sempre (a base do sistema): quadrados travados no Super Admin. */
export const CORE_MODULES = [
  { label: 'PDV, pedidos e caixa', hint: 'Vender, receber, abrir e fechar o caixa' },
  { label: 'Salão e garçom', hint: 'Mesas, comandas e o app do garçom' },
  { label: 'Cardápio', hint: 'Itens, complementos, famílias e cardápios' },
  { label: 'Clientes e equipe', hint: 'Cadastro de clientes, pessoas e permissões' },
  { label: 'Impressão', hint: 'Impressoras, comandas e cupons' },
  { label: 'Suporte', hint: 'Conversa com o Comandou e chamados' },
] as const;

/** Partes que continuam nas colunas antigas do plano. */
const FEATURE_COLUMNS = {
  fiscal: 'featureFiscal',
  whatsapp: 'featureWhatsapp',
  custom_domain: 'featureCustomDomain',
} as const;
type FeatureModule = keyof typeof FEATURE_COLUMNS;

export function isPlanModule(v: unknown): v is PlanModule {
  return typeof v === 'string' && (PLAN_MODULE_KEYS as readonly string[]).includes(v);
}

export interface PlanModuleSource {
  modulesOff?: readonly string[] | null;
  featureFiscal?: boolean;
  featureWhatsapp?: boolean;
  featureCustomDomain?: boolean;
}

/** Partes desligadas de um plano (as da lista nova + as colunas antigas), na ordem da lista. */
export function modulesOffOf(p: PlanModuleSource): PlanModule[] {
  const off = new Set((p.modulesOff ?? []).filter(isPlanModule));
  for (const [key, col] of Object.entries(FEATURE_COLUMNS) as [FeatureModule, string][]) {
    const v = (p as Record<string, unknown>)[col];
    if (v === false) off.add(key);
    else if (v === true) off.delete(key);
  }
  return PLAN_MODULE_KEYS.filter((k) => off.has(k));
}

/**
 * O contrário, para gravar: das partes desligadas, as que vão para `modules_off` (sem as das
 * colunas antigas) e o valor de cada coluna antiga.
 */
export function splitModulesOff(off: readonly string[]): {
  modulesOff: PlanModule[];
  featureFiscal: boolean;
  featureWhatsapp: boolean;
  featureCustomDomain: boolean;
} {
  const set = new Set(off.filter(isPlanModule));
  return {
    modulesOff: PLAN_MODULE_KEYS.filter((k) => set.has(k) && !(k in FEATURE_COLUMNS)),
    featureFiscal: !set.has('fiscal'),
    featureWhatsapp: !set.has('whatsapp'),
    featureCustomDomain: !set.has('custom_domain'),
  };
}

/** A parte da tela (primeiro pedaço do caminho, ex.: "estoque") está desligada? */
export function pathModuleOff(path: string, off: readonly string[]): PlanModule | null {
  const root = path.replace(/^\/+/, '').split(/[/?#]/)[0] ?? '';
  if (!root) return null;
  const m = PLAN_MODULES.find((x) => (x.paths as readonly string[]).includes(root));
  return m && off.includes(m.key) ? m.key : null;
}

export function planModuleLabel(key: PlanModule): string {
  return PLAN_MODULES.find((m) => m.key === key)?.label ?? key;
}

/** Cartões da landing page: só as partes ligadas, na ordem da lista. */
export function landingModules(
  off: readonly string[],
): { key: PlanModule; title: string; text: string }[] {
  return PLAN_MODULES.filter((m) => !off.includes(m.key)).map((m) => ({
    key: m.key,
    ...m.landing,
  }));
}

/** Itens da página de preços: só as partes ligadas, na ordem da lista. */
export function siteModuleList(off: readonly string[]): string[] {
  return PLAN_MODULES.filter((m) => !off.includes(m.key)).map((m) => m.site);
}
