import type {
  BirthdayGiftKind,
  BirthdayTheme,
  ChargeRule,
  DisputeAlternative,
  DriverStatus,
  ItemStatus,
  OrderChannel,
  OnlineChargeStatus,
  OptionGroupKind,
  OrderStatus,
  PaymentMethod,
  PaymentTerms,
  PixKeyType,
  PixReceiptStatus,
  PaymentStatus,
  WeightRules,
} from '@comandou/shared';

export interface MenuOption {
  id: string;
  name: string;
  priceDelta: string;
  /** Já vem marcada ao abrir o item. */
  isDefault?: boolean;
  /** Linha curta embaixo do nome (cardápio online). */
  description?: string | null;
  /** Miniatura da opção (cardápio online). */
  imageUrl?: string | null;
  /** Complemento com ficha técnica sem estoque: aparece, mas não dá para escolher. */
  stockOut?: boolean;
}
export interface MenuGroup {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  /** Adicional, tamanho, sabores (pizza) ou retirar ingrediente. */
  kind?: OptionGroupKind;
  /** Como cobra as opções escolhidas: soma, a mais cara ou a média. */
  charge?: ChargeRule;
  /** A mesma opção pode ser escolhida mais de uma vez (contador + e − no cardápio). */
  allowRepeat?: boolean;
  options: MenuOption[];
}
export interface MenuProduct {
  id: string;
  name: string;
  description: string | null;
  price: string;
  /** Esgotado à mão ou sem estoque pela ficha técnica: não vende. */
  soldOut: boolean;
  /** Sem estoque pela ficha técnica (algum insumo acabou). */
  stockOut?: boolean;
  sectorId: string | null;
  imageId?: string | null;
  code?: string | null;
  soldByWeight?: boolean;
  /** Tara em kg ("0.020") descontada do peso da balança. */
  weightTare?: string;
  /** Escolha do peso no cardápio online (null = padrão). */
  weightRules?: WeightRules | null;
  minNoticeHours?: number | null;
  /**
   * Pontos de fidelidade que o item rende numa venda da equipe (só no `/menu` da equipe). null =
   * programa desligado, de carimbos, que não conta vendas da equipe, ou item por peso sem número fixo.
   */
  points?: number | null;
  optionGroups: MenuGroup[];
}
export interface MenuCategory {
  id: string;
  name: string;
  imageId?: string | null;
  products: MenuProduct[];
}

export interface StoreSettings {
  enabled: boolean;
  isOpen: boolean;
  autoAccept: boolean;
  acceptsDelivery: boolean;
  acceptsPickup: boolean;
  deliveryFee: string;
  minOrder: string;
  etaMin: number;
  etaMax: number;
  about: string | null;
  address: string | null;
  whatsapp: string | null;
  city: string | null;
  state: string | null;
  coverImageId: string | null;
  logoImageId: string | null;
  theme: 'auto' | 'light' | 'dark';
  headline: string | null;
  featuredTitle: string | null;
  accountsEnabled: boolean;
  showPopular: boolean;
  chatEnabled: boolean;
  chatGreeting: string | null;
  /** Identidade visual: cores em #rrggbb (null = cores do Comandou). */
  brandColor: string | null;
  accentColor: string | null;
  fontStyle: 'padrao' | 'sistema' | 'classica' | 'arredondada';
  cornerStyle: 'padrao' | 'reto' | 'arredondado';
  faviconImageId: string | null;
  brandStaffApp: boolean;
  /** Horário de funcionamento: fora dele a loja fecha sozinha. */
  hoursEnabled: boolean;
  hours: StoreHour[];
  /** Encomenda pelo cardápio: até quantos dias para frente e a antecedência mínima (min). */
  scheduleEnabled: boolean;
  scheduleDays: number;
  scheduleLeadMin: number;
  /** Pix pelo cardápio (chave da loja, sem banco): o cliente paga pelo QR Code e manda o comprovante. */
  pixEnabled: boolean;
  pixKeyType: PixKeyType | null;
  pixKey: string | null;
  pixName: string | null;
  pixCity: string | null;
  /** Ponto da loja no mapa (Entregas › Áreas de entrega). */
  storeLat?: string | null;
  storeLng?: string | null;
  /** Pedido pelo QR Code da mesa só com o celular no restaurante (ponto da loja no mapa). */
  tableCheckLocation: boolean;
  /** Pedido da mesa pronto: o cliente busca no balcão (em vez de o garçom levar). */
  tableSelfPickup: boolean;
  /** Aba Perfil no cardápio da mesa (pede as contas ligadas). */
  tableAccount: boolean;
  /** Cupons da conta no pedido da mesa (pede o Perfil na mesa). */
  tableCoupons: boolean;
  /** Recebe pedido agora (botão "aberta" + horário). Só na leitura. */
  openNow?: boolean;
}
/** Um turno do dia (0 = domingo). close menor que open = vira a meia-noite. */
export interface StoreHour {
  day: number;
  open: string;
  close: string;
}

export interface StoreBanner {
  id: string;
  title: string;
  subtitle: string | null;
  tag: string | null;
  cta: string | null;
  imageId: string | null;
  imageUrl: string | null;
  targetType: 'none' | 'product' | 'category';
  targetId: string | null;
  active: boolean;
  position: number;
  /** Vídeo curto no lugar da imagem (a imagem vira a capa). */
  videoId: string | null;
  videoUrl: string | null;
  /** Período no ar (vazio = sempre). */
  startsAt: string | null;
  endsAt: string | null;
  /** Para quem aparece no Início novo. */
  audience: BannerAudience;
}
export type BannerAudience = 'all' | 'salao' | 'delivery';

