import type { PublicMenu } from './store';

/**
 * O desenho no lugar da foto que falta (0.284, David: "o cardápio do lado tem que ser exatamente
 * o que será o do cliente… mais bonito"). Categoria sem foto era um quadrado em branco e item sem
 * foto mostrava as iniciais ("XB"); agora vem o desenho da comida pelo nome: "X-Bacon" → 🍔,
 * "Coca-Cola lata" → 🥤, "Porções" → 🍟. Vale a primeira palavra do nome que for de comida
 * ("Combo X-Burger + batata" é combo). Sem nenhuma, fica como antes (as iniciais).
 */

// Cada linha: o desenho e as palavras (ou expressões) dele, separadas por vírgula, sem acento.
// prettier-ignore
const RULES: [string, string][] = [
  ['🍱', 'combo, combos, kit, kits, promocao, promocoes, promo'],
  ['⭐', 'destaque, destaques, especial, especiais'],
  ['🔥', 'mais pedidos'],
  ['🍔', 'x, xis, burger, burguer, burgers, hamburguer, hamburger, hamburgueres, smash, lanche, lanches, cheeseburger'],
  ['🥪', 'sanduiche, sanduiches, misto, beirute, bauru, wrap'],
  ['🌭', 'hot dog, cachorro quente, dogao'],
  ['🍕', 'pizza, pizzas, calzone, esfiha, esfihas, esfirra, esfirras'],
  ['🍟', 'batata, batatas, fritas, frita, porcao, porcoes, petisco, petiscos, aperitivo, aperitivos'],
  ['🥟', 'pastel, pasteis, salgado, salgados, coxinha, coxinhas, empada, empadas, kibe, quibe, risole'],
  ['🍣', 'sushi, sushis, temaki, temakis, sashimi, japones, japonesa, hossomaki, uramaki, niguiri, hot roll'],
  ['🍜', 'lamen, ramen, yakisoba, sopa, sopas, caldo, caldos'],
  ['🍝', 'massa, massas, macarrao, espaguete, lasanha, nhoque, talharim, penne'],
  ['🌮', 'taco, tacos, nachos, mexicano, mexicana'],
  ['🌯', 'burrito, burritos'],
  ['🍤', 'camarao, camaroes, frutos do mar'],
  ['🐟', 'peixe, peixes, tilapia, salmao'],
  ['🍗', 'frango, frangos, chicken, asa, asinha, asinhas, galeto'],
  ['🥩', 'carne, carnes, picanha, churrasco, espeto, espetos, espetinho, espetinhos, costela, file, bife'],
  ['🍛', 'prato, pratos, prato feito, executivo, executivos, marmita, marmitas, marmitex, refeicao, refeicoes, almoco, pf'],
  ['🥗', 'salada, saladas, fit, poke, bowl'],
  ['🍳', 'omelete, ovo, ovos, tapioca, tapiocas'],
  ['🥐', 'padaria, pao, paes, croissant'],
  ['🍧', 'acai, acais, cupuacu'],
  ['🍦', 'sorvete, sorvetes, milkshake, milkshakes, shake, shakes, picole, gelato'],
  ['🍫', 'chocolate, brigadeiro, brigadeiros, brownie, brownies, trufa'],
  ['🍰', 'sobremesa, sobremesas, doce, doces, bolo, bolos, torta, tortas, pudim, mousse'],
  ['🍹', 'drink, drinks, caipirinha, caipirinhas, coquetel, batida, mojito'],
  ['🍺', 'cerveja, cervejas, chopp, chope, heineken, brahma, skol, budweiser'],
  ['🍷', 'vinho, vinhos'],
  ['🥃', 'dose, doses, whisky, cachaca, destilado, destilados'],
  ['☕', 'cafe, cafes, cafeteria, cappuccino, capuccino, expresso, espresso'],
  ['🧋', 'cha, chas'],
  ['🧃', 'suco, sucos'],
  ['🥤', 'bebida, bebidas, refrigerante, refrigerantes, refri, refris, coca, guarana, soda, agua'],
];

const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const KEYS = new Map<string, string>();
let LONGEST = 1;
for (const [glyph, list] of RULES)
  for (const key of list.split(',').map((k) => k.trim())) {
    if (!KEYS.has(key)) KEYS.set(key, glyph);
    LONGEST = Math.max(LONGEST, key.split(' ').length);
  }

/** O desenho da comida pelo nome, ou null quando nenhuma palavra é de comida. */
export function foodGlyph(name: string | null | undefined): string | null {
  if (!name) return null;
  const words = plain(name).split(' ').filter(Boolean);
  for (let i = 0; i < words.length; i++)
    for (let n = Math.min(LONGEST, words.length - i); n >= 1; n--) {
      const hit = KEYS.get(words.slice(i, i + n).join(' '));
      if (hit) return hit;
    }
  return null;
}

/** Desenho de cada produto: o do nome dele ou, se não tiver, o da categoria. */
const byMenu = new WeakMap<PublicMenu, Map<string, string | null>>();
export function productGlyph(menu: PublicMenu, id: string, name: string): string | null {
  let map = byMenu.get(menu);
  if (!map) {
    map = new Map();
    for (const c of menu.categories) {
      const cat = foodGlyph(c.name);
      for (const p of c.products) map.set(p.id, foodGlyph(p.name) ?? cat);
    }
    byMenu.set(menu, map);
  }
  return map.has(id) ? map.get(id)! : foodGlyph(name);
}
