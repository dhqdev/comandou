import {
  type ChannelAction,
  type ChannelCancelReason,
  type ChannelEventKind,
  comandouTotals,
  type DisputeAlternative,
  documentKind,
  type ExternalDiscount,
  type ExternalItem,
  type ExternalOption,
  type ExternalOrder,
  type ExternalPayment,
  fromCents,
  normalizeDocument,
  toCents,
} from '@comandou/shared';
import type { ChannelDispute, ChannelSettlement } from '../channels/channel-adapter';

/**
 * Pedido e eventos do iFood → pedido e eventos normalizados do Comandou (ADR 0015). Só tradução,
 * sem banco nem rede: testado à parte. Valores do iFood vêm em reais com ponto (12.9), viram
 * string decimal ("12.90") aqui; nada de float daqui para dentro.
 *
 * Fontes: Order API (detalhes, benefícios com sponsorshipValues, payments.methods, delivery,
 * takeout, indoor) e Events API (code/fullCode). Os caminhos ficam em IFOOD_PATHS, num lugar só.
 */
export const IFOOD_PATHS = {
  polling: '/events/v1.0/events:polling',
  ack: '/events/v1.0/events/acknowledgment',
  order: (id: string) => `/order/v1.0/orders/${encodeURIComponent(id)}`,
  action: (id: string, verb: string) => `/order/v1.0/orders/${encodeURIComponent(id)}/${verb}`,
  cancelReasons: (id: string) => `/order/v1.0/orders/${encodeURIComponent(id)}/cancellationReasons`,
  dispute: (id: string, verb: 'accept' | 'reject') =>
    `/order/v1.0/disputes/${encodeURIComponent(id)}/${verb}`,
  alternative: (id: string, alt: string) =>
    `/order/v1.0/disputes/${encodeURIComponent(id)}/alternatives/${encodeURIComponent(alt)}`,
  status: (m: string) => `/merchant/v1.0/merchants/${encodeURIComponent(m)}/status`,
  interruptions: (m: string) => `/merchant/v1.0/merchants/${encodeURIComponent(m)}/interruptions`,
  interruption: (m: string, id: string) =>
    `/merchant/v1.0/merchants/${encodeURIComponent(m)}/interruptions/${encodeURIComponent(id)}`,
  openingHours: (m: string) => `/merchant/v1.0/merchants/${encodeURIComponent(m)}/opening-hours`,
  tracking: (id: string) => `/order/v1.0/orders/${encodeURIComponent(id)}/tracking`,
  shipping: (id: string, verb: string) => `/shipping/v1.0/orders/${encodeURIComponent(id)}/${verb}`,
} as const;

/** Limites do iFood por minuto (a janela usa 80%). */
export const IFOOD_LIMITS = {
  polling: 6000,
  ack: 6000,
  order: 3000,
  action: 3000,
  cancellation: 300,
  dispute: 1000,
  status: 20000,
  interruptions: 100,
  openingHours: 100,
  tracking: 5000,
  shipping: 100,
  financial: 100,
  reviews: 100,
} as const;

/** Pausa (interrupção) mais longa que o iFood aceita: 7 dias. */
export const IFOOD_MAX_PAUSE_MINUTES = 7 * 24 * 60;

/** Até 100 lojas por x-polling-merchants e 2.000 ids por ack. */
export const IFOOD_ACK_BATCH = 2000;

/** Prazo do iFood para confirmar (passou, ele cancela sozinho). */
export const IFOOD_CONFIRM_MINUTES = 8;