export interface CustomerRow {
  id: string;
  name: string;
  /** Avatar desenhado que o cliente escolheu no cardápio (null = não escolheu). */
  avatar?: string | null;
  /** Foto que o cliente pôs no perfil. */
  photoUrl?: string | null;
  phone: string;
  email: string | null;
  marketingOptIn: boolean;
  blocked: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  orders: number;
  spent: string;
  lastOrderAt: string | null;
  /** Item que o cliente mais pede (null = ainda não pediu). */
  topItem?: string | null;
  /** CPF/CNPJ (só números), quando informado. */
  document?: string | null;
  /** Aniversário (dia e mês), quando informado. */
  birthDay?: number | null;
  birthMonth?: number | null;
}
export interface CustomerList {
  summary: {
    total: number;
    new30: number;
    active30: number;
    /** Total gasto e ticket médio dos pedidos de clientes com conta (sem cancelados). */
    spent?: string;
    avgTicket?: string;
  };
  customers: CustomerRow[];
}
export interface CustomerDetail {
  id: string;
  name: string;
  avatar?: string | null;
  photoUrl?: string | null;
  phone: string;
  email: string | null;
  marketingOptIn: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  staffNotes: string | null;
  blocked: boolean;
  /** CPF ou CNPJ e inscrição estadual (destinatário da nota fiscal). */
  document?: string | null;
  stateRegistration?: string | null;
  ieIndicator?: 1 | 2 | 9 | null;
  /** Aniversário: dia e mês, ano opcional. */
  birthDay?: number | null;
  birthMonth?: number | null;
  birthYear?: number | null;
  /** O cliente (ou a equipe) pediu para não mandar o parabéns. */
  birthdayOptOut?: boolean;
  /** Parabéns dos últimos anos (o mais novo primeiro). */
  greetings?: BirthdayGreeting[];
  addresses: {
    id: string;
    label: string | null;
    street: string;
    number: string;
    district: string;
    complement: string | null;
    reference: string | null;
    isDefault: boolean;
  }[];
  orders: {
    id: string;
    number: number;
    status: string;
    channel: string;
    total: string;
    createdAt: string;
  }[];
  stats: {
    orders: number;
    spent: string;
    avgTicket: string;
    firstOrderAt: string | null;
    lastOrderAt: string | null;
  };
  favorites: {
    name: string;
    quantity: number;
    spent: string;
    orders: number;
    category: string | null;
    lastAt: string;
  }[];
  /** Leituras do perfil (gráficos da ficha), sem pedidos cancelados. */
  insights: {
    categories: { name: string; quantity: number; spent: string }[];
    /** Últimos 12 meses, do mais antigo ao atual ("2026-11"). */
    months: { month: string; orders: number; spent: string }[];
    channels: { channel: string; orders: number; spent: string }[];
    /** 0 = domingo. */
    weekdays: { day: number; orders: number }[];
    hours: { hour: number; orders: number }[];
    payments: { method: string; amount: string; count: number }[];
  };
}

export type BirthdayGreetingStatus = 'queued' | 'sending' | 'sent' | 'failed';
export interface BirthdayGreeting {
  id: string;
  year: number;
  status: BirthdayGreetingStatus;
  lastError: string | null;
  giftKind: BirthdayGiftKind;
  giftPoints: number | null;
  giftText: string | null;
  /** Último dia em que o presente em texto vale ("2026-03-17"). Só na ficha. */
  giftUntil?: string | null;
  sentAt: string | null;
  createdAt: string;
}

/** Clientes › Aniversários (GET /birthdays). */
export interface BirthdaySettings {
  enabled: boolean;
  sendHour: number;
  theme: BirthdayTheme;
  artLine: string;
  /** null = o texto padrão (defaultMessage). */
  message: string | null;
  giftKind: BirthdayGiftKind;
  giftPoints: number | null;
  giftText: string | null;
  giftDays: number;
  updatedAt?: string | null;
  defaultMessage: string;
}
export interface BirthdayOverview {
  settings: BirthdaySettings;
  whatsapp: { ready: boolean; reason: 'ok' | 'off' | 'meta' | 'plan' | 'server' };
  loyaltyEnabled: boolean;
  loyaltyMode: 'points' | 'stamps';
  timezone: string;
  /** "2026-11-26", no fuso do restaurante. */
  today: string;
  stats: { total: number; withBirthday: number; optedOut: number };
  upcoming: {
    id: string;
    name: string;
    day: number;
    month: number;
    year: number | null;
    optOut: boolean;
    blocked: boolean;
    inDays: number;
    status: BirthdayGreetingStatus | null;
  }[];
  history: (Omit<BirthdayGreeting, 'createdAt'> & {
    customerId: string;
    name: string;
    createdAt: string;
  })[];
}

export interface OrderItem {
  id: string;
  productId: string;
  name: string;
  quantity: string;
  /** 'kg' quando o item foi vendido por peso (a quantidade é o peso). */
  unit?: 'un' | 'kg';
  unitPrice: string;
  total: string;
  notes: string | null;
  status: ItemStatus;
  sectorId: string | null;
  startedAt: string | null;
  readyAt: string | null;
  /** Foto atual do produto (null se não tiver). */
  imageId?: string | null;
  options: { id: string; name: string; priceDelta: string }[];
  /** Motivo do cancelamento do item (status cancelled). */
  cancelReason?: string | null;
}
export interface Payment {
  id: string;
  /** 'app' = pago dentro do aplicativo de delivery (fora da gaveta, sem sessão de caixa). */
  method: PaymentMethod | 'app';
  amount: string;
  tendered: string | null;
  refundedAmount: string;
  cashSessionId: string | null;
  createdAt: string;
  createdByName: string | null;
  appChannel?: string | null;
  appMethod?: PaymentMethod | null;
  appBrand?: string | null;
}
/** Recompensa ou cupom usado no pedido; cupom de entrega grátis zera o frete (não é desconto). */
export interface OrderPerk {
  kind: 'reward' | 'coupon';
  name: string;
  discount: string;
  freeDelivery: boolean;
}
export interface Order {
  id: string;
  number: number;
  channel: OrderChannel;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  subtotal: string;
  discount: string;
  surcharge: string;
  deliveryFee: string;
  total: string;
  paidAmount: string;
  balance: string;
  tabId: string | null;
  tabNumber: number | null;
  tableLabel: string | null;
  customerName: string | null;
  customerPhone: string | null;
  deliveryAddress: string | null;
  /** Pino que o cliente confirmou no mapa. */
  deliveryLat?: string | null;
  deliveryLng?: string | null;
  /** CPF/CNPJ na nota, informado no pagamento. */
  taxDocument?: string | null;
  notes: string | null;
  cancelReason: string | null;
  /** Concluído "a receber" (fiado): quando e por quê. */
  receivableAt?: string | null;
  receivableReason?: string | null;
  /** Vendido fiado: quem deve, o WhatsApp (com 55) e quando combinou de pagar. */
  fiadoName?: string | null;
  fiadoPhone?: string | null;
  fiadoDueAt?: string | null;
  fiadoAt?: string | null;
  /** staff = lançado pela equipe; online = cardápio online; app = aplicativo de delivery. */
  source?: 'staff' | 'online' | 'app';
  /** Aplicativo de delivery (iFood, Keeta…) e o código curto que o cliente vê nele. */
  appChannel?: string | null;
  externalCode?: string | null;
  deliveredBy?: 'merchant' | 'channel' | null;
  scheduledFor?: string | null;
  /** Pedido de aplicativo em análise: até quando aceitar (depois o aplicativo cancela sozinho). */
  appConfirmBy?: string | null;
  /** Negociação do cliente esperando resposta: até quando dá para responder. */
  appDisputeUntil?: string | null;
  /** Entregador do aplicativo: em que pé está (null = não chamado / sem aviso). */
  appDriverStatus?: DriverStatus | null;
  /** Só no detalhe: dados do aplicativo e as ações mandadas a ele. */
  app?: AppOrderInfo | null;
  paymentHint?: PaymentMethod | null;
  changeFor?: string | null;
  acceptedAt?: string | null;
  /** Pix pelo cardápio: situação do comprovante (null = não é pago assim). */
  pixStatus?: PixReceiptStatus | null;
  /** Pedido de mesa que já chegou na mesa ("Entreguei" do garçom ou "Já peguei" do cliente). */
  servedAt?: string | null;
  /** Último comprovante mandado (vem na lista, para o selo do cartão no PDV). */
  pixReceipt?: PixReceipt | null;
  /** Todos os comprovantes (só no detalhe do pedido), o mais novo primeiro. */
  pixReceipts?: PixReceipt[];
  /** Pago pelo app (PagBank): 'card' ou 'pix'; null = não é pago assim. Só no detalhe. */
  payOnline?: 'card' | 'pix' | null;
  /** Tentativas de pagamento pelo app (só no detalhe), a mais antiga primeiro. */
  onlineCharges?: OnlineCharge[];
  version: number;
  createdAt: string;
  items: OrderItem[];
  payments?: Payment[];
  history?: {
    from: OrderStatus | null;
    to: OrderStatus;
    reason: string | null;
    at: string;
    actorName: string | null;
  }[];
  /** Cliente da ficha (Nova venda ou conta do cardápio): o Fechar conta usa os pontos e cupons dele. */
  customerId?: string | null;
  /** Recompensa dos pontos ou cupom já usados no pedido (no máximo um). */
  perk?: OrderPerk | null;
}

