/**
 * Estoque inicial sugerido pela IA para cada item do cardápio (criação pelo site): quanto ter
 * para vender e com quanto repor. Funções puras; quem chama o modelo é o SiteAiService.
 *
 * O controle é o simples do cardápio (Estoque da lista de itens): a quantidade conta porções ou
 * unidades e o item fica "Esgotado" no zero. Por isso a IA também diz quando NÃO controlar
 * (vendido por peso, rodízio, adicional), e a pessoa confere tudo nos primeiros passos.
 */

/** Sugestão de um item; null = não controlar estoque deste item. */
export interface StockGuess {
  qty: number;
  min: number;
}

/** Um insumo sugerido (ingrediente comprado), com quanto ter para começar e quando repor. */
export interface SupplyGuess {
  name: string;
  unit: 'un' | 'g' | 'ml';
  qty: number;
  min: number;
}

/** Uma linha da ficha técnica: quanto sai do insumo (pelo nome) por unidade vendida do item. */
export interface RecipeGuess {
  supply: string;
  qty: number;
}

/** O que a IA recebe de cada item. */
export interface StockItemIn {
  name: string;
  category: string;
  price: string | null;
  description?: string | null;
}

export const STOCK_PROMPT = `Você ajuda um restaurante brasileiro pequeno que está começando a usar um sistema de pedidos a montar o estoque inicial: os insumos (ingredientes) com a quantidade para começar e a ficha técnica de cada item feito na casa, e a contagem simples dos itens de revenda.

Responda SOMENTE com JSON neste formato:
{"supplies":[{"n":"Pão de cachorro-quente","u":"un","qty":100,"min":20}],"items":[{"i":0,"qty":null,"min":null,"recipe":[{"s":0,"q":1}]},{"i":1,"qty":48,"min":10}]}

Insumos e ficha técnica (itens feitos na casa: lanche, cachorro-quente, prato, porção, pizza, açaí, suco feito na hora):
- Quando a descrição lista os ingredientes, cada ingrediente vira um insumo em "supplies" (um só para todos os itens que usam: "Salsicha" uma vez) e o item ganha "recipe" com quanto sai de cada insumo por unidade vendida: "s" é a posição do insumo em "supplies" (a partir de 0) e "q" a quantidade.
- "n": nome do insumo como se compra, curto e com a primeira letra maiúscula ("Pão de cachorro-quente", "Salsicha", "Batata palha", "Purê de batata", "Catupiry", "Bacon", "Frango desfiado"). Variações diferentes são insumos diferentes ("Salsicha vegana" não é "Salsicha").
- "u": "un" para o que se conta (pão, salsicha, ovo, hambúrguer, lata), "g" para sólido a granel (batata palha, bacon, queijo, carne, frango, milho, vinagrete, purê, molho cremoso, catupiry) e "ml" para líquido e molho de bisnaga (maionese, catchup, mostarda).
- "q": porção normal de uma unidade do item, em "u" ("un" inteiro; "g" e "ml" em números redondos: 10, 15, 20, 30, 40, 50, 80, 100…). Item maior ou mais caro leva um pouco mais.
- "qty" do insumo: quanto ter para começar, cerca de um dia movimentado para todos os itens que usam (pão e salsicha: 60 a 150 un; granel: 1000 a 5000 g; bisnaga: 1000 a 3000 ml). "min": cerca de um quinto de "qty".
- Item com ficha: "qty" e "min" do item null (quem controla são os insumos).
- Item feito na casa sem ingredientes na descrição: sem "recipe", e "qty"/"min" como porções (15 a 50 por dia movimentado).

Itens de revenda (sem ficha):
- "qty": quantidade inteira para começar. Bebida em lata, long neck ou garrafa: 24 a 72 (uma semana de venda). Água, suco de caixinha e itens de mercado: 12 a 48. Sobremesa pronta, doce e salgado de vitrine: 10 a 30. Item caro ou que sai pouco: de 3 a 12.
- "min": quando avisar para repor, inteiro, cerca de um quinto de "qty" e no mínimo 1.
- Item que não faz sentido contar (vendido por peso ou por quilo, rodízio, à vontade, buffet, taxa, couvert, adicional, molho extra, borda, serviço): "qty": null, "min": null e sem "recipe".

Um objeto em "items" para cada item da lista, com o mesmo número "i". Use o nome, a categoria, o preço e a descrição para decidir. Não escreva nada além do JSON.`;

/** Quanto mandar a IA descrever por item (a ficha precisa da lista de ingredientes inteira). */
const DESC_MAX = 160;

const brl = (p: string | null) => (p ? `R$ ${p.replace('.', ',')}` : 'sem preço');

/** A lista que vai para o modelo: uma linha por item, numerada a partir de 0. */
export function stockQuestion(items: StockItemIn[]): string {
  const lines = items.map((it, i) => {
    const desc = it.description
      ? ` · ${it.description.replace(/\s+/g, ' ').slice(0, DESC_MAX)}`
      : '';
    return `${i}. ${it.name} (${it.category}) · ${brl(it.price)}${desc}`;
  });
  return `Itens do cardápio:\n${lines.join('\n')}`;
}

const int = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v;
  return typeof n === 'number' && Number.isFinite(n) ? Math.round(n) : null;
};