/** Código do evento (curto ou longo) → evento normalizado. O resto vira 'other' (ack e registra). */
const KIND: Record<string, ChannelEventKind> = {
  PLC: 'order.created',
  PLACED: 'order.created',
  CFM: 'order.confirmed',
  CONFIRMED: 'order.confirmed',
  PRS: 'order.preparing',
  PREPARATION_STARTED: 'order.preparing',
  SPS: 'order.preparing',
  SEPARATION_STARTED: 'order.preparing',
  RTP: 'order.ready',
  READY_TO_PICKUP: 'order.ready',
  DSP: 'order.dispatched',
  DISPATCHED: 'order.dispatched',
  CON: 'order.concluded',
  CONCLUDED: 'order.concluded',
  CAN: 'order.cancelled',
  CANCELLED: 'order.cancelled',
  CAR: 'order.cancellation_requested',
  CANCELLATION_REQUESTED: 'order.cancellation_requested',
  CARF: 'order.cancellation_denied',
  CANCELLATION_REQUEST_FAILED: 'order.cancellation_denied',
  CCR: 'order.dispute',
  CONSUMER_CANCELLATION_REQUESTED: 'order.dispute',
  HSD: 'order.dispute',
  HANDSHAKE_DISPUTE: 'order.dispute',
  HSS: 'order.dispute_settled',
  HANDSHAKE_SETTLEMENT: 'order.dispute_settled',
  // O cliente mexeu no pedido depois de confirmado (itens, quantidades) ou pediu outro endereço.
  // O Comandou não reescreve o pedido sozinho: fica o aviso para a equipe conferir no portal.
  OPA: 'order.patched',
  ORDER_PATCHED: 'order.patched',
  DAR: 'order.address_changed',
  DELIVERY_ADDRESS_CHANGE_REQUESTED: 'order.address_changed',
};

/** Eventos do grupo de entrega (entregador do iFood a caminho, chegou...): `ifood-delivery.ts`. */
const DELIVERY_CODES = new Set([
  'ADR',
  'ASSIGN_DRIVER',
  'GTO',
  'GOING_TO_ORIGIN',
  'AAO',
  'ARRIVED_AT_ORIGIN',
  'CLT',
  'COLLECTED',
  'AAD',
  'ARRIVED_AT_DESTINATION',
  'RDA',
  'REQUEST_DRIVER_AVAILABILITY',
  'RDS',
  'REQUEST_DRIVER_SUCCESS',
  'RDF',
  'REQUEST_DRIVER_FAILED',
  'DELIVERY_DROP_CODE_REQUESTED',
  'DELIVERY_PICKUP_CODE_REQUESTED',
]);

export function ifoodEventKind(code?: string, fullCode?: string): ChannelEventKind {
  for (const c of [fullCode, code]) {
    const k = c ? KIND[c.toUpperCase()] : undefined;
    if (k) return k;
  }
  if ([fullCode, code].some((c) => c && DELIVERY_CODES.has(c.toUpperCase())))
    return 'delivery.update';
  return 'other';
}

/** Ação do Comandou → verbo da Order API. null = o iFood não tem essa ação (não manda nada). */
export function ifoodVerb(action: ChannelAction): string | null {
  switch (action) {
    case 'confirm':
      return 'confirm';
    case 'start_preparation':
      return 'startPreparation';
    case 'ready':
      return 'readyToPickup';
    case 'dispatch':
      return 'dispatch';
    case 'reject':
    case 'request_cancellation':
      return 'requestCancellation';
    case 'dispute_accept':
    case 'dispute_reject':
    case 'dispute_alternative':
      return 'dispute';
    default:
      // Entregue: quem conclui é o iFood (CONCLUDED até 2 h depois da entrega).
      return null;
  }
}

/**
 * Motivos que o iFood aceita para cancelar ESTE pedido (lista por pedido). Usada quando a consulta
 * falha: a mesma lista pública da Order API.
 */