export interface AppOrderInfo {
  channel: string;
  externalId: string;
  displayCode: string;
  channelStatus: string | null;
  deliveredBy: 'merchant' | 'channel';
  prepaid: boolean;
  paymentMethod: PaymentMethod | null;
  paymentBrand: string | null;
  customerTotal: string;
  channelDiscount: string;
  merchantDiscount: string;
  menuDifference: string | null;
  unlinkedItems: number;
  pickupCode: string | null;
  phoneLocator: string | null;
  confirmBy: string | null;
  /** Itens do pedido que chegaram sem vínculo com o cardápio. */
  unlinked: string[];
  /** Negociações do cliente (cancelar, reembolso, mais tempo), a mais nova primeiro. */
  disputes?: AppDispute[];
  actions: {
    id: string;
    action: string;
    status: 'pending' | 'sending' | 'sent' | 'confirmed' | 'failed';
    attempts: number;
    lastError: string | null;
    createdAt: string;
  }[];
}

export interface AppDispute {
  id: string;
  channel: string;
  kind: string;
  message: string | null;
  expiresAt: string | null;
  timeoutAction: string | null;
  alternatives: DisputeAlternative[];
  acceptReasons: string[];
  status: 'open' | 'accepted' | 'rejected' | 'alternative' | 'settled';
  decidedAt: string | null;
  outcome: string | null;
  settledAt: string | null;
  createdAt: string;
}

export interface PixReceipt {
  id: string;
  status: 'submitted' | 'approved' | 'rejected' | 'replaced' | 'refunded';
  contentType: string;
  amount: string;
  createdAt: string;
  rejectReason: string | null;
  hasFile: boolean;
  reviewedAt?: string | null;
  reviewedByName?: string | null;
}

export interface Tab {
  id: string;
  number: number;
  status: 'open' | 'closed' | 'cancelled';
  customerName: string | null;
  tableId: string | null;
  tableLabel: string | null;
  openedAt: string;
  total: string;
  paid: string;
  balance: string;
  orderCount: number;
  billRequestedAt: string | null;
  /** A mesa mandou o comprovante do Pix da conta e o caixa ainda não conferiu. */
  pixReceiptAt?: string | null;
  /** Em quantas partes a mesa quer dividir a conta (marcado com "pediu a conta"). */
  billSplitParts?: number | null;
  /** Taxa de serviço da comanda (%), null = sem taxa; serviceFee = valor somado. */
  serviceFeePercent?: string | null;
  serviceFee?: string;
  orders?: Order[];
}

export type TableShape = 'square' | 'round' | 'rect';

export interface DiningTable {
  id: string;
  label: string;
  seats: number;
  area: string | null;
  position?: number;
  shape: TableShape;
  active: boolean;
  tabId: string | null;
  tabNumber: number | null;
  openedAt: string | null;
  tabTotal: string;
  tabPaid: string;
  tabCustomer: string | null;
  billRequestedAt: string | null;
  /** Comprovante do Pix da conta esperando o caixa conferir. */
  pixReceiptAt?: string | null;
  /** Próxima reserva marcada na mesa (nas próximas horas), ou o grupo que já chegou. */
  reservationId?: string | null;
  reservationName?: string | null;
  reservationAt?: string | null;
  reservationParty?: number | null;
  reservationStatus?: 'pending' | 'confirmed' | 'seated' | null;
}

export interface Sector {
  id: string;
  name: string;
  channels: OrderChannel[];
  warnAfterMin: number;
  lateAfterMin: number;
  active: boolean;
}

export interface CashRegister {
  id: string;
  name: string;
  active: boolean;
  openSessionId: string | null;
}

