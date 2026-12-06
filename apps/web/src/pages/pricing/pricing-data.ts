import { modulesOffOf, siteModuleList } from '@comandou/shared';

/**
 * Textos dos planos usados na página pública /precos e nos cartões da tela Assinatura. Tudo que
 * muda por plano vem do Super Admin → Preço; aqui fica só o que vale para todos.
 */
export interface PublicPlan {
  id: string;
  name: string;
  priceMonthly: string;
  trialDays?: number;
  maxUsers: number | null;
  maxProducts: number | null;
  maxOrdersMonth: number | null;
  featureFiscal: boolean;
  featureWhatsapp: boolean;
  featureCustomDomain: boolean;
  /** Partes do sistema fora do valor único (Super Admin › Preço); as outras aparecem na lista. */
  modulesOff?: string[];
  tagline?: string;
  /** Destaques antigos (saíram da tela na 0.342): a lista não os usa mais. */
  highlights?: string[];
  featured?: boolean;
}

/**
 * A base do sistema, que vem sempre (os quadrados travados do Super Admin › Preço). As partes
 * que o Super Admin liga ou desliga saem de `siteModuleList` (`plan-modules.ts`).
 */
export const INCLUDED_IN_ALL = ['PDV e caixa', 'Mesas, comandas e app do garçom'];
const SUPPORT_LINE = 'Suporte pelo chat';

/** Tudo o que o valor único tem: a base, as partes ligadas no Super Admin e o suporte. */
export function includedList(p: Pick<PublicPlan, 'modulesOff'> | null): string[] {
  return [...INCLUDED_IN_ALL, ...siteModuleList(p?.modulesOff ?? []), SUPPORT_LINE];
}

export const PRICING_FAQ: { q: string; a: string }[] = [
  {
    q: 'O preço muda com o tamanho do restaurante?',
    a: 'Não. É um valor único por mês, com tudo do sistema, para qualquer número de pessoas na equipe, produtos e pedidos. Não tem plano maior nem cobrança por usuário.',
  },
  {
    q: 'Como funciona o teste grátis?',
    a: 'Você usa o sistema completo durante os dias de teste, sem cartão. Quando o teste vence, a mensalidade é o valor único, e a primeira fatura chega no seu e-mail alguns dias antes.',
  },
  {
    q: 'Como eu pago?',
    a: 'Por Pix, boleto ou cartão de crédito. No cartão, a mensalidade sai sozinha no vencimento e você não precisa lembrar. No Pix, a fatura chega alguns dias antes no e-mail e aparece na tela Assinatura.',
  },
  {
    q: 'Tem fidelidade?',
    a: 'O contrato é anual, mas a mensalidade é paga mês a mês. Fale com a gente se precisar parar.',
  },
  {
    q: 'E se eu atrasar?',
    a: 'Depois do vencimento, o sistema entra em modo só leitura: dá para consultar tudo e pagar, mas não lançar vendas. Pagou, libera na hora. Nenhum dado é apagado.',
  },
];

/** O plano do valor único: o destacado, senão o primeiro que a API mandar. */
export function singlePlan<T extends { featured?: boolean }>(plans: T[]): T | null {
  return plans.find((p) => p.featured) ?? plans[0] ?? null;
}

/**
 * Lista do valor único: sem limites e o que o sistema tem, só com as partes ligadas (Super Admin ›
 * Preço). Os destaques escritos à mão saíram na 0.342 (pedido do David): a lista segue sozinha
 * os quadrados. Plano de uma API antiga (sem `modulesOff`) sai pelas colunas de nota fiscal,
 * WhatsApp e domínio.
 */
export function singlePlanList(p: PublicPlan): string[] {
  const all = [
    'Sem limite de equipe, produtos e pedidos',
    ...includedList({ modulesOff: modulesOffOf(p) }),
  ];
  return [...new Set(all)];
}

/** Link do botão "Falar com a gente": WhatsApp (número), e-mail ou endereço. */
export function contactHref(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  if (/^https?:\/\//i.test(v)) return v;
  if (v.includes('@')) return `mailto:${v}`;
  const digits = v.replace(/\D/g, '');
  if (digits.length >= 10) return `https://wa.me/${digits.length <= 11 ? `55${digits}` : digits}`;
  return null;
}