export const IFOOD_CANCEL_REASONS: ChannelCancelReason[] = [
  { code: '501', label: 'Problemas de sistema' },
  { code: '502', label: 'Pedido em duplicidade' },
  { code: '503', label: 'Item indisponível' },
  { code: '504', label: 'Restaurante sem entregador' },
  { code: '505', label: 'Cardápio desatualizado' },
  { code: '506', label: 'Pedido fora da área de entrega' },
  { code: '507', label: 'Cliente golpista ou trote' },
  { code: '508', label: 'Fora do horário de entrega' },
  { code: '509', label: 'Dificuldades internas do restaurante' },
  { code: '511', label: 'Área de risco' },
  { code: '512', label: 'Restaurante abre mais tarde' },
  { code: '513', label: 'Restaurante fechou' },
];

/** Resposta de cancellationReasons → lista normalizada (formatos tolerados). */
export function ifoodCancelReasons(body: unknown): ChannelCancelReason[] {
  const list = Array.isArray(body) ? body : [];
  const out: ChannelCancelReason[] = [];
  for (const r of list) {
    const x = r as {
      cancelCodeId?: unknown;
      code?: unknown;
      description?: unknown;
      name?: unknown;
    };
    const code = String(x.cancelCodeId ?? x.code ?? '').trim();
    const label = String(x.description ?? x.name ?? '').trim();
    if (/^[A-Za-z0-9_-]{1,40}$/.test(code) && label)
      out.push({ code, label: label.charAt(0) + label.slice(1).toLowerCase() });
  }
  return out.slice(0, 40);
}

// ---------------------------------------------------------------------------------------------
// Negociação (Plataforma de Negociação / handshake)

export type NormalizedDispute = ChannelDispute;

const UP = (v: unknown) => {
  const t = typeof v === 'string' ? v.trim().toUpperCase() : '';
  return /^[A-Z][A-Z_]{1,60}$/.test(t) ? t : undefined;
};

/** metadata do HANDSHAKE_DISPUTE → negociação normalizada (sem fotos nem dados do cliente). */
export function ifoodDispute(meta: unknown): NormalizedDispute | null {
  const m = (meta ?? {}) as Record<string, unknown>;
  const id = typeof m.disputeId === 'string' ? m.disputeId.trim().slice(0, 100) : '';
  if (!id) return null;
  const inner = (m.metadata ?? {}) as Record<string, unknown>;
  const alternatives: DisputeAlternative[] = [];
  for (const a of Array.isArray(m.alternatives) ? m.alternatives : []) {
    const x = (a ?? {}) as Record<string, unknown>;
    const altId = typeof x.id === 'string' ? x.id.slice(0, 100) : '';
    const type = UP(x.type);
    if (!altId || !type) continue;
    const md = (x.metadata ?? {}) as Record<string, unknown>;
    const max = (md.maxAmount ?? {}) as { value?: unknown };
    const cents = Number(max.value);
    const minutes = (
      Array.isArray(md.allowedsAdditionalTimeInMinutes)
        ? md.allowedsAdditionalTimeInMinutes
        : Array.isArray(md.allowedAdditionalTimeInMinutes)
          ? md.allowedAdditionalTimeInMinutes
          : []
    )
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0 && n <= 240)
      .slice(0, 10);
    const reasons = (
      Array.isArray(md.allowedsAdditionalTimeReasons)
        ? md.allowedsAdditionalTimeReasons
        : Array.isArray(md.additionalTimeReasons)
          ? md.additionalTimeReasons
          : []
    )
      .map((r) => UP(r))
      .filter((r): r is string => !!r)
      .slice(0, 10);
    alternatives.push({
      id: altId,
      type,
      ...(Number.isInteger(cents) && cents > 0 ? { maxAmount: fromCents(cents) } : {}),
      ...(minutes.length ? { minutes } : {}),
      ...(reasons.length ? { reasons } : {}),
    });
  }
  const reasons = (
    Array.isArray(inner.acceptCancellationReasons)
      ? inner.acceptCancellationReasons
      : Array.isArray(m.acceptCancellationReasons)
        ? m.acceptCancellationReasons
        : []
  )
    .map((r) => UP(r))
    .filter((r): r is string => !!r)
    .slice(0, 20);
  const message = typeof m.message === 'string' ? m.message.trim().slice(0, 1000) : '';
  const expiresAt = validIso(typeof m.expiresAt === 'string' ? m.expiresAt : undefined);
  const timeout = UP(m.timeoutAction);
  return {
    externalId: id,
    kind: UP(m.action) ?? 'CANCELLATION',
    ...(message ? { message } : {}),
    ...(expiresAt ? { expiresAt } : {}),
    ...(timeout ? { timeoutAction: timeout } : {}),
    alternatives: alternatives.slice(0, 10),
    acceptReasons: reasons,
  };
}