export interface CashSession {
  id: string;
  number: number;
  status: 'open' | 'closed';
  registerId: string;
  registerName: string;
  openingAmount: string;
  openedAt: string;
  closedAt: string | null;
  openedByName: string | null;
  closedByName?: string | null;
  expected: Record<PaymentMethod, string>;
  closedExpected?: Record<PaymentMethod, string> | null;
  counted?: Record<PaymentMethod, string> | null;
  difference: string | null;
  /** Fechada: contado − esperado de cada forma que não bateu ({} = tudo certo). Aberta: null. */
  differences?: Partial<Record<PaymentMethod, string>> | null;
  closingNote?: string | null;
  byKind?: { kind: string; method: PaymentMethod; count: number; total: string }[];
  /** Pago dentro dos aplicativos enquanto o caixa esteve aberto (fora da gaveta). */
  appSales?: { channel: string; orders: number; total: string }[];
  movements?: {
    id: string;
    kind: 'opening' | 'sale' | 'supply' | 'withdrawal' | 'refund';
    method: PaymentMethod;
    amount: string;
    note: string | null;
    orderNumber: number | null;
    createdAt: string;
    createdByName: string | null;
  }[];
}

export interface CashTimelineEvent {
  id: string;
  at: string;
  kind: 'opening' | 'sale' | 'supply' | 'withdrawal' | 'refund';
  sessionId: string;
  sessionNumber: number;
  registerName: string;
  orderId: string | null;
  orderNumber: number | null;
  channel: string | null;
  deliveryFee: string;
  discount: string;
  amounts: Record<PaymentMethod, string>;
  note: string | null;
  createdByName: string | null;
  orderPaid: boolean;
  fiscal: { id: string; status: string; kind: string } | null;
  /** Quem registrou o recebimento. */
  createdById?: string | null;
  orderTotal?: string | null;
  customerName?: string | null;
  tabNumber?: number | null;
  tableLabel?: string | null;
  launchedByName?: string | null;
  /** Troco devolvido em dinheiro. */
  change?: string;
}

/** Linha do tempo do caixa: um terminal ou todos os caixas abertos. */
export interface CashTimeline {
  sessions: Pick<
    CashSession,
    | 'id'
    | 'number'
    | 'status'
    | 'registerId'
    | 'registerName'
    | 'openingAmount'
    | 'openedAt'
    | 'closedAt'
    | 'openedByName'
  >[];
  totals: {
    sold: string;
    deliveryFees: string;
    surcharges: string;
    moved: string;
    closedOrders: number;
    supplies: string;
    withdrawals: string;
  };
  events: CashTimelineEvent[];
}

// ---------------------------------------------------------------- Etapa 4 (retaguarda)
export interface Member {
  id: string;
  name: string;
  email: string;
  role: string;
  status: 'active' | 'revoked';
  createdAt: string;
  lastSeenAt: string | null;
  /** Primeira vez que usou o sistema hoje, no fuso do restaurante (null = ainda não hoje). */
  workingSince?: string | null;
  /** A mesma conta também entra em outro restaurante: só a pessoa troca a senha. */
  sharedAccount: boolean;
  /** Papel com PIN (garçom, entregador, caixa, PDV, cozinha) com PIN para entrar. */
  hasPin?: boolean;
  /** 4 = PIN antigo (antes da 0.250), mais fácil de adivinhar: vale gerar um novo. */
  pinDigits?: 4 | 6 | null;
}

export type StockUnit = 'un' | 'kg' | 'g' | 'l' | 'ml';
export interface StockItem {
  id: string;
  /** IN-000001 (automático) ou o código que a loja usa. */
  code: string;
  barcode: string | null;
  name: string;
  unit: StockUnit;
  quantity: string;
  minQuantity: string;
  avgCost: string;
  allowNegative: boolean;
  active: boolean;
  low: boolean;
  stockValue: string;
  /** Agrupamento livre (Carnes, Hortifrúti, Bebidas…). */
  category: string | null;
  supplier: string | null;
  /** Última vez que o saldo foi conferido (contagem). */
  countedAt: string | null;
  /** Consumo médio por dia nas vendas dos últimos 30 dias; null = sem venda. */
  dailyUsage: string | null;
  /** Validade padrão dos lotes produzidos (dias). */
  shelfLifeDays: number | null;
  /** Rendimento da ficha de preparo, na unidade do insumo. */
  recipeYield: string;
  /** Produzido na casa (tem ficha de preparo). */
  hasPrep: boolean;
  /** Último custo de entrada (compra, recebimento ou produção) por unidade. */
  lastCost?: string | null;
  /** Quando o custo mudou pela última vez. */
  costChangedAt?: string | null;
}
/** Mudança de custo e o que ela recalculou (insumos, preparos e itens do cardápio). */
export interface CostChange {
  id: string | null;
  source: 'purchase' | 'receipt' | 'production' | 'manual' | 'prep_recipe';
  label: string | null;
  items: { id: string; name: string; unit: StockUnit; oldCost: string; newCost: string }[];
  products: {
    kind: 'product' | 'option';
    id: string;
    name: string;
    price: string;
    oldCost: string;
    newCost: string;
  }[];
  createdAt: string;
  createdByName?: string | null;
}
/** Onde um insumo é usado, com o custo atual de cada ficha. */
export interface StockUsage {
  preps: { id: string; name: string; unit: StockUnit; cost: string }[];
  menu: { kind: 'product' | 'option'; id: string; name: string; price: string; cost: string }[];
}
/** Sessão de inventário (contagem em lote). */
export interface StockCount {
  id: string;
  note: string;
  itemsCounted: number;
  itemsChanged: number;
  /** Diferença em R$ pelo custo médio (negativo = faltou). */
  valueDelta: string;
  createdAt: string;
  createdByName: string | null;
}
export interface PricingSettings {
  taxPercent: string;
  feePercent: string;
  fixedPercent: string;
  targetMargin: string;
}
export interface PricingProduct {
  id: string;
  name: string;
  categoryName: string;
  price: string;
  active: boolean;
  /** Custo da ficha técnica pelo custo médio atual (4 casas); null = sem ficha. */
  cost: string | null;
  hasRecipe: boolean;
  /** Algum insumo da ficha ainda sem custo (custo médio zero). */
  missingCost: boolean;
  /** Lucro desejado próprio; null = padrão do restaurante. */
  targetMargin: string | null;
  sold30: string;
  revenue30: string;
}
export interface PricingOption {
  id: string;
  name: string;
  groupName: string;
  price: string;
  active: boolean;
  cost: string | null;
  hasRecipe: boolean;
  missingCost: boolean;
}
export interface PricingData {
  settings: PricingSettings;
  products: PricingProduct[];
  options: PricingOption[];
  summary: { revenue30: string; cogs30: string; losses30: string };
}
export interface StockMovement {
  id: string;
  stockItemId: string;
  itemName: string;
  unit: StockUnit;
  kind: 'purchase' | 'adjustment' | 'sale' | 'sale_reversal' | 'loss' | 'production' | 'withdrawal';
  quantity: string;
  unitCost: string | null;
  balanceAfter: string;
  orderId: string | null;
  orderNumber: number | null;
  note: string | null;
  createdAt: string;
  createdByName: string | null;
  countId: string | null;
  /** Quantidade × custo do momento, em R$; null = entrada sem custo. */
  value: string | null;
  itemCode: string;
  receiptCode: string | null;
  receiptId: string | null;
  productionCode: string | null;
  lotCode: string | null;
}
export type StockLotStatus = 'available' | 'used' | 'discarded';
export interface StockLot {
  id: string;
  code: string;
  stockItemId: string;
  itemName: string;
  itemCode: string;
  unit: StockUnit;
  quantity: string;
  madeOn: string;
  expiresOn: string | null;
  status: StockLotStatus;
  origin: 'receipt' | 'production' | 'manual';
  receiptCode: string | null;
  receiptId: string | null;
  productionCode: string | null;
  note: string | null;
  createdAt: string;
  closedAt: string | null;
}
export interface StockReceipt {
  id: string;
  code: string;
  supplier: string | null;
  invoice: string | null;
  receivedOn: string;
  note: string | null;
  total: string;
  createdAt: string;
  createdByName: string | null;
  linesCount?: number;
  lines?: StockReceiptLine[];
}
export interface StockReceiptLine {
  id: string;
  stockItemId: string;
  itemName: string;
  unit: StockUnit;
  quantity: string;
  unitCost: string | null;
  enteredQuantity: string;
  enteredUnit: string;
  factor: string;
  lotCode: string | null;
  expiresOn: string | null;
  total: string | null;
}
export interface StockProduction {
  id: string;
  code: string;
  stockItemId: string;
  itemName: string;
  unit: StockUnit;
  quantity: string;
  totalCost: string | null;
  note: string | null;
  createdAt: string;
  createdByName: string | null;
  lotCode: string | null;
  expiresOn: string | null;
}
export interface StockFactor {
  id: string;
  code: string;
  name: string;
  unit: StockUnit;
  factor: string;
  stockItemId: string | null;
  itemName: string | null;
}
/** Linha da ficha de preparo: `itemId` (preparo) leva `quantity` de `stockItemId`. */
export interface PrepRecipeLine extends RecipeLine {
  itemId: string;
}
export interface RecipeLine {
  stockItemId: string;
  quantity: string;
}

