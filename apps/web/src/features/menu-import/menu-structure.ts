import {
  planMenuStructure,
  type FiscalGuess,
  type MenuStructure,
  type PlannedGroup,
  type StructureItem,
} from '@comandou/shared';
import { api, type Category, type Product } from '../../lib/api';
import { planModuleOn } from '../../lib/plan-modules';

/**
 * O resto do cardápio além dos itens (0.360): famílias, grupos de complementos e os dados
 * fiscais, pelas regras de `planMenuStructure` (shared). Usado pela importação com IA, pela
 * criação pelo site e pelo botão "Organizar o cardápio" (itens já cadastrados).
 */

export interface StructureSummary {
  families: number;
  groups: number;
  fiscal: number;
  /** Itens das categorias de adicionais que viraram opção de complemento. */
  options: number;
}

export const EMPTY_SUMMARY: StructureSummary = { families: 0, groups: 0, fiscal: 0, options: 0 };

const key = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

interface Family {
  id: string;
  name: string;
}
interface GroupRow {
  id: string;
  name: string;
}
interface GroupLink {
  productId: string;
  groupId: string;
}
interface FiscalRuleRow {
  id: string;
  name: string;
  cfop: string;
  active: boolean;
}

/** Plano do cardápio para os itens dados (chave → item). */
export const planFor = (items: StructureItem[]): MenuStructure => planMenuStructure(items);

/** Famílias pelo nome: aproveita as que já existem e cria as que faltam. */
export async function ensureFamilies(names: string[], created = { n: 0 }) {
  const ids = new Map<string, string>();
  const have = await api<Family[]>('/item-families').catch(() => [] as Family[]);
  for (const f of have) ids.set(key(f.name), f.id);
  for (const name of [...new Set(names)]) {
    if (ids.has(key(name))) continue;
    try {
      const f = await api<Family>('/item-families', { method: 'POST', json: { name } });
      ids.set(key(name), f.id);
      created.n++;
    } catch {
      // família é um extra: o item entra sem
    }
  }
  return ids;
}

/**
 * Padrões fiscais da empresa (cria os sugeridos para o regime se ainda não há nenhum). Devolve o
 * padrão de bebida com ICMS-ST e o de revenda; comida fica no padrão da empresa (null).
 */
export async function fiscalRules(): Promise<Partial<Record<FiscalGuess['kind'], string>>> {
  if (!planModuleOn('fiscal')) return {};
  try {
    const load = () => api<{ rules: FiscalRuleRow[] }>('/fiscal/rules').then((r) => r.rules ?? []);
    let rules = await load();
    if (!rules.length) {
      await api('/fiscal/rules/suggested', { method: 'POST' });
      rules = await load();
    }
    const on = rules.filter((r) => r.active);
    return {
      st: on.find((r) => r.cfop === '5405')?.id,
      resale: on.find((r) => r.cfop === '5102')?.id,
    };
  } catch {
    return {}; // sem permissão do fiscal: o NCM entra do mesmo jeito
  }
}

/** Campos fiscais do item para o cadastro. */
export function fiscalFields(g: FiscalGuess | undefined, rules: Partial<Record<string, string>>) {
  if (!g) return {};
  const rule = g.kind === 'food' ? undefined : rules[g.kind];
  return {
    ncm: g.ncm,
    fiscalUnit: 'UN',
    fiscalOrigin: 0,
    ...(g.cest ? { cest: g.cest } : {}),
    ...(rule ? { fiscalRuleId: rule } : {}),
  };
}

/**
 * Cria os grupos planejados (o que já existe com o mesmo nome é aproveitado) e liga nos itens,
 * somando aos grupos que o item já tinha.
 */
