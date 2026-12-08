/**
 * Montar o cardápio inteiro a partir dos itens lidos (importação com IA e criação pelo site,
 * 0.360, pedido do David: "ele precisa criar tudo o que dá"). Regras puras, sem IA e sem gastar
 * token: com a lista de itens (categoria, nome, descrição e preço) sai
 * - a família de cada item (Lanches, Bebidas, Pizzas…), que agrupa as vendas nos relatórios;
 * - os grupos de complementos: os itens das categorias de adicionais e bordas viram opções
 *   (não itens), e os ingredientes que se repetem nas descrições viram "Retirar ingredientes";
 * - os dados fiscais da NFC-e: NCM pelo tipo do produto, CEST e o padrão de bebida com
 *   substituição tributária (refrigerante, água e cerveja) e o de revenda (comprado pronto).
 * Tudo é sugestão para conferir com a contabilidade: o dono muda depois em Cardápio e Fiscal.
 */

export interface StructureItem {
  key: string;
  category: string;
  name: string;
  description?: string | null;
  /** Preço "24.90" (ou null). Nas opções vira o acréscimo. */
  price?: string | null;
}

/** Qual padrão fiscal o item usa: comida feita na casa, revenda ou bebida com ICMS-ST. */
export type FiscalPick = 'food' | 'resale' | 'st';

export interface FiscalGuess {
  ncm: string;
  cest: string | null;
  kind: FiscalPick;
}

export interface PlannedGroup {
  name: string;
  kind: 'additional' | 'remove';
  minSelect: number;
  maxSelect: number;
  allowRepeat: boolean;
  options: { name: string; priceDelta: string }[];
  /** Itens (pelas chaves) que recebem o grupo. */
  keys: string[];
}

export interface MenuStructure {
  /** Itens que viram opção de complemento e não entram como item do cardápio. */
  asOptions: string[];
  /** Família de cada item (chave → nome da família). */
  families: Record<string, string>;
  groups: PlannedGroup[];
  fiscal: Record<string, FiscalGuess>;
}

/** Nome para comparar: sem acento, caixa ou espaço extra. */
const norm = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/** O texto com espaço nas pontas e sem pontuação, para as regras acharem palavras inteiras. */
const words = (text: string) => ` ${norm(text).replace(/[^a-z0-9,]+/g, ' ')} `;
const has = (text: string, re: RegExp) => re.test(words(text));

/** Categoria que é de complementos cobrados à parte, não de itens. */
const ADDON_CATEGORY =
  /^(adicionais|adicional|extras?|acrescimos?|acrescimo|turbine|turbinar|complementos?|monte o seu|molhos? extras?|bordas?( recheadas?)?)\b/;
const BORDER_CATEGORY = /^bordas?\b/;

/** Categoria que não diz o tipo do item ("Cardápio", "Promoções"): a família sai do nome. */
const GENERIC_CATEGORY =
  /^(cardapio|menu|itens|produtos|diversos|outros|geral|promocoes|promocao|ofertas|mais pedidos|destaques|novidades|especiais|do dia|sugestoes)\b/;

/** Família pelo tipo, na ordem: a primeira que bate vale. */
const FAMILY_RULES: [RegExp, string][] = [
  [
    / (cervejas?|chopp?|chopes?|heineken|brahma|skol|budweiser|stella|amstel|corona|spaten|long neck) /,
    'Bebidas alcoólicas',
  ],
  [
    / (caipirinhas?|caipiroskas?|drinks?|drinques?|coqueteis|coquetel|gin|vodkas?|whisky|uisque|cachacas?|doses?|vinhos?|espumante|aperol|batidas?) /,
    'Bebidas alcoólicas',
  ],
  [
    / (refrigerantes?|refri|coca|cola|guarana|fanta|sprite|pepsi|soda|tonica|agua|aguas|sucos?|limonadas?|energeticos?|isotonicos?|cha gelado|h2oh|del valle|bebidas?|\d+ ?ml|\d+(,\d+)? ?l|lata|garrafa|pet) /,
    'Bebidas',
  ],
  [/ (milk ?shakes?|shakes?|frappes?|vitaminas?|smoothies?) /, 'Bebidas'],
  [/ (cafes?|cappuccino|capuccino|expresso|espresso|latte|chocolate quente|cha) /, 'Cafés'],
  [
    / (acai|sorvetes?|picoles?|sobremesas?|doces?|brigadeiros?|bolos?|tortas? doces?|pudim|mousse|brownies?|petit gateau|churros|cookies?|sundae|casquinha) /,
    'Sobremesas',
  ],
  [/ (pizzas?|pizzinhas?|broto) /, 'Pizzas'],
  [/ (esfihas?|esfirras?) /, 'Esfihas'],
  [/ (pasteis|pastel|pasteizinhos) /, 'Pastéis'],
  [/ (hot ?dogs?|dogs?|cachorros? quentes?|dogao) /, 'Hot dogs'],
  [
    / (burgers?|hamburgueres?|hamburguer|smash|x [a-z]+|sanduiches?|sanduiche|lanches?|beirutes?|wraps?|baurus?|misto) /,
    'Lanches',
  ],
  [
    / (porcoes|porcao|petiscos?|batatas? fritas?|fritas|aipim|mandioca frita|isca|iscas|calabresa acebolada|frango a passarinho|onion rings|nuggets?|tabuas?|tabua) /,
    'Porções',
  ],
  [/ (combos?|kits?|promo) /, 'Combos'],
  [
    / (sushis?|sashimis?|temakis?|hot roll|uramakis?|niguiris?|hossomakis?|yakisoba|japones) /,
    'Comida japonesa',
  ],
  [/ (saladas?|bowls?|poke) /, 'Saladas'],
  [
    / (pratos?|refeicoes|refeicao|marmitas?|marmitex|executivos?|parmegianas?|feijoada|file|bife|strogonoff|estrogonofe|lasanhas?|massas?|risotos?|espaguete|macarrao|nhoque|frango grelhado|almoco|jantar|self service|buffet|quentinhas?) /,
    'Pratos',
  ],
  [
    / (salgados?|coxinhas?|empadas?|kibes?|quibes?|risoles|enroladinhos?|tapiocas?|crepes?) /,
    'Salgados',
  ],
];