export interface Courier {
  id: string;
  name: string;
  phone: string | null;
  userId: string | null;
  userName: string | null;
  active: boolean;
  /** Quando o link do entregador (sem login) foi gerado; null = sem link. */
  linkCreatedAt: string | null;
  /** Última vez que o link foi usado (volta a null quando o link é trocado ou desligado). */
  linkSeenAt?: string | null;
  /** Última vez que o entregador com login abriu o app. */
  appSeenAt?: string | null;
  /** Cor escolhida (#RRGGBB) no mapa e no calendário de pagamento; null = automática. */
  color?: string | null;
  /** O link atual pode ser copiado de novo (sem gerar outro). */
  linkCopyable?: boolean;
}
export interface Delivery {
  id: string;
  status: 'out' | 'delivered' | 'failed';
  orderId: string;
  orderNumber: number;
  orderStatus: OrderStatus;
  customerName: string | null;
  customerPhone: string | null;
  deliveryAddress: string | null;
  total: string;
  balance: string;
  paymentStatus: PaymentStatus;
  courierId: string;
  courierName: string;
  dispatchedAt: string;
  finishedAt: string | null;
  failureReason: string | null;
  lastLat: string | null;
  lastLng: string | null;
  lastLocationAt: string | null;
  /** Rumo em graus (0 = norte), velocidade em m/s e precisão em metros da última posição. */
  lastHeading: number | null;
  lastSpeed: number | null;
  lastAccuracy: number | null;
  paymentHint: string | null;
  changeFor: string | null;
  deliveryLat: string | null;
  deliveryLng: string | null;
  notes: string | null;
  /** Ganho do entregador gravado ao encerrar e, na rua, a estimativa se concluir. */
  courierPay?: string | null;
  payEstimate?: string | null;
  /** Distância estimada da corrida (linha reta × 1,3), em metros. */
  distanceM?: number | null;
  /** Acerto do entregador: pending = recebeu na porta e ainda não prestou contas no caixa. */
  collectStatus?: 'none' | 'pending' | 'settled';
  collectAmount?: string | null;
  collectMethod?: PaymentMethod | null;
  settledAt?: string | null;
}
/** Pedido pronto e sem entregador, que o motoboy pode pegar sozinho (aba Disponíveis). */
export interface AvailableRun {
  orderId: string;
  orderNumber: number;
  customerName: string | null;
  deliveryAddress: string | null;
  deliveryLat: string | null;
  deliveryLng: string | null;
  total: string;
  balance: string;
  paymentHint: string | null;
  /** Quando o pedido ficou pronto. */
  readyAt: string | null;
  items: number;
  /** Distância estimada da loja ao cliente, em metros. */
  distanceM: number | null;
  /** Quanto o entregador ganha se concluir. */
  payEstimate: string;
}
/** Perfil do entregador, com o score calculado pelo sistema (últimos 90 dias). */
export interface CourierProfile {
  name: string;
  phone: string | null;
  since: string;
  delivered: number;
  failed: number;
  today: number;
  km: number;
  avgMinutes: number | null;
  recent: { days: number; delivered: number; failed: number };
  score: number | null;
  level: 'novo' | 'excelente' | 'muito-bom' | 'bom' | 'atencao';
  completionPct: number | null;
  onTimePct: number | null;
}
/** O que cada entregador tem para acertar no caixa. */
export interface CourierCollection {
  courierId: string;
  courierName: string;
  total: string;
  deliveries: Delivery[];
}

export interface DeliveryZone {
  id: string;
  name: string;
  color: string;
  kind: 'polygon' | 'radius';
  polygon: [number, number][] | null;
  centerLat: string | null;
  centerLng: string | null;
  radiusM: number | null;
  fee: string;
  minOrder: string | null;
  etaMin: number | null;
  etaMax: number | null;
  active: boolean;
  position: number;
}

