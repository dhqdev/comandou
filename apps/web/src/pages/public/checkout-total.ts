/**
 * Taxa de entrega e textos do total na sacola. Loja com áreas no mapa só sabe a taxa depois do
 * ponto no endereço: até lá ela aparece como "a calcular" e não entra na soma. Antes a taxa fixa
 * da loja entrava escondida no total enquanto a linha da entrega dizia "a calcular".
 */
import { fromCents, toCents } from '@comandou/shared';
import { brl } from '../../lib/money';

export interface FeeNow {
  cents: number;
  /** Ainda não dá para saber a taxa: falta o ponto do endereço no mapa. */
  pending: boolean;
}

export const NO_FEE: FeeNow = { cents: 0, pending: false };

export function feeNow(o: {
  delivery: boolean;
  /** A loja cobra por área no mapa. */
  zones: boolean;
  /** Taxa única da loja (sem áreas). */
  fixedFee: string;
  /** Taxa da área do endereço; null enquanto o ponto não caiu numa área. */
  zoneFee: string | null;
}): FeeNow {
  if (!o.delivery) return NO_FEE;
  if (!o.zones) return { cents: toCents(o.fixedFee), pending: false };
  return o.zoneFee === null
    ? { cents: 0, pending: true }
    : { cents: toCents(o.zoneFee), pending: false };
}

export const feeLabel = (f: FeeNow) =>
  f.pending ? 'a calcular' : f.cents > 0 ? brl(fromCents(f.cents)) : 'Grátis';

export const totalLabel = (f: FeeNow) => (f.pending ? 'Total sem a entrega' : 'Total');

/** O total na etapa da entrega, onde a conta inteira ainda não aparece: já diz a taxa. */
export const totalWithFee = (f: FeeNow, delivery: boolean) =>
  !delivery || f.pending
    ? totalLabel(delivery ? f : NO_FEE)
    : f.cents > 0
      ? `Total com a entrega (${feeLabel(f)})`
      : 'Total com entrega grátis';

/** Valor no botão de enviar: com a taxa em aberto, diz que ela ainda soma. */
export const totalText = (cents: number, f: FeeNow) =>
  `${brl(fromCents(cents))}${f.pending ? ' + entrega' : ''}`;
