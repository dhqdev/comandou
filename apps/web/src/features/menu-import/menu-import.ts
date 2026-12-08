import { planModuleOn } from '../../lib/plan-modules';
import { api, ApiError, type Category, type Product } from '../../lib/api';
import { shrinkImage, uploadImage } from '../../lib/media';
import {
  createGroups,
  ensureFamilies,
  fiscalFields,
  fiscalRules,
  planFor,
  type StructureSummary,
} from './menu-structure';

/** Importar o cardápio com IA: status, leitura do arquivo e gravação dos itens conferidos. */

export interface ImportStatus {
  enabled: boolean;
  reason: 'platform' | 'tenant' | 'limit' | null;
  assistantName: string;
  /** Restaurante criado pelo site, nos primeiros dias: a IA sai por conta do Comandou. */
  creation?: boolean;
}
export interface ImportedItem {
  name: string;
  description: string | null;
  price: string | null;
  /** Primeiros passos: foto do item na página do link. */
  imageUrl?: string | null;
  /** Primeiros passos: onde está a foto do item na foto do cardápio (0–1000). */
  photoBox?: [number, number, number, number] | null;
  /** Estoque sugerido pela IA na criação pelo site (null = sem controle). */
  stock?: { qty: number; min: number } | null;
  /** Ficha técnica sugerida na criação pelo site: quanto sai de cada insumo por unidade. */
  recipe?: RecipeLine[];
}
/** Uma linha da ficha técnica sugerida: o insumo (pelo nome) e quanto sai dele. */
export interface RecipeLine {
  supply: string;
  qty: number;
}
/** Insumo sugerido na criação pelo site, com quanto ter para começar e quando repor. */
export interface SupplyDraft {
  name: string;
  unit: 'un' | 'g' | 'ml';
  qty: number;
  min: number;
}
export interface ImportedCategory {
  name: string;
  items: ImportedItem[];
}
/** Linha da conferência: o que a IA leu, editável, com a caixinha de "salvar este". */
export interface DraftItem {
  key: string;
  /** Grupo da categoria na conferência: renomear não mistura grupos, mesmo com nome igual no meio da digitação. */
  group: string;
  category: string;
  name: string;
  description: string;
  /** Preço como a pessoa digita ("24,90"). */
  price: string;
  on: boolean;
  /** Já existe um item com este nome no cardápio (ou numa página lida antes): vem desmarcado. */
  dup?: 'menu' | 'import';
  /** Foto do item pronta para subir (recortada do cardápio ou criada pela IA). */
  photo?: File | null;
  /** Foto do item em outro site (link do cardápio): baixada na hora de salvar. */
  photoUrl?: string | null;
  /** Endereço para mostrar a miniatura na conferência. */
  thumb?: string | null;
  /**
   * Estoque para começar, como a pessoa digita (sugerido pela IA na criação pelo site). Vazio =
   * não controlar. Ausente = o item veio sem sugestão (a coluna não aparece).
   */
  stock?: string;
  /** Com quanto avisar para repor (vem junto da sugestão). */
  stockMin?: string;
  /** Ficha técnica sugerida (0.324): o item entra já com os insumos ligados. */
  recipe?: RecipeLine[];
}

export const importStatus = () => api<ImportStatus>('/menu-import');

export const WHY_OFF: Record<NonNullable<ImportStatus['reason']>, string> = {
  platform: 'A leitura por IA ainda não foi ligada pelo Comandou.',
  tenant: 'A IA está desligada para este restaurante.',
  limit: 'O limite de uso da IA neste mês acabou. Fale com o suporte do Comandou.',
};

const MAX_BYTES = 3 * 1024 * 1024;
/** Cardápio tem letra miúda: a foto vai maior que a foto de item (1600 px). */
const READ_SIDE = 2400;

export interface AnalyzeResult {
  categories: ImportedCategory[];
  /** Cardápio grande demais para uma leitura só: veio até onde deu. */
  partial: boolean;
}

/** Manda a foto (reduzida aqui mesmo) ou o PDF para a IA ler. */
export async function analyzeMenuFile(file: File): Promise<AnalyzeResult> {
  const r = await analyzeFile<AnalyzeResult>(file, false);
  return { categories: r.categories ?? [], partial: !!r.partial };
}

/**
 * A mesma leitura, com `store` (primeiros passos): a IA devolve também os dados da loja e onde
 * estão o logo e as fotos dos itens na imagem.
 */