export interface PrintAgent {
  id: string;
  name: string;
  active: boolean;
  online: boolean;
  lastSeenAt: string | null;
  version: string | null;
  /** Impressoras escolhidas no aplicativo (null = versão antiga, que não conta). */
  printers: PrintAgentPrinter[] | null;
  /** O que está na fila do Windows desse computador agora (aplicativo 1.12 em diante). */
  spool?: PrintSpoolDoc[] | null;
  spoolAt?: string | null;
}
/** Documento na fila do Windows do computador (do Comandou ou de outro programa). */
export interface PrintSpoolDoc {
  printer: string;
  name: string;
  /** Trabalho do Comandou que esse documento é. */
  jobId?: string | null;
  status: string;
  at?: string | null;
  pages?: number | null;
  ours: boolean;
}
export interface PrintAgentPrinter {
  /** null = principal */
  target: string | null;
  label: string;
  kind: 'usb' | 'network' | 'bluetooth' | 'serial' | 'document' | 'none';
  /** Conferida pelo aplicativo sem imprimir (1.8 em diante): off = desligada ou desconectada. */
  state?: 'ok' | 'off';
}
export interface PrintJob {
  id: string;
  kind:
    'kitchen_ticket' | 'receipt' | 'delivery_slip' | 'test' | 'fiscal_receipt' | 'kitchen_cancel';
  target: string;
  /** cancelled = tirado da fila na tela Impressão */
  status: 'queued' | 'printing' | 'done' | 'failed' | 'cancelled';
  attempts: number;
  orderId: string | null;
  orderNumber: number | null;
  lastError: string | null;
  createdAt: string;
  doneAt: string | null;
  agentId: string | null;
  agentName: string | null;
  /** Impressora em que o computador mandou (aplicativo 1.6 em diante). */
  printerLabel: string | null;
  /** Falha que volta sozinha para a fila só a partir desta hora. */
  retryAt: string | null;
  /** Entregue à fila do Windows e ainda lá (impressora desligada, sem papel...): "Enviado". */
  spooled?: boolean;
}

/** Uma impressão do pedido (histórico dentro do pedido), com o texto que foi para o papel. */
export interface OrderPrint {
  id: string;
  kind: PrintJob['kind'];
  target: string;
  status: PrintJob['status'];
  createdAt: string;
  doneAt: string | null;
  lastError: string | null;
  printerLabel: string | null;
  agentName: string | null;
  byName: string | null;
  text: string;
  /** Parado na fila do Windows do computador: "Enviado". */
  spooled?: boolean;
}

export interface FinanceEntry {
  id: string;
  kind: 'payable' | 'receivable';
  description: string;
  category: string | null;
  counterparty: string | null;
  amount: string;
  dueDate: string;
  status: 'open' | 'paid' | 'cancelled';
  paidAt: string | null;
  paidMethod: string | null;
  cancelReason: string | null;
  overdue: boolean;
}
export interface FinanceSummary {
  payableOpen: string;
  payableOverdue: string;
  payableNext7: string;
  receivableOpen: string;
  receivableOverdue: string;
  receivableNext7: string;
  /** Mês financeiro pedido (ou o atual): vence, pago/recebido e o que falta nele. */
  month: FinanceMonthSummary;
}
export interface FinanceMonthSummary {
  from: string;
  to: string;
  monthStartDay: number;
  payableDue: string;
  paid: string;
  payableLeft: string;
  receivableDue: string;
  received: string;
  receivableLeft: string;
  sales: string;
  refunds: string;
  /** Taxas das maquininhas dos caixas fechados no período. */
  fees: string;
  net: string;
}
export interface FinanceSettings {
  monthStartDay: number;
  /** Hoje no fuso do restaurante (AAAA-MM-DD). */
  today: string;
  currentMonth: { from: string; to: string; year: number; month: number };
  /** Taxa e prazo de cada forma de pagamento (o salvo completado com o padrão). */
  paymentTerms: PaymentTerms;
}
export interface CashFlowDay {
  day: string;
  sales: string;
  refunds: string;
  received: string;
  paid: string;
  fees: string;
  expectedIn: string;
  expectedOut: string;
  net: string;
}
export interface Reconciliation {
  day: string;
  methods: {
    method: PaymentMethod;
    systemAmount: string;
    reconciliation: {
      informedAmount: string;
      difference: string;
      note: string | null;
      createdByName: string | null;
    } | null;
  }[];
}

export type FiscalStatus =
  | 'draft'
  | 'pending'
  | 'processing'
  | 'authorized'
  | 'rejected'
  | 'error'
  | 'cancelling'
  | 'cancelled'
  | 'discarded';