/** metadata do HANDSHAKE_SETTLEMENT → qual negociação e como terminou. */
export function ifoodSettlement(meta: unknown): ChannelSettlement | null {
  const m = (meta ?? {}) as Record<string, unknown>;
  const id = typeof m.disputeId === 'string' ? m.disputeId.trim().slice(0, 100) : '';
  if (!id) return null;
  return { externalId: id, outcome: UP(m.status) ?? UP(m.action) ?? 'SETTLED' };
}

/**
 * metadata do ORDER_PATCHED → o que o cliente mudou (`changes[].changeType`: ADD_ITEMS,
 * DELETE_ITEMS, EDIT_ITEMS). Só os tipos: sem itens, valores nem dados do cliente.
 */
export function ifoodPatchChanges(meta: unknown): string[] {
  const m = (meta ?? {}) as Record<string, unknown>;
  const list = Array.isArray(m.changes) ? m.changes : [];
  const out = list
    .map((c) => UP((c as { changeType?: unknown } | null)?.changeType))
    .filter((c): c is string => !!c);
  return [...new Set(out)].slice(0, 10);
}

/** Motivo padrão da recusa: "Dificuldades internas do restaurante" (a lista por pedido vem na Fase 3). */
export const IFOOD_DEFAULT_CANCEL_CODE = '509';

// ---------------------------------------------------------------------------------------------
// Pedido

type Num = number | string | null | undefined;

interface IfoodOption {
  id?: string;
  name?: string;
  externalCode?: string;
  quantity?: Num;
  unitPrice?: Num;
  price?: Num;
  addition?: Num;
  customizations?: IfoodOption[];
}

interface IfoodItem {
  id?: string;
  name?: string;
  externalCode?: string;
  unit?: string;
  quantity?: Num;
  unitPrice?: Num;
  price?: Num;
  optionsPrice?: Num;
  totalPrice?: Num;
  observations?: string;
  options?: IfoodOption[];
}

export interface IfoodOrder {
  id: string;
  displayId?: string;
  orderType?: string;
  orderTiming?: string;
  createdAt?: string;
  preparationStartDateTime?: string;
  extraInfo?: string;
  merchant?: { id?: string; name?: string };
  customer?: {
    name?: string;
    documentNumber?: string;
    phone?: { number?: string; localizer?: string };
  };
  items?: IfoodItem[];
  benefits?: {
    value?: Num;
    target?: string;
    sponsorshipValues?: { name?: string; value?: Num }[];
  }[];
  total?: {
    subTotal?: Num;
    deliveryFee?: Num;
    benefits?: Num;
    orderAmount?: Num;
    additionalFees?: Num;
  };
  additionalFees?: { type?: string; value?: Num }[];
  payments?: {
    prepaid?: Num;
    pending?: Num;
    methods?: {
      value?: Num;
      method?: string;
      type?: string;
      prepaid?: boolean;
      card?: { brand?: string };
      cash?: { changeFor?: Num };
    }[];
  };
  delivery?: {
    deliveredBy?: string;
    deliveryDateTime?: string;
    pickupCode?: string;
    observations?: string;
    deliveryAddress?: {
      formattedAddress?: string;
      streetName?: string;
      streetNumber?: string;
      neighborhood?: string;
      city?: string;
      complement?: string;
      reference?: string;
      coordinates?: { latitude?: Num; longitude?: Num };
    };
  };
  takeout?: { takeoutDateTime?: string };
  indoor?: { deliveryDateTime?: string; table?: string };
  schedule?: { deliveryDateTimeStart?: string; deliveryDateTimeEnd?: string };
}