function familyFor(category: string, name: string, description: string): string {
  for (const text of [name, category, description]) {
    for (const [re, fam] of FAMILY_RULES) if (has(text, re)) return fam;
  }
  const cat = category.trim();
  if (cat && !GENERIC_CATEGORY.test(norm(cat))) return cat.slice(0, 60);
  return 'Outros';
}

const isDrink = (fam: string) =>
  fam === 'Bebidas' || fam === 'Bebidas alcoólicas' || fam === 'Cafés';

/** NCM, CEST e o padrão de cada item, pelo tipo. CEST conforme o Convênio ICMS 142/18. */
export function fiscalGuess(name: string, category = '', description = ''): FiscalGuess {
  // O nome manda; a categoria e a descrição só quando o nome não diz o que é (descrição de
  // combo cita "refrigerante" e nem por isso o combo é bebida).
  for (const t of [name, category]) {
    const g = fiscalOf(t);
    if (g) return g;
  }
  return fiscalOf(description) ?? { ncm: '21069090', cest: null, kind: 'food' };
}

function fiscalOf(t: string): FiscalGuess | null {
  if (!t.trim()) return null;
  const own = (ncm: string): FiscalGuess => ({ ncm, cest: null, kind: 'food' });
  // Feito na casa, mesmo sendo bebida.
  if (has(t, / (caipirinhas?|caipiroskas?|drinks?|drinques?|coquetel|coqueteis|batidas?) /))
    return own('22089000');
  if (
    has(
      t,
      / (suco natural|sucos? naturais|da fruta|polpa|limonadas?|vitaminas?|smoothies?|laranjada) /,
    )
  )
    return own('20098990');
  if (has(t, / (milk ?shakes?|shakes?|frappes?) /)) return own('21069090');
  if (
    has(
      t,
      / (cervejas?|chopp?|chopes?|heineken|brahma|skol|budweiser|stella|amstel|corona|spaten|long neck) /,
    )
  )
    return { ncm: '22030000', cest: '0302100', kind: 'st' };
  if (has(t, / (refrigerantes?|refri|coca|cola|guarana|fanta|sprite|pepsi|soda|tonica|h2oh) /))
    return { ncm: '22021000', cest: '0301100', kind: 'st' };
  if (has(t, / (agua|aguas) /)) return { ncm: '22011000', cest: '0300100', kind: 'st' };
  if (has(t, / (energeticos?|isotonicos?|cha gelado|gatorade|red bull|monster) /))
    return { ncm: '22029900', cest: null, kind: 'resale' };
  if (has(t, / (sucos?|del valle|nectar) /)) return { ncm: '20098990', cest: null, kind: 'resale' };
  if (has(t, / (vinhos?|espumante) /)) return { ncm: '22042100', cest: null, kind: 'resale' };
  if (has(t, / (whisky|uisque) /)) return { ncm: '22083020', cest: null, kind: 'resale' };
  if (has(t, / (cachacas?|rum) /)) return { ncm: '22084000', cest: null, kind: 'resale' };
  if (has(t, / (vodkas?) /)) return { ncm: '22086000', cest: null, kind: 'resale' };
  if (has(t, / (sorvetes?|picoles?|acai|sundae|casquinha) /)) return own('21050010');
  if (has(t, / (chocolates?|brigadeiros?|bombons?|brownies?) /)) return own('18069000');
  if (
    has(
      t,
      / (pizzas?|pizzinhas?|esfihas?|esfirras?|paes|pao de queijo|salgados? assados?|bolos?|tortas?) /,
    )
  )
    return own('19059090');
  if (has(t, / (pasteis|pastel) /)) return own('19022000');
  if (has(t, / (batatas? fritas?|fritas) /)) return own('20052000');
  return null;
}

