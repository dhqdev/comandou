/**
 * Venda por peso (sorveteria, restaurante por quilo, açougue): o preço do item é por kg e a
 * quantidade do item no pedido é o peso em kg, com até 3 casas (gramas). Tudo em gramas inteiras
 * para não errar com ponto flutuante.
 */

export type ItemUnit = 'un' | 'kg';

/** Maior peso de um item num pedido da equipe (kg). */
export const WEIGHT_MAX_KG = 999;
/** No cardápio online o cliente escolhe o peso de 50 em 50 g, de 100 g a 5 kg. */
export const ONLINE_WEIGHT_STEP_G = 50;
export const ONLINE_WEIGHT_MIN_G = 100;
export const ONLINE_WEIGHT_MAX_G = 5000;

/** kg → gramas inteiras (0.35 → 350). */
export const kgToGrams = (kg: number | string): number => Math.round(Number(kg) * 1000);

/**
 * Lê o peso digitado na balança ou à mão. Aceita kg ("0,350", "1.2", "1,250 kg") ou gramas
 * ("350 g", "350g"). Número inteiro sem unidade e maior que 30 vira gramas ("350" → 350 g),
 * porque ninguém vende 350 kg de sorvete. Devolve gramas, ou null se não der para ler.
 */
export function parseWeightGrams(input: string): number | null {
  const s = input.trim().toLowerCase().replace(/\s+/g, '');
  const m = /^(\d{1,6}(?:[.,]\d{1,3})?)(kg|g)?$/.exec(s);
  if (!m) return null;
  const n = Number(m[1]!.replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return null;
  const unit = m[2] ?? (Number.isInteger(n) && n > 30 && !/[.,]/.test(m[1]!) ? 'g' : 'kg');
  const grams = unit === 'g' ? Math.round(n) : Math.round(n * 1000);
  return grams > 0 && grams <= WEIGHT_MAX_KG * 1000 ? grams : null;
}

/** 350 → "350 g"; 1250 → "1,250 kg". */
export function formatGrams(grams: number): string {
  if (grams < 1000) return `${grams} g`;
  return `${(grams / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} kg`;
}

/** Peso líquido: o lido na balança menos a tara (pote, prato). Nunca negativo. */
export function netGrams(grossGrams: number, tareKg: number | string | null | undefined): number {
  return Math.max(0, grossGrams - kgToGrams(tareKg ?? 0));
}

/** Quantidade do item para mostrar: "2×" para unidade, "0,350 kg" para peso. */
export function qtyLabel(quantity: number | string, unit?: ItemUnit | string | null): string {
  const n = Number(quantity);
  if (unit === 'kg') return formatGrams(kgToGrams(n));
  const txt = Number.isInteger(n)
    ? String(n)
    : n.toLocaleString('pt-BR', { maximumFractionDigits: 3 });
  return `${txt}×`;
}

/** Item vendido por peso no cupom (sem acento, até 3 casas): "0,350kg". */
export function qtyTicket(quantity: number | string, unit?: ItemUnit | string | null): string {
  const n = Number(quantity);
  if (unit === 'kg')
    return `${n.toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}kg`;
  return `${Number.isInteger(n) ? n : n.toLocaleString('pt-BR', { maximumFractionDigits: 3 })}x`;
}

/** Peso válido para o pedido: positivo, até 3 casas. */
export function isValidKg(q: number, maxKg = WEIGHT_MAX_KG): boolean {
  return q > 0 && q <= maxKg && Math.abs(q * 1000 - Math.round(q * 1000)) < 1e-6;
}

/** Um tamanho pronto do item por peso: "1 kg (até 10 fatias)". */
export interface WeightSize {
  grams: number;
  /** Texto curto ao lado do peso, sem os parênteses ("até 10 fatias"). */
  label: string | null;
}

/**
 * Como o cliente escolhe o peso de um item no cardápio online (0.325, pedido do David: "o que ele
 * fez sobre a parte de bolos... seria por peso"). Sem regra própria vale a da sorveteria: de 100 g
 * a 5 kg, de 50 em 50 g. Com tamanhos (bolo de 1 kg, 1,5 kg…), ele toca num deles; `typed` deixa
 * digitar outro peso, dentro do mínimo e do máximo e no passo.
 */
export interface WeightRules {
  minG: number;
  maxG: number;
  stepG: number;
  sizes: WeightSize[];
  /** Aceita outro peso além dos tamanhos (sem tamanhos, sempre aceita). */
  typed: boolean;
  /** Dica embaixo da escolha: "Cada 1 kg rende de 9 a 10 fatias". */
  hint: string | null;
}

/** Maior peso de um item no cardápio online com regra própria (bolo grande, kit de festa). */
export const ONLINE_RULE_MAX_G = 50_000;
export const WEIGHT_SIZES_MAX = 20;
export const WEIGHT_HINT_MAX = 140;
export const WEIGHT_LABEL_MAX = 40;

export const DEFAULT_WEIGHT_RULES: WeightRules = {
  minG: ONLINE_WEIGHT_MIN_G,
  maxG: ONLINE_WEIGHT_MAX_G,
  stepG: ONLINE_WEIGHT_STEP_G,
  sizes: [],
  typed: true,
  hint: null,
};

const intIn = (v: unknown, lo: number, hi: number) =>
  typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : null;

/**
 * A regra de um item, completa e arrumada (vem do banco como JSON, ou null = padrão). Tamanhos
 * repetidos ou fora da faixa saem, ficam em ordem de peso, e sem tamanho sempre dá para digitar.
 */
export function weightRules(raw?: Partial<WeightRules> | null): WeightRules {
  if (!raw || typeof raw !== 'object') return DEFAULT_WEIGHT_RULES;
  const minG = intIn(raw.minG, 10, ONLINE_RULE_MAX_G) ?? DEFAULT_WEIGHT_RULES.minG;
  const maxG = Math.max(minG, intIn(raw.maxG, 10, ONLINE_RULE_MAX_G) ?? DEFAULT_WEIGHT_RULES.maxG);
  const stepG = intIn(raw.stepG, 10, 10_000) ?? DEFAULT_WEIGHT_RULES.stepG;
  const seen = new Set<number>();
  const sizes: WeightSize[] = [];
  for (const s of Array.isArray(raw.sizes) ? raw.sizes : []) {
    const grams = intIn(s?.grams, 10, ONLINE_RULE_MAX_G);
    if (grams === null || seen.has(grams) || sizes.length >= WEIGHT_SIZES_MAX) continue;
    seen.add(grams);
    const label = typeof s.label === 'string' ? s.label.trim().slice(0, WEIGHT_LABEL_MAX) : '';
    sizes.push({ grams, label: label || null });
  }
  sizes.sort((a, b) => a.grams - b.grams);
  const hint = typeof raw.hint === 'string' ? raw.hint.trim().slice(0, WEIGHT_HINT_MAX) : '';
  return {
    minG,
    maxG,
    stepG,
    sizes,
    typed: sizes.length === 0 || raw.typed !== false,
    hint: hint || null,
  };
}

/** O peso digitado cabe na regra: dentro do mínimo e do máximo e no passo (contado do mínimo). */
export function typedGramsOk(grams: number, r: WeightRules): boolean {
  return (
    Number.isInteger(grams) &&
    grams >= r.minG &&
    grams <= r.maxG &&
    (grams - r.minG) % r.stepG === 0
  );
}

/** O cliente pode pedir este peso pelo cardápio online? (um dos tamanhos ou digitado na regra) */
export function onlineGramsOk(grams: number, r: WeightRules): boolean {
  return r.sizes.some((s) => s.grams === grams) || (r.typed && typedGramsOk(grams, r));
}

/** Peso que já vem escolhido na tela do item: o primeiro tamanho, ou 500 g dentro da faixa. */
export function startGrams(r: WeightRules): number {
  if (r.sizes.length) return r.sizes[0]!.grams;
  const want = Math.min(r.maxG, Math.max(r.minG, 500));
  return r.minG + Math.floor((want - r.minG) / r.stepG) * r.stepG;
}

/**
 * O peso seguinte (dir 1) ou anterior (dir -1) para os botões + e −: anda pelo passo quando dá
 * para digitar e passa pelos tamanhos. null quando não tem para onde ir.
 */
export function stepGrams(grams: number, dir: 1 | -1, r: WeightRules): number | null {
  const options = r.sizes.map((s) => s.grams);
  if (r.typed) {
    const k = (grams - r.minG) / r.stepG;
    const next = r.minG + (dir === 1 ? Math.floor(k) + 1 : Math.ceil(k) - 1) * r.stepG;
    if (next >= r.minG && next <= r.maxG) options.push(next);
  }
  const ahead = options.filter((g) => (dir === 1 ? g > grams : g < grams));
  if (!ahead.length) return null;
  return dir === 1 ? Math.min(...ahead) : Math.max(...ahead);
}

/** "1 kg", "1,5 kg", "750 g": peso curto para os tamanhos (sem zeros sobrando). */
export function shortGrams(grams: number): string {
  if (grams < 1000) return `${grams} g`;
  return `${(grams / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 3 })} kg`;
}

/** Os pesos que o item aceita, para a mensagem de erro: "1 kg, 1,5 kg ou de 1 kg a 6 kg, de 500 em 500 g". */
export function weightChoicesText(r: WeightRules): string {
  const parts = r.sizes.map((s) => shortGrams(s.grams));
  if (r.typed)
    parts.push(
      `de ${shortGrams(r.minG)} a ${shortGrams(r.maxG)}, de ${shortGrams(r.stepG)} em ${shortGrams(r.stepG)}`,
    );
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} ou ${parts.at(-1)}` : parts[0]!;
}

/**
 * Campo em kg (tela do item e cadastro): "1,5" é 1,5 kg, "2" é 2 kg (e não 2 g); com a unidade
 * escrita, "750 g" e "1 kg" também valem. Devolve gramas, ou null.
 */
export function parseKgInput(v: string): number | null {
  const t = v.trim().toLowerCase().replace(/\s+/g, '');
  if (/^\d{1,3}([.,]\d{1,3})?$/.test(t)) {
    const g = kgToGrams(Number(t.replace(',', '.')));
    return g > 0 ? g : null;
  }
  return /[a-z]$/.test(t) ? parseWeightGrams(t) : null;
}

/** 1500 → "1,5" (o valor do campo em kg). */
export const kgInput = (grams: number) =>
  (grams / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 3, useGrouping: false });