/** Reais do iFood (número) → centavos inteiros, sem erro de ponto flutuante. */
export function ifoodCents(v: Num): number {
  const n = typeof v === 'string' ? Number(v) : (v ?? 0);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}
const money = (v: Num) => fromCents(Math.max(0, ifoodCents(v)));
const cut = (v: string | undefined | null, max: number) => {
  const t = v?.trim();
  return t ? t.slice(0, max) : undefined;
};
const qtyOf = (v: Num) => {
  const n = typeof v === 'string' ? Number(v) : (v ?? 1);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 1000) / 1000 : 1;
};

const METHOD: Record<string, ExternalPayment['method']> = {
  CREDIT: 'credit',
  DEBIT: 'debit',
  PIX: 'pix',
  CASH: 'cash',
  MEAL_VOUCHER: 'voucher',
  FOOD_VOUCHER: 'voucher',
  GIFT_CARD: 'voucher',
};

function options(list: IfoodOption[] | undefined, depth = 0): ExternalOption[] {
  if (!list?.length || depth > 2) return [];
  return list.flatMap((op) => {
    const q = qtyOf(op.quantity);
    // Order API: price = quantity x (unitPrice + addition). O `addition` é o valor a mais do
    // complemento e entra no preço de cada um.
    const unit =
      op.unitPrice !== undefined && op.unitPrice !== null
        ? ifoodCents(op.unitPrice) + ifoodCents(op.addition)
        : Math.round(ifoodCents(op.price ?? op.addition) / q);
    const self: ExternalOption = {
      ...(cut(op.id, 100) ? { externalId: cut(op.id, 100) } : {}),
      ...(cut(op.externalCode, 100) ? { externalCode: cut(op.externalCode, 100) } : {}),
      name: cut(op.name, 200) ?? 'Complemento',
      quantity: q,
      unitPrice: fromCents(Math.max(0, unit)),
    };
    return [self, ...options(op.customizations, depth + 1)];
  });
}

/**
 * O iFood manda a quantidade do complemento da linha inteira (2 lanches com 1 bacon cada chegam
 * como "Bacon ×2", price 4 = optionsPrice da linha). O pedido normalizado guarda por unidade do
 * item, como o Open Delivery e o Rappi (0.322): sem isso o pedido mostrava "2x Bacon" em cada lanche
 * e a diferença para o preço do cardápio saía errada. Só divide quando a conta fecha inteira; por
 * peso, o complemento já é da pesagem.
 */
function perItem(list: ExternalOption[], itemQty: number, isKg: boolean): ExternalOption[] {
  if (isKg || itemQty <= 1 || !Number.isInteger(itemQty)) return list;
  return list.map((op) => {
    const each = op.quantity / itemQty;
    return Number.isInteger(each) && each >= 1 ? { ...op, quantity: each } : op;
  });
}

function item(i: IfoodItem): ExternalItem {
  const quantity = qtyOf(i.quantity);
  const isKg = i.unit?.toUpperCase() === 'KG';
  // O total da linha é o que vale (item + complementos, como o iFood cobrou).
  const total =
    i.totalPrice !== undefined && i.totalPrice !== null
      ? ifoodCents(i.totalPrice)
      : ifoodCents(i.price) + ifoodCents(i.optionsPrice);
  return {
    ...(cut(i.id, 100) ? { externalId: cut(i.id, 100) } : {}),
    ...(cut(i.externalCode, 100) ? { externalCode: cut(i.externalCode, 100) } : {}),
    name: cut(i.name, 200) ?? 'Item do iFood',
    quantity,
    unit: isKg ? 'kg' : 'un',
    unitPrice: fromCents(Math.max(0, Math.round(total / quantity))),
    total: fromCents(Math.max(0, total)),
    ...(cut(i.observations, 500) ? { notes: cut(i.observations, 500) } : {}),
    options: perItem(options(i.options).slice(0, 100), quantity, isKg),
  };
}