export type FiscalKind = 'nfce' | 'nfe';
export interface FiscalCompany {
  nome: string;
  nomeFantasia?: string | null;
  inscricaoEstadual: string;
  inscricaoMunicipal?: string | null;
  regimeTributario: 1 | 2 | 3 | 4;
  logradouro: string;
  numero: string;
  complemento?: string | null;
  bairro: string;
  municipio: string;
  uf: string;
  cep: string;
  email?: string | null;
  telefone?: string | null;
  /** CPF/CNPJ da contabilidade (alguns estados exigem). */
  contabilidade?: string | null;
  numeracao?: {
    nfceSerie?: number | null;
    nfceProximo?: number | null;
    nfeSerie?: number | null;
    nfeProximo?: number | null;
  } | null;
}
export interface FiscalSettings {
  enabled: boolean;
  /** own: token próprio da Focus; managed: o Comandou cadastrou a empresa (revenda). */
  mode: 'own' | 'managed';
  managedAvailable: boolean;
  company: FiscalCompany | null;
  focusRegistered: boolean;
  hasHomologToken: boolean;
  hasProdToken: boolean;
  cscHomolog: boolean;
  cscProd: boolean;
  certificateValidUntil: string | null;
  focusSyncedAt: string | null;
  environment: 'homologacao' | 'producao';
  cnpj: string | null;
  hasToken: boolean;
  tokenLast4: string | null;
  defaultCfop: string;
  defaultCode: string;
  defaultNcm: string | null;
  updatedAt: string | null;
  keyConfigured: boolean;
  nfeEnabled: boolean;
  nfceNature: string;
  nfeNature: string;
  additionalInfo: string | null;
  autoEmitNfce: boolean;
  /** Imprime o cupom da NFC-e na impressora do caixa quando a nota é autorizada. */
  printNfce: boolean;
  /** NFC-e em contingência offline quando a SEFAZ cai (vale no próximo salvar da empresa). */
  contingencyOffline: boolean;
  emailCustomer: boolean;
  /** CNPJ da credenciadora da maquininha do caixa (vai na nota de cartão). */
  cardAcquirer: string | null;
  /** Pix recebido no caixa: QR Code da hora (dynamic, código 17) ou fixo (static, código 20). */
  pixKind: 'static' | 'dynamic';
  /** O caixa pergunta bandeira e autorização do cartão mesmo fora dos estados que exigem. */
  cardDetails: boolean;
  /** O estado exige os dados do cartão na NFC-e (CE, GO, MT, PB, RN, RS). */
  paymentLink: boolean;
  regime: 1 | 2 | 3 | 4 | null;
  /** Reforma tributária do Simples (NT 2026.005): tpRegimeIBSCBS, cAtivSN, pIBSSN e pCBSSN. */
  ibsCbsRegime?: '1' | '2' | '3' | '4' | null;
  simplesActivity?: '01' | '02' | '03' | '04' | '90';
  simplesIbsRate?: string | null;
  simplesCbsRate?: string | null;
  /** IBS/CBS do regime normal: data da rejeição 1115 em produção e se já é obrigatório. */
  ibsCbs?: { from: string | null; required: boolean };
  receivedSyncedAt: string | null;
  /** Por onde saem as próximas notas de cada modelo (só o Super Admin troca). */
  provider?: { nfce: 'focus' | 'comandou'; nfe: 'focus' | 'comandou' };
  /** Emissor do Comandou: o que já foi enviado e o que falta (nunca o conteúdo). */
  own?: FiscalOwnState;
}
/** Reforma tributária e IBS/CBS (GET/PUT /fiscal/tax-reform): o dono e o contador. */
export interface FiscalTaxReform {
  regime: 1 | 2 | 3 | 4 | null;
  ibsCbsRegime: '1' | '2' | '3' | '4' | null;
  simplesActivity: '01' | '02' | '03' | '04' | '90';
  simplesIbsRate: string | null;
  simplesCbsRate: string | null;
  ibsCbs: { from: string | null; required: boolean };
}
export interface FiscalOwnState {
  /** O Comandou oferece o emissor próprio neste servidor (Super Admin ligou). */
  available: boolean;
  /** Série das notas do emissor do Comandou. */
  series: number;
  ibgeCode: string | null;
  certificate: boolean;
  certificateValidUntil: string | null;
  certificateSubject: string | null;
  cscHomolog: boolean;
  cscProd: boolean;
  pausedUntil: string | null;
  /** O que falta para emitir pelo emissor do Comandou, em palavras simples. */
  missing: string[];
  /** O mesmo, com o campo desta tela onde cada um se arruma (`focus` = data-search-id). */
  missingItems?: { key: string; text: string; focus: string | null }[];
  /** Apontado para a SEFAZ simulada (desenvolvimento). */
  simulated: boolean;
}
/** Problema da nota em palavras simples (antes do envio ou a recusa da SEFAZ explicada). */
export interface FiscalIssue {
  title: string;
  detail: string;
  fix?: 'recipient' | 'items' | 'rules' | 'settings' | 'payment' | 'certificate' | 'retry' | 'none';
  code?: string;
}
export interface FiscalRecipient {
  name?: string | null;
  cpf?: string | null;
  cnpj?: string | null;
  ie?: string | null;
  ieIndicator?: 1 | 2 | 9 | null;
  email?: string | null;
  phone?: string | null;
  street?: string | null;
  number?: string | null;
  complement?: string | null;
  district?: string | null;
  city?: string | null;
  state?: string | null;
  cep?: string | null;
}
export interface FiscalOperation {
  nature?: string;
  purpose?: '1' | '2' | '3' | '4';
  presence?: string;
  finalConsumer?: boolean;
  freight?: string;
  info?: string | null;
  referencedKey?: string | null;
  lineRules?: Record<string, string>;
}
export interface FiscalDocumentDetail extends FiscalDocument {
  operation: FiscalOperation | null;
  order: {
    id: string;
    number: number;
    channel: string;
    source: string;
    status: string;
    createdAt: string;
    subtotal: string;
    discount: string;
    surcharge: string;
    deliveryFee: string;
    total: string;
    customerName: string | null;
    customerPhone: string | null;
    deliveryAddress: string | null;
    customerId: string | null;
    paid: string;
    change: string;
  } | null;
  nature: string | null;
  presence: string | null;
  localDestino: string | null;
  info: string | null;
  items: {
    number: number;
    name: string;
    quantity: string;
    unitPrice: string;
    total: string;
    discount: string | null;
    other: string | null;
    freight: string | null;
    ncm: string | null;
    cest: string | null;
    cfop: string;
    cst: string;
    origin: string;
    pisCst: string | null;
    cofinsCst: string | null;
    icmsValue: string;
    ipiValue: string;
    cbsValue: string | null;
    ibsValue: string | null;
    approxTaxes: string | null;
    itemId: string | null;
    productId: string;
    ruleId: string | null;
    ruleCode: string | null;
    ruleName: string | null;
    ruleSource: 'product' | 'ncm' | 'default' | 'line' | 'legacy' | null;
  }[];
  payments: {
    code: string;
    amount: string;
    /** Grupo do cartão da nota (0.385): bandeira (tBand), autorização e CNPJ da credenciadora. */
    brand?: string | null;
    auth?: string | null;
    acquirer?: string | null;
    integrated?: boolean;
  }[];
  events: {
    id: string;
    kind: 'correction' | 'email';
    sequence: number | null;
    text: string;
    status: 'authorized' | 'rejected' | 'sent' | 'error';
    sefazMessage: string | null;
    createdAt: string;
    xmlUrl: string | null;
    pdfUrl: string | null;
  }[];
}
export interface FiscalRule {
  id: string;
  code: string;
  name: string;
  scope: 'all' | 'nfce' | 'nfe';
  active: boolean;
  isDefault: boolean;
  cfop: string;
  cfopInterstate: string | null;
  icmsCst: string;
  icmsOrigin: number;
  icmsRate: string | null;
  icmsBaseReduction: string | null;
  pisCst: string;
  pisRate: string | null;
  cofinsCst: string;
  cofinsRate: string | null;
  ipiCst: string | null;
  ipiRate: string | null;
  ibsCbsCst: string | null;
  ibsCbsClass: string | null;
  cbsRate: string | null;
  ibsUfRate: string | null;
  ibsMunRate: string | null;
  benefitCode: string | null;
  approxTaxRate: string | null;
  notes: string | null;
  products?: number;
  ncms?: string[];
  productIds?: string[];
}
export interface FiscalRulesResponse {
  rules: FiscalRule[];
  links: { ncm: string; ruleId: string; products: number }[];
  uncovered: { id: string; name: string; code: string | null; ncm: string | null }[];
}
export interface FiscalVoid {
  id: string;
  kind: FiscalKind;
  environment: 'homologacao' | 'producao';
  series: number;
  numberFrom: number;
  numberTo: number;
  reason: string;
  status: 'authorized' | 'rejected' | 'error';
  sefazStatus: string | null;
  sefazMessage: string | null;
  protocol: string | null;
  createdAt: string;
  createdByName: string | null;
}
export interface FiscalReceived {
  id: string;
  accessKey: string;
  issuerName: string | null;
  issuerDocument: string | null;
  total: string | null;
  issuedAt: string | null;
  situation: 'autorizada' | 'cancelada' | 'denegada';
  manifestation: 'ciencia' | 'confirmacao' | 'desconhecimento' | 'nao_realizada' | null;
  manifestedAt: string | null;
  manifestReason: string | null;
  complete: boolean;
  correctionText: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
}
export interface FiscalDocument {
  id: string;
  orderId: string;
  orderNumber: number;
  /** Nota da comanda inteira (mesa). */
  tabId?: string | null;
  tabNumber?: number | null;
  orderChannel: string;
  kind: FiscalKind;
  issues: FiscalIssue[];
  recipient: FiscalRecipient | null;
  recipientName: string | null;
  customerId: string | null;
  protocol: string | null;
  updatedAt: string;
  discardedAt: string | null;
  discardReason: string | null;
  environment: 'homologacao' | 'producao';
  /** Quem mandou a nota à SEFAZ: a Focus NFe ou o emissor do Comandou. */
  provider?: 'focus' | 'comandou';
  status: FiscalStatus;
  attempts: number;
  total: string;
  sefazStatus: string | null;
  sefazMessage: string | null;
  accessKey: string | null;
  number: string | null;
  series: string | null;
  qrcodeUrl: string | null;
  cancelReason: string | null;
  lastError: string | null;
  createdAt: string;
  authorizedAt: string | null;
  cancelledAt: string | null;
  xmlUrl: string | null;
  danfeUrl: string | null;
  /** Emitida em contingência offline (SEFAZ fora do ar na hora da venda). */
  contingency?: boolean;
  /** Quando a SEFAZ recebeu a nota emitida em contingência (null = ainda pendente). */
  contingencySettledAt?: string | null;
  /** Esta nota é a devolução do cliente da nota indicada. */
  returnsDocumentId?: string | null;
  /** A devolução do cliente desta nota (se já foi aberta). */
  returnDocumentId?: string | null;
}
/** Avisos ao cliente, na ordem do pedido. */
export const NOTICE_KEYS = ['Accepted', 'Ready', 'Dispatched', 'Delivered', 'Cancelled'] as const;
export type NoticeKey = (typeof NOTICE_KEYS)[number];
export type MessagingSettings = {
  provider: 'baileys' | 'meta_cloud';
  enabled: boolean;
  phoneNumberId: string | null;
  hasToken: boolean;
  tokenLast4: string | null;
  language: string;
  templateReset: string | null;
  updatedAt: string | null;
  keyConfigured: boolean;
  gatewayConfigured: boolean;
} & { [K in NoticeKey as `template${K}`]: string | null } & {
  [K in NoticeKey as `text${K}`]: string;
} & { [K in NoticeKey as `notify${K}`]: boolean };
export interface WhatsAppSession {
  status: 'disconnected' | 'connecting' | 'qr' | 'connected' | 'logged_out';
  qr?: string;
  phone?: string;
  error?: string;
  /** caiu e está religando sozinha (sessão já pareada) */
  reconnecting?: boolean;
  /** última mensagem de cliente que chegou e foi repassada (ISO), desde que o serviço subiu */
  lastInboundAt?: string;
  /** mensagens de cliente seguidas que chegaram sem abrir neste aparelho */
  unreadable?: number;
  /** o servidor não repassa as mensagens recebidas (falta INBOUND_URL no serviço do WhatsApp) */
  inboundOff?: boolean;
}
export interface OutboxMessage {
  id: string;
  orderId: string | null;
  orderNumber: number | null;
  event:
    | 'order.accepted'
    | 'order.ready'
    | 'order.dispatched'
    | 'order.delivered'
    | 'order.cancelled'
    | 'test';
  provider: 'baileys' | 'meta_cloud';
  toPhone: string;
  template: string | null;
  body: string | null;
  status: 'queued' | 'sent' | 'failed';
  attempts: number;
  lastError: string | null;
  createdAt: string;
  sentAt: string | null;
}