export async function createGroups(
  groups: PlannedGroup[],
  productOf: Map<string, string>,
  created = { n: 0 },
) {
  if (!groups.length) return;
  const have = await api<GroupRow[]>('/option-groups').catch(() => [] as GroupRow[]);
  const byName = new Map(have.map((g) => [key(g.name), g.id]));
  const links = await api<GroupLink[]>('/product-option-groups').catch(() => [] as GroupLink[]);
  const current = new Map<string, string[]>();
  for (const l of links) current.set(l.productId, [...(current.get(l.productId) ?? []), l.groupId]);
  const add = new Map<string, string[]>();
  for (const g of groups) {
    const products = g.keys.map((k) => productOf.get(k)).filter((id): id is string => !!id);
    if (!products.length) continue;
    let id = byName.get(key(g.name));
    if (!id) {
      try {
        const row = await api<GroupRow>('/option-groups', {
          method: 'POST',
          json: {
            name: g.name,
            kind: g.kind,
            charge: 'sum',
            minSelect: g.minSelect,
            maxSelect: g.maxSelect,
            allowRepeat: g.allowRepeat,
            options: g.options.map((o, i) => ({
              name: o.name,
              priceDelta: o.priceDelta,
              position: i,
            })),
          },
        });
        id = row.id;
        byName.set(key(g.name), id);
        created.n++;
      } catch {
        continue;
      }
    }
    for (const p of products) add.set(p, [...(add.get(p) ?? []), id]);
  }
  for (const [productId, ids] of add) {
    const before = current.get(productId) ?? [];
    const all = [...new Set([...before, ...ids])].slice(0, 30);
    if (all.length === before.length) continue;
    await api(`/products/${productId}/option-groups`, {
      method: 'PUT',
      json: { groupIds: all },
    }).catch(() => undefined);
  }
}

/**
 * "Organizar o cardápio": para o que já está cadastrado (ex.: restaurante criado antes da 0.360),
 * põe família e dados fiscais nos itens que não têm, cria Retirar ingredientes e transforma os
 * itens das categorias de adicionais e bordas em complementos (o item sai do cardápio, fica
 * desativado, e volta em Itens se precisar). Pode rodar de novo: o que já existe é aproveitado.
 */
export async function organizeMenu(): Promise<StructureSummary> {
  const [products, categories] = await Promise.all([
    api<Product[]>('/products'),
    api<Category[]>('/categories'),
  ]);
  const catName = new Map(categories.map((c) => [c.id, c.name]));
  const live = products.filter((p) => p.active);
  const items: StructureItem[] = live.map((p) => ({
    key: p.id,
    category: catName.get(p.categoryId) ?? '',
    name: p.name,
    description: p.description,
    price: p.price,
  }));
  const plan = planFor(items);
  const fam = { n: 0 };
  const grp = { n: 0 };
  const familyIds = await ensureFamilies(
    live.filter((p) => !p.familyId && plan.families[p.id]).map((p) => plan.families[p.id]!),
    fam,
  );
  const rules = await fiscalRules();
  let fiscal = 0;
  for (const p of live) {
    if (plan.asOptions.includes(p.id)) continue;
    const patch: Record<string, unknown> = {};
    const f = plan.families[p.id];
    if (!p.familyId && f && familyIds.get(key(f))) patch.familyId = familyIds.get(key(f));
    if (!p.ncm) Object.assign(patch, fiscalFields(plan.fiscal[p.id], rules));
    if (!Object.keys(patch).length) continue;
    try {
      await api(`/products/${p.id}`, { method: 'PATCH', json: patch });
      if (patch.ncm) fiscal++;
    } catch {
      // segue com os outros
    }
  }
  const productOf = new Map(live.map((p) => [p.id, p.id]));
  await createGroups(plan.groups, productOf, grp);
  // Os adicionais agora são complemento: o item solto sai do cardápio (desativado, não apagado).
  let options = 0;
  if (plan.groups.some((g) => g.kind === 'additional'))
    for (const id of plan.asOptions) {
      try {
        await api(`/products/${id}`, { method: 'PATCH', json: { active: false } });
        options++;
      } catch {
        // fica como item
      }
    }
  return { families: fam.n, groups: grp.n, fiscal, options };
}

/** "Criei 2 famílias, 3 grupos de complementos e o NCM de 10 itens." */
export function summaryText(s: StructureSummary): string {
  const parts = structureParts(s);
  if (!parts.length) return '';
  const last = parts.pop()!;
  return `Criei ${parts.length ? `${parts.join(', ')} e ${last}` : last}.`;
}

/** As partes do resumo, para juntar com o resto ("2 famílias", "3 grupos de complementos"). */
export function structureParts(s: StructureSummary | undefined): string[] {
  if (!s) return [];
  return [
    s.families ? `${s.families} ${s.families === 1 ? 'família' : 'famílias'}` : '',
    s.groups
      ? `${s.groups} ${s.groups === 1 ? 'grupo de complementos' : 'grupos de complementos'}`
      : '',
    s.fiscal ? `dados fiscais de ${s.fiscal} ${s.fiscal === 1 ? 'item' : 'itens'}` : '',
  ].filter(Boolean);
}
