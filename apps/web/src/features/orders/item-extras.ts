import { toCents } from '@comandou/shared';

/** Como cada complemento do item aparece no pedido. */
export type ExtraKind = 'add' | 'remove' | 'pick';

export interface ItemExtra {
  key: string;
  kind: ExtraKind;
  label: string;
  /** Valor a mais por unidade (só no que foi acrescentado e tem preço). */
  price?: string;
}

/** "Sem cebola", "Tirar o picles", "Retirar tomate", "S/ maionese". */
const REMOVE = /^(sem|tirar|retirar|remover|s\/)\b/i;

/**
 * O que o item leva a mais, o que tira e o que foi escolhido (0.322, pedido do David: "nos itens
 * do pedido, as informações do item caso eu coloque algo a mais ou retire algo").
 *
 * - Complemento com preço → acrescentado ("+ Bacon extra R$ 6,00").
 * - Nome que começa com "Sem", "Tirar", "Retirar"… → retirado.
 * - O resto (ponto da carne, sabor) → escolha.
 * - Pedido de aplicativo: complemento sem vínculo com o cardápio chega na observação como
 *   "+ Bacon, Ovo" (external-orders.service); vira acrescentado também, e o resto é a observação.
 */
export function itemExtras(item: {
  options: { id: string; name: string; priceDelta: string }[];
  notes?: string | null;
}): { extras: ItemExtra[]; note: string | null } {
  const extras: ItemExtra[] = item.options.map((o) => {
    const name = o.name.trim();
    const kind: ExtraKind = REMOVE.test(name)
      ? 'remove'
      : toCents(o.priceDelta) > 0
        ? 'add'
        : 'pick';
    return {
      key: o.id,
      kind,
      label: name,
      ...(kind === 'add' ? { price: o.priceDelta } : {}),
    };
  });
  const rest: string[] = [];
  for (const part of (item.notes ?? '').split(' · ')) {
    const t = part.trim();
    if (!t) continue;
    if (t.startsWith('+ ')) {
      t.slice(2)
        .split(', ')
        .map((x) => x.trim())
        .filter(Boolean)
        .forEach((label, i) =>
          extras.push({
            key: `n${extras.length}-${i}`,
            kind: REMOVE.test(label) ? 'remove' : 'add',
            label,
          }),
        );
    } else rest.push(t);
  }
  // As escolhas (ponto, sabor) primeiro, depois o que vai a mais e por fim o que sai.
  const order: Record<ExtraKind, number> = { pick: 0, add: 1, remove: 2 };
  extras.sort((a, b) => order[a.kind] - order[b.kind]);
  return { extras, note: rest.length ? rest.join(' · ') : null };
}