function discounts(o: IfoodOrder): ExternalDiscount[] {
  const out: ExternalDiscount[] = [];
  for (const b of o.benefits ?? []) {
    const target = b.target?.toUpperCase() === 'DELIVERY_FEE' ? 'delivery' : 'items';
    const parts = (b.sponsorshipValues ?? []).filter((s) => ifoodCents(s.value) > 0);
    if (!parts.length) {
      // Sem quem paga: o iFood manda sempre; se faltar, conta como do iFood (não mexe na receita).
      if (ifoodCents(b.value) > 0) out.push({ amount: money(b.value), sponsor: 'channel', target });
      continue;
    }
    for (const s of parts) {
      const who = s.name?.toUpperCase();
      out.push({
        amount: money(s.value),
        // CHAIN fica como custo da loja: a Order API diz que o iFood cobra esse benefício do
        // parceiro na conciliação, então ele não é dinheiro que volta no repasse.
        sponsor: who === 'MERCHANT' || who === 'CHAIN' ? 'merchant' : 'channel',
        target,
        ...(who ? { description: `Benefício ${who}` } : {}),
      });
    }
  }
  return out.slice(0, 20);
}

function payments(o: IfoodOrder): ExternalPayment[] {
  return (o.payments?.methods ?? [])
    .filter((m) => ifoodCents(m.value) > 0)
    .slice(0, 10)
    .map((m) => {
      const prepaid = m.prepaid ?? m.type?.toUpperCase() === 'ONLINE';
      const change = ifoodCents(m.cash?.changeFor);
      return {
        prepaid,
        method: METHOD[m.method?.toUpperCase() ?? ''] ?? 'other',
        amount: money(m.value),
        ...(cut(m.card?.brand, 40) ? { brand: cut(m.card?.brand, 40) } : {}),
        ...(change > 0 ? { changeFor: fromCents(change) } : {}),
      };
    });
}

function addMinutes(iso: string | undefined, min: number) {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t + min * 60_000).toISOString() : undefined;
}

const validIso = (v?: string) => (v && Number.isFinite(Date.parse(v)) ? v : undefined);