/** Base do item: não faz sentido oferecer "Sem pão" ou "Sem salsicha". */
const BASE_INGREDIENT =
  /^(pao|paes|pao de \w+|salsichas?|salsicha vegana|massa|hamburguer|hamburgueres|blend|carne|arroz|feijao|tortilha|wrap|base)$/;

/** "Pão, salsicha, maionese, catchup e purê" → ["pão", "salsicha", "maionese", "catchup", "purê"]. */
export function ingredientsOf(description: string | null | undefined): string[] {
  const d = (description ?? '').replace(/\.$/, '').trim();
  // Só lista de ingredientes (com vírgulas); frase solta não vira opção.
  if ((d.match(/,/g) ?? []).length < 2) return [];
  return d
    .split(/,|;|\s+e\s+|\s+\+\s+/i)
    .map((s) => s.replace(/^(com|e)\s+/i, '').trim())
    .filter((s) => s.length >= 3 && s.length <= 40 && !/\d/.test(s));
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Os itens lidos viram famílias, grupos de complementos e os dados fiscais. */
export function planMenuStructure(items: StructureItem[]): MenuStructure {
  const asOptions: string[] = [];
  const families: Record<string, string> = {};
  const fiscal: Record<string, FiscalGuess> = {};
  const groups: PlannedGroup[] = [];
  const addonCats = new Map<string, { name: string; items: StructureItem[] }>();
  const products: StructureItem[] = [];

  for (const it of items) {
    const cat = norm(it.category);
    if (ADDON_CATEGORY.test(cat)) {
      const g = addonCats.get(cat) ?? { name: it.category.trim(), items: [] };
      g.items.push(it);
      addonCats.set(cat, g);
      asOptions.push(it.key);
      continue;
    }
    products.push(it);
    const fam = familyFor(it.category, it.name, it.description ?? '');
    families[it.key] = fam;
    // Combo é preparado na casa, mesmo com a bebida junto.
    fiscal[it.key] =
      fam === 'Combos'
        ? { ncm: '21069090', cest: null, kind: 'food' }
        : fiscalGuess(it.name, it.category, it.description ?? '');
  }

  // Adicionais e bordas: grupo com os preços do cardápio, nos itens de comida.
  for (const [cat, g] of addonCats) {
    const border = BORDER_CATEGORY.test(cat);
    const keys = products
      .filter((p) => {
        const fam = families[p.key]!;
        return border ? fam === 'Pizzas' : !isDrink(fam) && fam !== 'Sobremesas';
      })
      .map((p) => p.key);
    const seen = new Set<string>();
    const options = g.items
      .filter((i) => !seen.has(norm(i.name)) && seen.add(norm(i.name)))
      .slice(0, 100)
      .map((i) => ({ name: i.name.slice(0, 80), priceDelta: i.price ?? '0' }));
    if (!options.length) continue;
    groups.push({
      name: g.name.slice(0, 80),
      kind: 'additional',
      minSelect: 0,
      maxSelect: border ? 1 : Math.min(Math.max(options.length, 1), 50),
      allowRepeat: !border,
      options,
      keys,
    });
  }

  // Retirar ingredientes: por categoria, com o que aparece em pelo menos metade dos itens.
  const byCat = new Map<string, StructureItem[]>();
  for (const p of products) {
    if (isDrink(families[p.key]!)) continue;
    const k = norm(p.category) || '-';
    byCat.set(k, [...(byCat.get(k) ?? []), p]);
  }
  for (const list of byCat.values()) {
    const parts = list.map((p) => ({ key: p.key, ings: ingredientsOf(p.description) }));
    const withList = parts.filter((p) => p.ings.length);
    if (withList.length < 2) continue;
    const count = new Map<string, { name: string; n: number }>();
    for (const p of withList)
      for (const ing of new Set(p.ings.map((i) => norm(i)))) {
        const name = p.ings.find((x) => norm(x) === ing)!;
        const c = count.get(ing) ?? { name, n: 0 };
        c.n++;
        count.set(ing, c);
      }
    const options = [...count.entries()]
      .filter(([k, c]) => c.n * 2 >= withList.length && !BASE_INGREDIENT.test(k))
      .slice(0, 15)
      .map(([, c]) => ({ name: `Sem ${c.name.toLowerCase()}`.slice(0, 80), priceDelta: '0' }));
    if (options.length < 2) continue;
    const wanted = new Set(options.map((o) => norm(o.name.slice(4))));
    const keys = withList.filter((p) => p.ings.some((i) => wanted.has(norm(i)))).map((p) => p.key);
    const catName = list[0]!.category.trim();
    const label =
      catName && !GENERIC_CATEGORY.test(norm(catName)) ? catName : families[list[0]!.key]!;
    groups.push({
      name: `Retirar ingredientes · ${cap(label)}`.slice(0, 80),
      kind: 'remove',
      minSelect: 0,
      maxSelect: Math.min(options.length, 50),
      allowRepeat: false,
      options,
      keys,
    });
  }

  return { asOptions, families, groups, fiscal };
}