// ---- Etapa 6: plano, assinatura e domínio próprio ----
export interface TenantSubscription {
  current: {
    subscription: {
      id: string;
      status: 'trialing' | 'active' | 'past_due' | 'cancelled';
      startedAt: string;
      trialEndsAt: string | null;
      currentPeriodEnd: string | null;
    };
    plan: {
      id: string;
      code: string;
      name: string;
      priceMonthly: string;
      limits: { users: number | null; products: number | null; orders_month: number | null };
      features: { fiscal: boolean; whatsapp: boolean; custom_domain: boolean };
    };
  } | null;
  usage: { users: number; products: number; orders_month: number };
}

/** Cobrança de pagamento pelo app (PagBank), no detalhe do pedido. */
export interface OnlineCharge {
  id: string;
  method: 'card' | 'pix';
  status: OnlineChargeStatus;
  amount: string;
  feeAmount: string;
  refundedAmount: string;
  cardBrand: string | null;
  cardLast4: string | null;
  declineReason: string | null;
  paymentId: string | null;
  lastError?: string | null;
  /** Conta inteira da mesa paga pelo celular (cobrança da comanda, não só deste pedido). */
  forTab?: boolean;
  /** Conta da mesa: quanto entrou nos pedidos ao lançar no caixa. */
  applied?: string | null;
  createdAt: string;
  paidAt: string | null;
}
