/**
 * Taxa, pedido mínimo e tempo de entrega que o WhatsApp mostra (menu "Horários e endereço" e IA),
 * tirados do mesmo lugar que cobra o pedido: sem áreas de entrega ativas vale a taxa fixa da Loja
 * online; com áreas (tela Entregas), cada área tem a sua taxa, mínimo e tempo, e o texto mostra a
 * faixa de verdade (nada de "a partir de" inventado). Valores em centavos.
 */

export interface ZoneFact {
  name: string;
  fee: string;
  minOrder: string | null;
  etaMin: number | null;
  etaMax: number | null;
}

export interface StoreDeliveryBase {
  deliveryFee: string | null;
  minOrder: string | null;
  etaMin: number | null;
  etaMax: number | null;
  acceptsPickup: boolean;
}

export interface DeliveryFacts {
  feeMin: number;
  feeMax: number;
  /** Pedido mínimo (0 = sem mínimo). Com áreas, o da área; sem mínimo na área, o da loja. */
  minOrderMin: number;
  minOrderMax: number;
  etaMin: number | null;
  etaMax: number | null;
  /** Nomes das áreas de entrega ativas (vazio = entrega com taxa fixa, sem áreas). */
  areas: string[];
}

const cents = (v: string | null | undefined) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};

export function deliveryFacts(st: StoreDeliveryBase, zones: ZoneFact[]): DeliveryFacts {
  const storeMin = cents(st.minOrder);
  if (!zones.length)
    return {
      feeMin: cents(st.deliveryFee),
      feeMax: cents(st.deliveryFee),
      minOrderMin: storeMin,
      minOrderMax: storeMin,
      etaMin: st.etaMin && st.etaMax ? st.etaMin : null,
      etaMax: st.etaMin && st.etaMax ? st.etaMax : null,
      areas: [],
    };
  const fees = zones.map((z) => cents(z.fee));
  // Retirada usa o mínimo da loja; a entrega, o da área (ou o da loja, se a área não tem).
  const mins = zones.map((z) => (z.minOrder !== null ? cents(z.minOrder) : storeMin));
  if (st.acceptsPickup) mins.push(storeMin);
  const etaMins = zones.map((z) => z.etaMin ?? st.etaMin).filter((x): x is number => !!x);
  const etaMaxs = zones.map((z) => z.etaMax ?? st.etaMax).filter((x): x is number => !!x);
  return {
    feeMin: Math.min(...fees),
    feeMax: Math.max(...fees),
    minOrderMin: Math.min(...mins),
    minOrderMax: Math.max(...mins),
    etaMin: etaMins.length && etaMaxs.length ? Math.min(...etaMins) : null,
    etaMax: etaMins.length && etaMaxs.length ? Math.max(...etaMaxs) : null,
    areas: [...new Set(zones.map((z) => z.name.trim()).filter(Boolean))],
  };
}

type Money = (cents: number) => string;

/** "R$ 6,90", "grátis", "de R$ 5,00 a R$ 9,00, conforme o bairro" ou "grátis até R$ 9,00, …". */
export function feeText(f: DeliveryFacts, money: Money): string {
  if (f.feeMin === f.feeMax) return f.feeMin > 0 ? money(f.feeMin) : 'grátis';
  return `${f.feeMin > 0 ? `de ${money(f.feeMin)} a` : 'grátis até'} ${money(f.feeMax)}, conforme o bairro`;
}

/** Pedido mínimo em texto, ou null quando não há mínimo nenhum. */
export function minOrderText(f: DeliveryFacts, money: Money): string | null {
  if (f.minOrderMax <= 0) return null;
  if (f.minOrderMin === f.minOrderMax) return money(f.minOrderMin);
  return `${f.minOrderMin > 0 ? `de ${money(f.minOrderMin)} a` : 'até'} ${money(f.minOrderMax)}, conforme o bairro`;
}

/** "35 a 50 min" ou null. */
export function etaText(f: DeliveryFacts): string | null {
  return f.etaMin && f.etaMax ? `${f.etaMin} a ${f.etaMax} min` : null;
}

/** "Centro, Vila Mariana e Moema" (até 8 nomes; depois "e mais N"). */
export function areasText(f: DeliveryFacts): string | null {
  if (!f.areas.length) return null;
  const shown = f.areas.slice(0, 8);
  const rest = f.areas.length - shown.length;
  if (rest > 0) return `${shown.join(', ')} e mais ${rest}`;
  return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} e ${shown.at(-1)}` : shown[0]!;
}