/** Teto da quantidade sugerida (o sistema aceita mais; a IA não precisa). */
export const STOCK_MAX = 9999;

/**
 * Lê a resposta do modelo. Devolve um valor para cada um dos `n` itens: a sugestão, null (não
 * controlar) ou undefined (a IA não disse nada deste item).
 */
export function readStockGuess(raw: string, n: number): (StockGuess | null | undefined)[] {
  const out: (StockGuess | null | undefined)[] = Array.from({ length: n }, () => undefined);
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return out;
  let json: unknown;
  try {
    json = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return out;
  }
  const list = (json as { items?: unknown } | null)?.items;
  if (!Array.isArray(list)) return out;
  for (const row of list) {
    const r = row as { i?: unknown; qty?: unknown; min?: unknown } | null;
    const i = int(r?.i);
    if (i === null || i < 0 || i >= n || out[i] !== undefined) continue;
    const qty = int(r?.qty);
    if (qty === null || qty <= 0) {
      out[i] = null;
      continue;
    }
    const q = Math.min(qty, STOCK_MAX);
    const min = int(r?.min);
    out[i] = {
      qty: q,
      min: min === null || min < 1 ? Math.max(1, Math.round(q / 5)) : Math.min(min, q),
    };
  }
  return out;
}

/** Tetos dos insumos sugeridos (o sistema aceita mais; a IA não precisa). */
export const SUPPLY_MAX = 50_000;
export const SUPPLIES_MAX = 60;
const UNITS = new Set(['un', 'g', 'ml']);

const parseJson = (raw: string): unknown => {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
};

const num = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
};

/** "batata palha" → "Batata palha"; espaços repetidos saem. */
const supplyName = (v: unknown) => {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
  return s ? s[0]!.toLocaleUpperCase('pt-BR') + s.slice(1) : '';
};

/**
 * Lê os insumos e a ficha técnica de cada item (0.324, pedido do David: "no caso do cachorro-quente
 * o que forma ele já é o que tem no estoque"). Insumo repetido pelo nome vira um só; linha que
 * aponta para insumo que não existe, ou com quantidade estranha, sai. `recipes[i]`: a ficha do
 * item i (undefined = sem ficha).
 */
export function readSupplies(
  raw: string,
  n: number,
): { supplies: SupplyGuess[]; recipes: (RecipeGuess[] | undefined)[] } {
  const recipes: (RecipeGuess[] | undefined)[] = Array.from({ length: n }, () => undefined);
  const json = parseJson(raw) as { supplies?: unknown; items?: unknown } | null;
  const supplies: SupplyGuess[] = [];
  // Posição na lista da IA → nome do insumo guardado (null = descartado).
  const at: (string | null)[] = [];
  const byKey = new Map<string, SupplyGuess>();
  for (const row of Array.isArray(json?.supplies) ? json.supplies : []) {
    const r = row as { n?: unknown; name?: unknown; u?: unknown; qty?: unknown; min?: unknown };
    const name = supplyName(r?.n ?? r?.name);
    const unit = typeof r?.u === 'string' ? r.u.trim().toLowerCase() : '';
    if (!name || !UNITS.has(unit)) {
      at.push(null);
      continue;
    }
    const k = name.toLocaleLowerCase('pt-BR');
    const same = byKey.get(k);
    if (same) {
      at.push(same.unit === unit ? same.name : null);
      continue;
    }
    if (supplies.length >= SUPPLIES_MAX) {
      at.push(null);
      continue;
    }
    const q = num(r?.qty);
    const qty = q && q > 0 ? Math.min(Math.round(q), SUPPLY_MAX) : unit === 'un' ? 50 : 1000;
    const m = num(r?.min);
    const min = m && m > 0 ? Math.min(Math.round(m), qty) : Math.max(1, Math.round(qty / 5));
    const s: SupplyGuess = { name, unit: unit as SupplyGuess['unit'], qty, min };
    supplies.push(s);
    byKey.set(k, s);
    at.push(name);
  }
  for (const row of Array.isArray(json?.items) ? json.items : []) {
    const r = row as { i?: unknown; recipe?: unknown } | null;
    const i = num(r?.i);
    if (i === null || !Number.isInteger(i) || i < 0 || i >= n || recipes[i]) continue;
    if (!Array.isArray(r?.recipe)) continue;
    const lines = new Map<string, number>();
    for (const l of r.recipe) {
      const x = l as { s?: unknown; q?: unknown } | null;
      const s = num(x?.s);
      const name = s !== null && Number.isInteger(s) ? at[s] : null;
      const q = num(x?.q);
      if (!name || q === null || q <= 0 || q > 10_000 || lines.has(name)) continue;
      const unit = byKey.get(name.toLocaleLowerCase('pt-BR'))!.unit;
      lines.set(name, unit === 'un' ? Math.max(1, Math.round(q)) : Math.round(q * 10) / 10);
    }
    if (lines.size) recipes[i] = [...lines].map(([supply, qty]) => ({ supply, qty }));
  }
  // Insumo que nenhuma ficha usa não entra no estoque.
  const used = new Set(recipes.flatMap((r) => r?.map((l) => l.supply) ?? []));
  return { supplies: supplies.filter((s) => used.has(s.name)), recipes };
}