export async function analyzeFile<T>(file: File, store: boolean): Promise<T> {
  const pdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  let body: Blob = file;
  let type = 'application/pdf';
  if (pdf) {
    if (file.size > MAX_BYTES)
      throw new Error('O PDF tem mais de 3 MB. Mande as páginas como fotos ou um PDF menor.');
  } else {
    let img = await shrinkImage(file, READ_SIDE);
    // Foto muito detalhada pode passar de 3 MB mesmo reduzida: tenta de novo no tamanho padrão.
    if (img.blob.size > MAX_BYTES) img = await shrinkImage(file);
    body = img.blob;
    type = img.blob.type;
  }
  let res: Response;
  try {
    res = await fetch(`/api/v1/menu-import/analyze${store ? '?loja=1' : ''}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': type, 'X-Comandou-Request': '1', Accept: 'application/json' },
      body,
    });
  } catch {
    throw new ApiError(0, 'Sem conexão com o servidor');
  }
  const json = (await res.json().catch(() => undefined)) as (T & { message?: string }) | undefined;
  if (!res.ok) {
    const msg =
      res.status === 413
        ? 'Arquivo grande demais. Mande um PDF menor ou fotos das páginas.'
        : (json?.message ?? `Erro ${res.status}`);
    throw new ApiError(res.status, msg);
  }
  return (json ?? {}) as T;
}

/** Nome para comparar: sem acento, caixa ou espaço extra ("X-Búrguer " = "x-burguer"). */
export const nameKey = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** Nomes dos itens que já estão no cardápio, para não cadastrar de novo. */
export async function existingNames(): Promise<Set<string>> {
  try {
    const list = await api<Pick<Product, 'name'>[]>('/products');
    return new Set(list.map((p) => nameKey(p.name)));
  } catch {
    return new Set(); // sem a lista, a conferência segue sem o aviso de repetido
  }
}

let seq = 0;
const brPrice = (p: string | null) => (p ? p.replace('.', ',') : '');

/**
 * Itens lidos viram linhas da conferência. Categoria com o mesmo nome de uma já na conferência
 * (outra página do mesmo cardápio) entra no mesmo grupo. Item repetido vem desmarcado.
 */
export function toDrafts(
  cats: ImportedCategory[],
  current: DraftItem[] = [],
  inMenu: Set<string> = new Set(),
): DraftItem[] {
  const groups = new Map(current.map((d) => [nameKey(d.category), d.group]));
  const seen = new Set(current.map((d) => nameKey(d.name)));
  const out: DraftItem[] = [];
  for (const c of cats) {
    const gk = nameKey(c.name);
    let group = groups.get(gk);
    if (!group) {
      group = `g${++seq}`;
      groups.set(gk, group);
    }
    for (const i of c.items) {
      const k = nameKey(i.name);
      const dup = inMenu.has(k) ? 'menu' : seen.has(k) ? 'import' : undefined;
      seen.add(k);
      out.push({
        key: `d${++seq}`,
        group,
        category: c.name,
        name: i.name,
        description: i.description ?? '',
        price: brPrice(i.price),
        // Sem preço no cardápio: a pessoa digita o preço para o item entrar. Repetido: desmarcado.
        on: !!i.price && !dup,
        ...(dup ? { dup } : {}),
        ...(i.imageUrl ? { photoUrl: i.imageUrl, thumb: externalImage(i.imageUrl) } : {}),
        ...(i.stock !== undefined
          ? {
              stock: i.stock ? String(i.stock.qty) : '',
              stockMin: i.stock ? String(i.stock.min) : '',
            }
          : {}),
        ...(i.recipe?.length ? { recipe: i.recipe } : {}),
      });
    }
  }
  return out;
}

/** Foto de outro site passando pelo Comandou (o navegador não baixa direto por causa do CORS). */
export const externalImage = (url: string) =>
  `/api/v1/menu-import/image?url=${encodeURIComponent(url)}`;

/** Baixa a foto de outro site (pelo Comandou) como arquivo, para reduzir e guardar. */
export async function fetchExternal(url: string, name = 'foto'): Promise<File> {
  // Logo e capa anexados no campo único do site (0.279) chegam como a própria imagem.
  const inline = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(url);
  if (inline) {
    const bin = atob(inline[2]!);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new File([bytes], name, { type: inline[1] });
  }
  const res = await fetch(externalImage(url), {
    credentials: 'same-origin',
    headers: { 'X-Comandou-Request': '1' },
  });
  if (!res.ok) throw new ApiError(res.status, 'Não consegui baixar a foto');
  const blob = await res.blob();
  return new File([blob], name, { type: blob.type });
}

/** "24,90" → "24.90"; vazio ou inválido → null. */
export function draftPrice(v: string): string | null {
  const s = v
    .replace(/[^\d,.]/g, '')
    .replace(/\.(?=\d{3}(\D|$))/g, '')
    .replace(',', '.');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 && n < 100_000 ? n.toFixed(2) : null;
}

/** "30" → "30"; vazio, zero ou inválido → null (não controlar o estoque deste item). */
export function draftStock(v: string | undefined): string | null {
  const s = (v ?? '').replace(/\D/g, '');
  if (!s) return null;
  const n = Number(s);
  return n > 0 && n <= 99_999 ? String(n) : null;
}

/** 12.5 → "12.5"; até 3 casas, como o estoque guarda. */
const stockQty = (n: number) => String(Math.round(n * 1000) / 1000);

/**
 * Cria os insumos sugeridos que as fichas dos itens marcados usam (0.324), com a quantidade para
 * começar. Insumo com o mesmo nome já cadastrado é aproveitado (não mexe na quantidade dele).
 * Podem ficar negativos: é um palpite da IA, e um palpite não pode travar a venda do primeiro
 * dia; o dono conta o estoque de verdade e muda isso no Estoque. Devolve nome → id.
 */
async function saveSupplies(supplies: SupplyDraft[], ready: DraftItem[]) {
  const ids = new Map<string, string>();
  const used = new Set(ready.flatMap((d) => (d.recipe ?? []).map((l) => nameKey(l.supply))));
  const wanted = supplies.filter((s) => used.has(nameKey(s.name)));
  // Estoque fora da assinatura: os itens entram sem ficha.
  if (!wanted.length || !planModuleOn('stock')) return ids;
  try {
    const have = await api<{ id: string; name: string }[]>('/stock/items');
    for (const h of have) ids.set(nameKey(h.name), h.id);
  } catch {
    return ids; // sem acesso ao estoque: os itens entram sem ficha
  }
  for (const s of wanted) {
    if (ids.has(nameKey(s.name))) continue;
    try {
      const item = await api<{ id: string }>('/stock/items', {
        method: 'POST',
        json: {
          name: s.name.slice(0, 80),
          unit: s.unit,
          minQuantity: stockQty(s.min),
          allowNegative: true,
          category: 'Insumos',
        },
      });
      ids.set(nameKey(s.name), item.id);
      if (s.qty > 0)
        await api(`/stock/items/${item.id}/movements`, {
          method: 'POST',
          json: {
            kind: 'count',
            quantity: stockQty(s.qty),
            note: 'Estoque inicial sugerido na criação do restaurante',
          },
        }).catch(() => undefined);
    } catch (e) {
      if (stopsAll(e)) break;
    }
  }
  return ids;
}

export const readyDrafts = (list: DraftItem[]) =>
  list.filter((d) => d.on && d.name.trim() && draftPrice(d.price) !== null);

export interface SaveResult {
  created: number;
  failed: { key: string; name: string; message: string }[];
  /** Parou antes do fim (limite do plano, sem permissão, sem conexão): o motivo. */
  stopped: string | null;
  /** Linhas que entraram no cardápio, para sair da conferência. */
  savedKeys: string[];
  /** O que foi montado além dos itens: famílias, complementos e dados fiscais (0.360). */
  structure: StructureSummary;
}

/** Erros que se repetiriam em todos os itens seguintes: para de tentar. */
const stopsAll = (e: unknown) =>
  e instanceof ApiError && (e.status === 0 || e.status === 401 || e.status === 403);

/**
 * Grava os itens marcados pelo cadastro normal do cardápio (mesmas regras e limites do plano).
 * Categoria com o mesmo nome é aproveitada. `photo` vira a foto do item quando veio um prato só.
 */
export async function saveDrafts(
  list: DraftItem[],
  photo: File | null,
  onProgress?: (done: number, total: number) => void,
  supplies: SupplyDraft[] = [],
): Promise<SaveResult> {
  const all = readyDrafts(list);
  // Famílias, complementos e fiscal (0.360): os itens de Adicionais/Bordas viram opções.
  const plan = planFor(
    all.map((d) => ({
      key: d.key,
      category: d.category,
      name: d.name.trim(),
      description: d.description,
      price: draftPrice(d.price),
    })),
  );
  const asOption = new Set(plan.asOptions);
  // Sem grupo para os adicionais (nenhum lanche para receber), eles entram como itens.
  const groupedOptions = plan.groups.some((g) => g.kind === 'additional' && g.keys.length);
  const ready = groupedOptions ? all.filter((d) => !asOption.has(d.key)) : all;
  const existing = await api<Category[]>('/categories');
  const supplyIds = await saveSupplies(supplies, ready);
  const fam = { n: 0 };
  const grp = { n: 0 };
  const familyIds = await ensureFamilies(
    ready.map((d) => plan.families[d.key]).filter((f): f is string => !!f),
    fam,
  );
  const rules = await fiscalRules();
  const productOf = new Map<string, string>();
  let fiscal = 0;
  const byName = new Map(existing.map((c) => [nameKey(c.name), c.id]));
  let imageId: string | null = null;
  if (photo && ready.length === 1) {
    try {
      imageId = (await uploadImage(photo)).id;
    } catch {
      imageId = null; // a foto é um extra: sem ela, o item entra do mesmo jeito
    }
  }
  const failed: SaveResult['failed'] = [];
  const savedKeys: string[] = [];
  let stopped: string | null = null;
  // A ordem em que o cardápio foi lido (ou conferido) vale no cardápio: categoria nova entra
  // depois das que já existem e cada item na ordem da lista (sem isso tudo ficava por nome).
  let nextCat = existing.length;
  const inCat = new Map<string, number>();
  for (const d of ready) {
    // Foto do próprio item (recortada do cardápio, do link ou criada pela IA). Falhou: entra sem.
    let itemImage = imageId;
    if (d.photo || d.photoUrl) {
      try {
        const f = d.photo ?? (await fetchExternal(d.photoUrl!, d.name));
        itemImage = (await uploadImage(f)).id;
      } catch {
        itemImage = null;
      }
    }
    try {
      const catName = d.category.trim() || 'Cardápio';
      let categoryId = byName.get(nameKey(catName));
      if (!categoryId) {
        const c = await api<Category>('/categories', {
          method: 'POST',
          json: { name: catName, position: Math.min(nextCat++, 10_000) },
        });
        categoryId = c.id;
        byName.set(nameKey(catName), c.id);
      }
      const famName = plan.families[d.key];
      const familyId = famName ? familyIds.get(nameKey(famName)) : undefined;
      const at = inCat.get(categoryId) ?? 0;
      inCat.set(categoryId, at + 1);
      const product = await api<Pick<Product, 'id'>>('/products', {
        method: 'POST',
        json: {
          categoryId,
          position: Math.min(at, 10_000),
          name: d.name.trim(),
          description: d.description.trim() || undefined,
          price: draftPrice(d.price),
          ...(itemImage ? { imageId: itemImage } : {}),
          ...(familyId ? { familyId } : {}),
          ...fiscalFields(plan.fiscal[d.key], rules),
        },
      });
      savedKeys.push(d.key);
      if (product?.id) productOf.set(d.key, product.id);
      if (plan.fiscal[d.key]) fiscal++;
      // Estoque sugerido na criação pelo site: um extra; se falhar, o item já entrou.
      const qty = draftStock(d.stock);
      if (qty && product?.id && planModuleOn('stock')) {
        const min = draftStock(d.stockMin);
        await api(`/stock/products/${product.id}/quantity`, {
          method: 'PUT',
          json: { quantity: qty, ...(min ? { minQuantity: min } : {}) },
        }).catch(() => undefined);
      }
      // Ficha técnica sugerida: liga o item aos insumos criados acima. Também é um extra.
      const lines = (d.recipe ?? [])
        .map((l) => ({ id: supplyIds.get(nameKey(l.supply)), qty: l.qty }))
        .filter((l): l is { id: string; qty: number } => !!l.id && l.qty > 0);
      if (lines.length && product?.id) {
        await api(`/stock/recipes/products/${product.id}`, {
          method: 'PUT',
          json: {
            lines: lines.map((l) => ({ stockItemId: l.id, quantity: stockQty(l.qty) })),
          },
        }).catch(() => undefined);
      }
    } catch (e) {
      if (stopsAll(e)) {
        stopped = (e as Error).message;
        break;
      }
      failed.push({ key: d.key, name: d.name, message: (e as Error).message });
    }
    onProgress?.(savedKeys.length + failed.length, ready.length);
  }
  let options = 0;
  if (!stopped) {
    await createGroups(plan.groups, productOf, grp);
    // As linhas dos adicionais saem da conferência: viraram opção do grupo.
    if (groupedOptions)
      for (const d of all)
        if (asOption.has(d.key)) {
          savedKeys.push(d.key);
          options++;
        }
  }
  return {
    created: savedKeys.length - options,
    failed,
    stopped,
    savedKeys,
    structure: { families: fam.n, groups: grp.n, fiscal, options },
  };
}