/** Pedido do iFood (GET /orders/{id}) → pedido normalizado. */
export function ifoodToExternal(o: IfoodOrder): ExternalOrder {
  const type = o.orderType?.toUpperCase();
  const fulfillment =
    type === 'TAKEOUT'
      ? 'takeout'
      : type === 'DINE_IN' || type === 'INDOOR'
        ? 'dine_in'
        : 'delivery';
  const scheduled = o.orderTiming?.toUpperCase() === 'SCHEDULED';
  const createdAt = validIso(o.createdAt) ?? new Date().toISOString();
  const prepareFrom = validIso(o.preparationStartDateTime);
  const scheduledFor = scheduled
    ? validIso(
        o.schedule?.deliveryDateTimeStart ??
          o.takeout?.takeoutDateTime ??
          o.indoor?.deliveryDateTime ??
          o.delivery?.deliveryDateTime,
      )
    : undefined;
  const a = o.delivery?.deliveryAddress;
  const street = [a?.streetName, a?.streetNumber].filter(Boolean).join(', ');
  const addressText =
    cut(a?.formattedAddress, 400) ??
    cut([street, a?.neighborhood, a?.city].filter(Boolean).join(' - '), 400);
  const lat = Number(a?.coordinates?.latitude);
  const lng = Number(a?.coordinates?.longitude);
  const doc = normalizeDocument(o.customer?.documentNumber);
  const fees =
    o.total?.additionalFees !== undefined && o.total?.additionalFees !== null
      ? ifoodCents(o.total.additionalFees)
      : (o.additionalFees ?? []).reduce((n, f) => n + ifoodCents(f.value), 0);
  const notes = [o.extraInfo, o.delivery?.observations, o.indoor?.table && `Mesa ${o.indoor.table}`]
    .map((x) => x?.trim())
    .filter(Boolean)
    .join(' · ');
  const ext: ExternalOrder = {
    channel: 'ifood',
    externalId: o.id,
    displayCode: cut(o.displayId, 40) ?? o.id.slice(0, 8),
    storeId: (o.merchant?.id ?? '').toLowerCase(),
    createdAt,
    fulfillment,
    timing: scheduled ? 'scheduled' : 'immediate',
    ...(scheduledFor ? { scheduledFor } : {}),
    ...(prepareFrom ? { prepareFrom } : {}),
    // Retirada e consumo no local: quem entrega é o restaurante.
    deliveredBy:
      fulfillment === 'delivery' && o.delivery?.deliveredBy?.toUpperCase() !== 'MERCHANT'
        ? 'channel'
        : 'merchant',
    customer: {
      name: cut(o.customer?.name, 120) ?? '',
      ...(cut(o.customer?.phone?.number, 40) ? { phone: cut(o.customer?.phone?.number, 40) } : {}),
      ...(cut(o.customer?.phone?.localizer, 40)
        ? { phoneLocator: cut(o.customer?.phone?.localizer, 40) }
        : {}),
      ...(documentKind(doc) ? { taxDocument: doc } : {}),
    },
    ...(fulfillment === 'delivery' && addressText
      ? {
          address: {
            text: addressText,
            ...(cut(a?.complement, 200) ? { complement: cut(a?.complement, 200) } : {}),
            ...(cut(a?.reference, 200) ? { reference: cut(a?.reference, 200) } : {}),
            ...(Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)
              ? { lat, lng }
              : {}),
          },
        }
      : {}),
    items: (o.items ?? []).slice(0, 200).map(item),
    totals: {
      subtotal: money(o.total?.subTotal),
      deliveryFee: money(o.total?.deliveryFee),
      serviceFee: '0.00',
      total: money(o.total?.orderAmount),
    },
    discounts: discounts(o),
    payments: payments(o),
    ...(notes ? { notes: notes.slice(0, 1000) } : {}),
    ...(cut(o.delivery?.pickupCode, 40) ? { pickupCode: cut(o.delivery?.pickupCode, 40) } : {}),
    deadlines: {
      confirmBy: addMinutes(
        scheduled ? (prepareFrom ?? createdAt) : createdAt,
        IFOOD_CONFIRM_MINUTES,
      ),
    },
  };
  // Taxas do iFood (additionalFees, ex.: SMALL_ORDER_FEE): a Order API diz que são receita do
  // iFood e não entram na nota da loja. Fora do total do Comandou (nem acréscimo, nem pago no app,
  // nem venda no DRE, nem "outras despesas" da NFC-e). Exceção: o que o cliente paga NA ENTREGA
  // inclui a taxa (payments.pending), e o entregador da loja recebe esse valor. Se o total sem a
  // taxa ficar abaixo do que se cobra na entrega, só a diferença entra como acréscimo, para o
  // "cobrar na entrega" e o troco baterem com o que o cliente vai pagar (o iFood desconta essa
  // taxa no repasse). Com cupom do iFood maior que a taxa, nada entra: o pago no app já sai menor.
  const due = ext.payments.filter((p) => !p.prepaid).reduce((n, p) => n + toCents(p.amount), 0);
  const short = due - toCents(comandouTotals(ext).total);
  if (fees > 0 && short > 0) ext.totals.serviceFee = fromCents(Math.min(fees, short));
  return ext;
}
