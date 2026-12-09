import {
  CHANNEL_LABELS,
  fromCents,
  defaultOptionIds,
  multiplyCents,
  optionsTotalCents,
  ORDER_CHANNELS,
  qtyLabel,
  toCents,
  type OrderChannel,
} from '@comandou/shared';
import {
  Bike,
  Copy,
  Frown,
  Gift,
  HandCoins,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  MessageSquareText,
  Minus,
  Pencil,
  Plus,
  ReceiptText,
  Scale,
  Search,
  ShoppingBag,
  ShoppingCart,
  Store,
  Trash2,
  User,
  Utensils,
  X,
  Check as CheckIcon,
  Minimize2,
} from 'lucide-react';
import { CSSProperties, ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Button,
  ItemThumb,
  MOUSE_MQ,
  PHONE_MQ,
  Segmented,
  TABLET_MQ,
  TextField,
  showLiquid,
  useMedia,
  useToast,
  Skeleton,
} from '../../design-system';
import { useCan, useModuleOn } from '../../app/auth';
import { api, ApiError } from '../../lib/api';
import { useRealtime } from '../../lib/realtime';
import { newIdempotencyKey } from '../../lib/idempotency';
import { isIdempotencyMismatch } from '../../pages/public/checkout-retry';
import { isOfflineResult } from '../../lib/offline';
import { brl, parseBrlInput } from '../../lib/money';
import { mediaUrl } from '../../lib/media';
import { useDevice } from '../../design-system/devices';
import './sale-extras.css';
import { AddressQuick } from '../address/AddressQuick';
import { CustomerPicker, type OrderCustomer } from '../customers/CustomerPicker';
import { SalePerks } from './SalePerks';
import { WeighForm } from './WeighForm';
import { SaleSplitter, splitVars, useSaleSplit } from './sale-split';
import { groupNeed } from '../../waiter/item-editor';
import { addDays, dayKey, joinLocal } from '../../pages/agenda/agenda-utils';
import type { DiningTable, MenuCategory, MenuProduct, Order } from '../../lib/types';

interface CartLine {
  /** Identidade estável da linha (a observação muda enquanto se digita). */
  uid: number;
  key: string;
  product: MenuProduct;
  optionIds: string[];
  quantity: number;
  notes: string;
}

let nextLineId = 1;

/**
 * Tudo o que a venda tem escolhido (0.383.1): a venda começada pela conversa do WhatsApp fica
 * guardada no aparelho e volta igual mesmo depois de trocar de tela ou recarregar o app.
 */
export interface SaleSnapshot {
  cart: CartLine[];
  channel: OrderChannel;
  tableId: string;
  customer: OrderCustomer;
  address: string;
  deliveryFee: string;
  notes: string;
  fiado: FiadoDraft | null;
  idemKey: string;
}

const CHANNEL_ICON: Record<OrderChannel, ReactNode> = {
  counter: <Store size={20} />,
  table: <Utensils size={20} />,
  pickup: <ShoppingBag size={20} />,
  delivery: <Bike size={20} />,
};

/** Dados do fiado na Nova venda (nome e WhatsApp vazios = os do cliente escolhido). */
interface FiadoDraft {
  name: string;
  phone: string;
  day: string;
  time: string;
}

/** Fiado novo: cobra amanhã às 10h. */
function newFiado(): FiadoDraft {
  return { name: '', phone: '', day: dayKey(addDays(new Date(), 1)), time: '10:00' };
}

/** O que falta para vender fiado (ou null se está tudo certo). */
function fiadoIssue(f: FiadoDraft, customer: OrderCustomer): string | null {
  if (!(f.name || customer.name).trim()) return 'Informe quem está devendo.';
  if ((f.phone || customer.phone).replace(/\D/g, '').length < 10)
    return 'Informe o WhatsApp de quem deve, com DDD.';
  const when = joinLocal(f.day, f.time);
  if (!f.day || !f.time || Number.isNaN(when.getTime()))
    return 'Escolha o dia e a hora para pagar.';
  if (when.getTime() < Date.now()) return 'O dia e a hora para pagar já passaram.';
  return null;
}

/** Tipo de atendimento no seletor do celular (cabe em 4 partes na largura). */
const PHONE_TYPE: Record<OrderChannel, string> = {
  counter: 'Balcão',
  table: 'Mesa',
  pickup: 'Retirada',
  delivery: 'Entrega',
};

/** Preço de exibição calculado no cliente; o servidor recalcula e é a fonte oficial. */
function unitCents(p: MenuProduct, optionIds: string[]) {
  return toCents(p.price) + optionsTotalCents(p.optionGroups, optionIds);
}

/** Duas letras do nome, para o produto sem foto ("Bolo Abacaxi" → "BA"). */
function initials(name: string) {
  const words = name.split(/\s+/).filter((w) => /^[\p{L}\d]/u.test(w));
  return ((words[0]?.[0] ?? '') + (words[1]?.[0] ?? words[0]?.[1] ?? '')).toUpperCase();
}

/**
 * Nova venda em tela cheia, no formato do PedidoJá: à esquerda a busca, as categorias, a grade de
 * produtos com foto e a tabela dos itens; à direita o cliente, o tipo de atendimento e o total.
 * No celular tudo vira uma coluna só, com o total e o botão de enviar presos embaixo.
 */
export function NewSaleModal({
  open,
  onClose,
  onCreated,
  preset,
  onMinimize,
  onDraft,
  initial,
  onSnapshot,
}: {
  open: boolean;
  onClose(): void;
  onCreated(o: Order): void;
  preset?: {
    channel?: OrderChannel;
    tableId?: string;
    tabId?: string;
    label?: string;
    /** Cliente já escolhido (venda aberta pela conversa do WhatsApp, 0.383). */
    customer?: OrderCustomer;
  };
  /**
   * Minimizar (venda aberta pela conversa do WhatsApp, 0.383): a janela sai da frente e a venda
   * continua como estava (itens, cliente, tipo e página); quem abriu mostra a caixinha que volta.
   */
  onMinimize?(): void;
  /** Itens e total da venda a cada mudança, para a caixinha minimizada. */
  onDraft?(d: { items: number; total: number }): void;
  /** Venda guardada que volta como estava (só na montagem). */
  initial?: SaleSnapshot | null;
  /** Tudo o que está escolhido, a cada mudança, para guardar no aparelho. */
  onSnapshot?(s: SaleSnapshot): void;
}) {
  const toast = useToast();
  const titleId = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [menu, setMenu] = useState<MenuCategory[] | null>(null);
  const [tables, setTables] = useState<DiningTable[]>([]);
  /** Celular: a sacola (itens, cliente, tipo e o Lançar) abre numa folha por cima da grade. */
  const phone = useMedia(PHONE_MQ);
  // Volta o cursor para a busca só com mouse: no iPad o teclado subiria a cada item.
  const mouse = useMedia(MOUSE_MQ);
  const [bag, setBag] = useState(false);
  useEffect(() => {
    if (!open) setBag(false);
  }, [open]);
  /**
   * Tablet (05/12, pedido do David): a venda em duas páginas que correm de lado. Primeiro os
   * produtos e os itens escolhidos na tela toda; arrastando para o lado (ou no Continuar), o
   * cliente, o tipo de atendimento, as observações e o Enviar.
   */
  const pages = useMedia(TABLET_MQ) && !phone;
  const [page, setPage] = useState(0);
  const goPage = (n: number) => {
    const d = ref.current;
    if (!d) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    d.scrollTo({ left: n * d.clientWidth, behavior: reduce ? 'auto' : 'smooth' });
  };
  useEffect(() => {
    if (!open) setPage(0);
    else if (ref.current) ref.current.scrollLeft = 0;
  }, [open]);
  // Sacola arrastada para baixo (sheet-drag.ts) fecha como o X.
  const bagRef = useRef<HTMLDivElement>(null);
  // Campo da sacola com o teclado aberto (cliente, observação, endereço): a sacola encolhe para
  // a parte visível (viewport.ts) e o campo sobe para o topo dela, onde dá para ver o que se
  // digita (e a lista de clientes cabe embaixo). O teclado sobe depois do foco, então confere de
  // novo a cada mudança da área visível enquanto o campo tem o foco.
  useEffect(() => {
    const sheet = bagRef.current;
    const vv = window.visualViewport;
    if (!bag || !sheet || !vv) return;
    const body = sheet.querySelector<HTMLElement>('.nsale__bag-body');
    if (!body) return;
    let raf = 0;
    const reveal = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || !body.contains(el) || !el.matches('input, textarea')) return;
        if (!document.documentElement.classList.contains('cm-kb-open')) return;
        const box = body.getBoundingClientRect();
        // Sobe junto o nome do campo (CEP, Observações do pedido…), não só a caixa.
        const field = el.closest<HTMLElement>('.cm-field');
        const at = (field && body.contains(field) ? field : el).getBoundingClientRect();
        body.scrollTop += at.top - box.top - 12;
      });
    };
    const ctl = new AbortController();
    body.addEventListener('focusin', () => window.setTimeout(reveal, 60), { signal: ctl.signal });
    vv.addEventListener('resize', reveal, { signal: ctl.signal });
    return () => {
      ctl.abort();
      cancelAnimationFrame(raf);
    };
  }, [bag]);
  useEffect(() => {
    const el = bagRef.current;
    if (!el) return;
    const close = () => setBag(false);
    el.addEventListener('cm-sheet-close', close);
    return () => el.removeEventListener('cm-sheet-close', close);
  });
  /** null = todas as categorias. */
  const [cat, setCat] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<CartLine[]>(() => {
    const lines = initial?.cart ?? [];
    // Linhas que voltaram do aparelho: a numeração das novas continua depois delas.
    for (const l of lines) nextLineId = Math.max(nextLineId, l.uid + 1);
    return lines;
  });
  // Tirou o último item estando em Cliente e atendimento: volta para os produtos.
  const emptyCart = cart.length === 0;
  useEffect(() => {
    if (pages && emptyCart && page === 1) goPage(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages, emptyCart, page]);
  const mainRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const itemsRef = useRef<HTMLElement>(null);
  const split = useSaleSplit();
  const [picking, setPicking] = useState<MenuProduct | null>(null);
  /** Item do pedido sendo editado: abre a escolha de opções de novo, já marcada. */
  const [editing, setEditing] = useState<CartLine | null>(null);
  /** A folha do item abre já na observação (botão Observação da linha, no tablet). */
  const [editNote, setEditNote] = useState(false);
  /** Item por peso esperando o peso da balança (com os complementos já escolhidos). */
  const [weighing, setWeighing] = useState<{
    product: MenuProduct;
    optionIds: string[];
    notes?: string;
    line?: CartLine;
  } | null>(null);
  const [channel, setChannel] = useState<OrderChannel>(
    initial?.channel ?? preset?.channel ?? 'counter',
  );
  const [tableId, setTableId] = useState(initial?.tableId ?? preset?.tableId ?? '');
  const [customer, setCustomerState] = useState<OrderCustomer>(
    initial?.customer ?? { id: null, name: '', phone: '' },
  );
  // Desconto, recompensa dos pontos e cupom saíram da Nova venda (01/12, pedido do David): ficam
  // no Fechar conta, com o cliente escolhido. Aqui o cliente ainda mostra PIN, nível e saldo.
  // Pontos e cupons só com Fidelidade e cupons na assinatura (Super Admin › Preço).
  const loyaltyOn = useModuleOn('loyalty');
  const canPerks = useCan('orders:manage') && loyaltyOn;
  const setCustomer = setCustomerState;
  const [address, setAddress] = useState(initial?.address ?? '');
  const [deliveryFee, setDeliveryFee] = useState(initial?.deliveryFee ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  /** Fiado (quinta opção do atendimento): lança no balcão e cobra no dia pelo WhatsApp. */
  const canFiado = useCan('orders:cancel');
  const [fiado, setFiado] = useState<FiadoDraft | null>(initial?.fiado ?? null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const [error, setError] = useState<string | null>(null);
  // Uma chave por venda: reenvios após falha de rede não duplicam o pedido.
  const [idemKey, setIdemKey] = useState(() => initial?.idemKey || newIdempotencyKey());

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    // Nasce do botão que abriu, como as outras janelas (liquid.ts).
    if (open && !d.open) showLiquid(d);
  }, [open]);
  /** Clique fora (no fundo escurecido): começou e terminou fora dos cartões. */
  const downOutside = useRef(false);

  /** Venda já começada que volta da caixinha minimizada: nada é refeito ao reabrir. */
  const started = useRef(!!initial);
  useEffect(() => {
    if (!open) return;
    if (!(onMinimize && started.current)) {
      setChannel(preset?.channel ?? 'counter');
      setTableId(preset?.tableId ?? '');
      setFiado(null);
      if (preset?.customer) setCustomerState(preset.customer);
    }
    started.current = true;
    setError(null);
    api<DiningTable[]>('/tables')
      .then(setTables)
      .catch(() => setTables([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, preset?.channel, preset?.tableId]);

  // Cardápio mudou com a venda aberta (item esgotado, preço novo): lê de novo, sem mexer no resto.
  const [menuRev, setMenuRev] = useState(0);
  useRealtime((e) => {
    if (open && e.type === 'menu.changed') setMenuRev((n) => n + 1);
  });
  // Cada canal tem o seu cardápio (Principal no balcão/salão, Delivery na entrega/retirada):
  // ao trocar o canal, os itens e preços do carrinho passam a ser os do novo cardápio.
  useEffect(() => {
    if (!open) return;
    let alive = true;
    api<MenuCategory[]>(`/menu?channel=${channel}`)
      .then((m) => {
        if (!alive) return;
        setMenu(m);
        setCat((c) => (c && m.some((x) => x.id === c) ? c : null));
        const byId = new Map(m.flatMap((c) => c.products).map((p) => [p.id, p]));
        setCart((lines) => {
          const kept = lines.flatMap((l) => {
            const p = byId.get(l.product.id);
            return p ? [{ ...l, product: p }] : [];
          });
          if (kept.length < lines.length)
            toast('Alguns itens não estão no cardápio deste canal e saíram do carrinho', 'neutral');
          return kept;
        });
      })
      .catch((e) => alive && setError((e as Error).message));
    return () => {
      alive = false;
    };
  }, [open, channel, toast, menuRev]);

  const products = useMemo(() => {
    const all = menu ?? [];
    const s = search.trim().toLowerCase();
    const pool =
      cat && !s ? (all.find((c) => c.id === cat)?.products ?? []) : all.flatMap((c) => c.products);
    return s ? pool.filter((p) => p.name.toLowerCase().includes(s)) : pool;
  }, [menu, cat, search]);

  const subtotal = cart.reduce(
    (s, l) => s + multiplyCents(unitCents(l.product, l.optionIds), l.quantity),
    0,
  );
  /** Unidades no pedido (item por peso conta como um). */
  const itemCount = cart.reduce((n, l) => n + (l.product.soldByWeight ? 1 : l.quantity), 0);
  const feeCents = channel === 'delivery' ? toCents(parseBrlInput(deliveryFee) ?? '0') : 0;
  const total = subtotal + feeCents;

  function add(p: MenuProduct, optionIds: string[] = [], kg?: number, notes = '', qty = 1) {
    const key = `${p.id}:${[...optionIds].sort().join(',')}`;
    if (p.soldByWeight && kg === undefined) return setWeighing({ product: p, optionIds, notes });
    if (p.soldByWeight) {
      // Cada pesagem é uma linha (dois potes de sorvete são duas linhas com pesos diferentes).
      setCart((c) => [
        ...c,
        { uid: nextLineId++, key, product: p, optionIds, quantity: kg!, notes },
      ]);
      return;
    }
    setCart((c) => {
      // Com observação é uma linha própria; sem, soma na linha igual que já está na venda.
      const found = notes ? undefined : c.find((l) => l.key === key && !l.notes);
      if (found) return c.map((l) => (l === found ? { ...l, quantity: l.quantity + qty } : l));
      return [...c, { uid: nextLineId++, key, product: p, optionIds, quantity: qty, notes }];
    });
  }

  function choose(p: MenuProduct) {
    if (p.soldOut) return;
    if (p.optionGroups.length) setPicking(p);
    else add(p);
  }

  function setLine(l: CartLine, patch: Partial<CartLine> | null) {
    setCart((c) =>
      patch
        ? c.map((x) => (x.uid === l.uid ? { ...x, ...patch } : x))
        : c.filter((x) => x.uid !== l.uid),
    );
  }

  /**
   * Editar (o lápis): reabre a janela do item com as opções marcadas, a quantidade e a observação;
   * item sem opções abre direto na observação (0.322). Por peso sem opções vai direto à balança.
   */
  function edit(l: CartLine) {
    setEditNote(false);
    if (l.product.soldByWeight && !l.product.optionGroups.length)
      return setWeighing({ product: l.product, optionIds: l.optionIds, line: l });
    setEditing(l);
  }

  /** Duplicar: uma cópia logo abaixo, com as mesmas opções, quantidade e observação. */
  function duplicate(l: CartLine) {
    setCart((c) => {
      const i = c.findIndex((x) => x.uid === l.uid);
      if (i < 0) return c;
      return [...c.slice(0, i + 1), { ...c[i]!, uid: nextLineId++ }, ...c.slice(i + 1)];
    });
  }

  const draft = useRef(onDraft);
  draft.current = onDraft;
  useEffect(() => {
    draft.current?.({ items: itemCount, total });
  }, [itemCount, total]);
  const snapshot = useRef(onSnapshot);
  snapshot.current = onSnapshot;
  useEffect(() => {
    snapshot.current?.({
      cart,
      channel,
      tableId,
      customer,
      address,
      deliveryFee,
      notes,
      fiado,
      idemKey,
    });
  }, [cart, channel, tableId, customer, address, deliveryFee, notes, fiado, idemKey]);

  function reset() {
    started.current = false;
    setCart([]);
    setCustomerState({ id: null, name: '', phone: '' });
    setAddress('');
    setDeliveryFee('');
    setNotes('');
    setFiado(null);
    setSearch('');
    setIdemKey(newIdempotencyKey());
  }

  const needsTable = channel === 'table' && !preset?.tabId && !tableId;
  const needsAddress = channel === 'delivery' && !address.trim();
  const fiadoProblem = fiado ? fiadoIssue(fiado, customer) : null;
  const canSubmit = cart.length > 0 && !needsTable && !needsAddress && !fiadoProblem && total >= 0;
  const freeOrSame = tables.filter((t) => t.active);
  const tablesLabelId = useId();
  const inCart = (id: string) =>
    cart.reduce(
      (n, l) => (l.product.id === id ? n + (l.product.soldByWeight ? 1 : l.quantity) : n),
      0,
    );
  // O nome do preset só é o da mesa quando a venda veio de uma mesa (pela conversa é o cliente).
  const tableLabel =
    (preset?.tableId || preset?.tabId ? preset.label?.replace(/^Mesa /, '') : undefined) ??
    tables.find((t) => t.id === tableId)?.label;
  const sendLabel =
    channel === 'table' && tableLabel
      ? `Lançar na mesa ${tableLabel} · ${brl(fromCents(Math.max(0, total)))}`
      : `Lançar pedido · ${brl(fromCents(Math.max(0, total)))}`;

  async function submit() {
    // Trava contra toque duplo: o estado `busy` só chega na próxima renderização.
    if (sending.current) return;
    // Tablet: falta mesa, endereço ou o fiado e a pessoa está nos produtos: mostra o que falta.
    if (!canSubmit) {
      if (pages && cart.length > 0) goPage(1);
      return;
    }
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      const order = await api<Order>('/orders', {
        method: 'POST',
        headers: { 'Idempotency-Key': idemKey },
        json: {
          channel,
          tabId: preset?.tabId,
          tableId: channel === 'table' && !preset?.tabId ? tableId || undefined : undefined,
          customerId: customer.id ?? undefined,
          customerName: customer.name.trim() || undefined,
          customerPhone: customer.phone || undefined,
          deliveryAddress: channel === 'delivery' ? address : undefined,
          deliveryFee: channel === 'delivery' && feeCents ? fromCents(feeCents) : undefined,
          notes: notes || undefined,
          fiado: fiado
            ? {
                name: (fiado.name || customer.name).trim(),
                phone: fiado.phone || customer.phone,
                dueAt: joinLocal(fiado.day, fiado.time).toISOString(),
              }
            : undefined,
          items: cart.map((l) => ({
            productId: l.product.id,
            quantity: l.quantity,
            optionIds: l.optionIds,
            notes: l.notes || undefined,
          })),
        },
      });
      // Sem internet o pedido fica no aparelho (lib/offline.ts): o aviso sai da faixa offline.
      if (!isOfflineResult(order))
        toast(
          fiado
            ? `Fiado #${order.number} lançado: está na sua Agenda pessoal e a cobrança sai no WhatsApp no dia`
            : `Pedido #${order.number} criado`,
          'success',
        );
      reset();
      ref.current?.close();
      onCreated(order);
    } catch (e) {
      // Mantém a mesma chave: falhas não gravam a chave no servidor e, se a rede caiu
      // depois do servidor gravar, o reenvio devolve o mesmo pedido em vez de duplicar.
      // O primeiro envio já virou pedido e o carrinho mudou depois: chave nova (senão todo envio
      // seguinte falha) e aviso para conferir antes de mandar de novo.
      if (e instanceof ApiError && isIdempotencyMismatch(e)) {
        setIdemKey(newIdempotencyKey());
        setError(
          'O primeiro envio já entrou como pedido. Confira em Pedidos antes de enviar de novo.',
        );
        return;
      }
      setError(
        e instanceof ApiError && e.status === 0
          ? 'Sem conexão. Tente enviar de novo: o pedido não será duplicado.'
          : (e as Error).message,
      );
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  if (!open) return null;
  const title = preset?.label ? `Novo pedido — ${preset.label}` : 'Nova venda';
  const itemsSection = (
    <section className="nsale__items" aria-label="Itens do pedido" ref={itemsRef}>
      <header className="nsale__items-head">
        <h3>Itens do pedido</h3>
        {cart.length > 0 && (
          <>
            <span className="nsale__items-count">
              {itemCount} {itemCount === 1 ? 'item' : 'itens'}
            </span>
            <span className="nsale__items-sum cm-num">{brl(fromCents(subtotal))}</span>
          </>
        )}
      </header>
      {cart.length === 0 ? (
        <div className="nsale__empty">
          <Frown size={28} aria-hidden />
          <strong>Nenhum item adicionado</strong>
          <span>Busque um produto ou toque nele na grade.</span>
        </div>
      ) : (
        <div className="nsale__table" role="table" aria-label="Itens do pedido">
          <div className="nsale__row nsale__row--head" role="row">
            <span role="columnheader" className="nsale__c-qty">
              Qtd
            </span>
            <span role="columnheader" className="nsale__c-prod">
              Produto
            </span>
            <span role="columnheader" className="nsale__c-opts">
              Complementos
            </span>
            <span role="columnheader" className="nsale__c-unit">
              Unitário
            </span>
            <span role="columnheader" className="nsale__c-sum">
              Total
            </span>
            <span role="columnheader" className="nsale__c-del">
              <span className="cm-sr-only">Ações</span>
            </span>
          </div>
          {cart.map((l) => {
            const unit = unitCents(l.product, l.optionIds);
            const opts = l.product.optionGroups
              .flatMap((g) => g.options)
              .filter((o) => l.optionIds.includes(o.id));
            const perUnit = `${brl(fromCents(unit))}${l.product.soldByWeight ? '/kg' : ''}`;
            return (
              <div key={l.uid} className="nsale__row" role="row">
                <span role="cell" className="nsale__c-qty">
                  {l.product.soldByWeight ? (
                    <button
                      type="button"
                      className="nsale__weight"
                      aria-label={`Peso de ${l.product.name}: ${qtyLabel(l.quantity, 'kg')}. Alterar`}
                      onClick={() =>
                        setWeighing({ product: l.product, optionIds: l.optionIds, line: l })
                      }
                    >
                      <Scale size={14} aria-hidden /> {qtyLabel(l.quantity, 'kg')}
                    </button>
                  ) : (
                    <span className="nsale__step">
                      <button
                        type="button"
                        aria-label="Diminuir"
                        onClick={() =>
                          setLine(l, l.quantity > 1 ? { quantity: l.quantity - 1 } : null)
                        }
                      >
                        <Minus size={14} />
                      </button>
                      <b>{l.quantity}</b>
                      <button
                        type="button"
                        aria-label="Aumentar"
                        onClick={() => setLine(l, { quantity: l.quantity + 1 })}
                      >
                        <Plus size={14} />
                      </button>
                    </span>
                  )}
                </span>
                {/* Foto pequena do item ao lado do nome (01/12, pedido do David). */}
                <span role="cell" className="nsale__c-prod nsale__prod">
                  <ItemThumb
                    src={mediaUrl(l.product.imageId)}
                    name={l.product.name}
                    size={pages ? 64 : 44}
                  />
                  <span className="nsale__prod-text">
                    <strong title={l.product.name}>{l.product.name}</strong>
                    {opts.length > 0 && (
                      <span className="nsale__opts">{opts.map((o) => o.name).join(' · ')}</span>
                    )}
                    {/* No tablet (0.333, David: "quando eu clico em observação ele quebra"): o
                        campo na linha, com o teclado aberto, ficava espremido no pé da tela. O
                        toque abre a folha do item já com a observação aberta, que cabe com o
                        teclado; o texto salvo aparece no botão. */}
                    {pages ? (
                      <button
                        type="button"
                        className="nsale__note nsale__note--btn"
                        data-filled={l.notes.trim() ? '' : undefined}
                        aria-label={`Observação de ${l.product.name}${l.notes.trim() ? `: ${l.notes.trim()}` : ''}`}
                        onClick={() => {
                          setEditNote(true);
                          setEditing(l);
                        }}
                      >
                        <MessageSquareText size={16} aria-hidden />
                        <span>{l.notes.trim() || 'Observação'}</span>
                      </button>
                    ) : (
                      <label className="nsale__note">
                        <MessageSquareText size={14} aria-hidden />
                        <input
                          placeholder="Observação do item"
                          aria-label={`Observação de ${l.product.name}`}
                          value={l.notes}
                          maxLength={200}
                          onChange={(e) => setLine(l, { notes: e.target.value })}
                        />
                      </label>
                    )}
                  </span>
                </span>
                {/* Complementos na própria coluna quando a tabela é larga (embaixo da grade). */}
                <span role="cell" className="nsale__c-opts">
                  {opts.length ? (
                    opts.map((o) => (
                      <span key={o.id} className="nsale__opt">
                        {o.name}
                        {toCents(o.priceDelta) > 0 && (
                          <small className="cm-num"> + {brl(o.priceDelta)}</small>
                        )}
                      </span>
                    ))
                  ) : (
                    <span className="nsale__opt-none" aria-label="Sem complementos">
                      —
                    </span>
                  )}
                </span>
                <span role="cell" className="nsale__c-unit cm-num">
                  {perUnit}
                </span>
                <span role="cell" className="nsale__c-sum">
                  <b className="cm-num">{brl(fromCents(multiplyCents(unit, l.quantity)))}</b>
                  {(l.product.soldByWeight || l.quantity !== 1) && (
                    <small className="nsale__each cm-num">
                      {l.product.soldByWeight ? perUnit : `${l.quantity} × ${perUnit}`}
                    </small>
                  )}
                </span>
                <span role="cell" className="nsale__c-del nsale__acts">
                  <button
                    type="button"
                    className="nsale__act"
                    aria-label={`Editar ${l.product.name}`}
                    title="Editar item"
                    onClick={() => edit(l)}
                  >
                    <Pencil size={16} />
                  </button>
                  <button
                    type="button"
                    className="nsale__act"
                    aria-label={`Duplicar ${l.product.name}`}
                    title="Duplicar item"
                    onClick={() => duplicate(l)}
                  >
                    <Copy size={16} />
                  </button>
                  <button
                    type="button"
                    className="nsale__act nsale__del"
                    aria-label={`Excluir ${l.product.name}`}
                    title="Excluir item"
                    onClick={() => setLine(l, null)}
                  >
                    <Trash2 size={16} />
                  </button>
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
  const sideSection = (
    <aside className="nsale__side" aria-label="Dados do pedido">
      <header className="nsale__side-head">
        {pages ? (
          <button
            type="button"
            className="nsale__back"
            onClick={() => goPage(0)}
            aria-label="Voltar para os produtos"
          >
            <ChevronLeft size={22} aria-hidden />
            Produtos
            {itemCount > 0 && <span className="nsale__back-n">{itemCount}</span>}
          </button>
        ) : (
          <ShoppingCart size={20} aria-hidden />
        )}
        <strong>Pedido</strong>
        <span className="cm-num">{brl(fromCents(Math.max(0, total)))}</span>
      </header>

      <div className="nsale__side-body">
        <div className="nsale__group nsale__group--who">
          <span className="nsale__label">
            <User size={16} aria-hidden /> Cliente
          </span>
          {/* Fiado: o cliente é escolhido no próprio quadro do fiado, logo abaixo. */}
          {!fiado && <CustomerPicker value={customer} onChange={setCustomer} />}
          {fiado && (
            <p className="cm-hint">
              {customer.name ? customer.name : 'Escolha o cliente no quadro do fiado.'}
            </p>
          )}
          {canPerks && (
            <SalePerks
              customer={customer}
              onCustomer={setCustomer}
              perk={null}
              onPerk={() => undefined}
              pick={false}
            />
          )}
          {!fiado &&
            !customer.id &&
            (channel === 'delivery' || channel === 'pickup' || customer.phone) && (
              <TextField
                label="Telefone"
                value={customer.phone}
                onChange={(e) => setCustomer({ ...customer, phone: e.target.value })}
                maxLength={30}
                inputMode="tel"
              />
            )}
        </div>

        <div className="nsale__group nsale__group--type">
          <span className="nsale__label">Tipo de atendimento</span>
          <div className="nsale__types" role="radiogroup" aria-label="Tipo de atendimento">
            {ORDER_CHANNELS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={channel === c && !fiado}
                className="nsale__type"
                disabled={!!preset?.tabId && c !== 'table'}
                onClick={() => {
                  setChannel(c);
                  setFiado(null);
                }}
              >
                {CHANNEL_ICON[c]}
                {CHANNEL_LABELS[c]}
              </button>
            ))}
            {canFiado && !preset?.tabId && !preset?.tableId && (
              <button
                type="button"
                role="radio"
                aria-checked={!!fiado}
                className="nsale__type"
                onClick={() => {
                  setChannel('counter');
                  setFiado((f) => f ?? newFiado());
                }}
              >
                <HandCoins size={20} />
                Fiado
              </button>
            )}
          </div>
          {fiado && (
            <div className="nsale__fiado">
              {/* Quem deve: o cliente do cadastro (traz o nome e o WhatsApp) ou um nome escrito
                  (0.285, David: "uma opção para escolher o cliente"). */}
              <div className="cm-field">
                <span className="cm-label">Quem está devendo</span>
                <CustomerPicker
                  value={customer}
                  onChange={(c) => {
                    setCustomer(c);
                    setFiado({ ...fiado, name: '', phone: '' });
                  }}
                />
              </div>
              <TextField
                label="WhatsApp de quem deve"
                type="tel"
                inputMode="tel"
                placeholder="(11) 91234-5678"
                value={fiado.phone || customer.phone}
                onChange={(e) => setFiado({ ...fiado, phone: e.target.value })}
              />
              <div className="nsale__fiado-when">
                <TextField
                  label="Dia para pagar"
                  type="date"
                  value={fiado.day}
                  min={dayKey(new Date())}
                  onChange={(e) => setFiado({ ...fiado, day: e.target.value })}
                />
                <TextField
                  label="Hora da cobrança"
                  type="time"
                  value={fiado.time}
                  onChange={(e) => setFiado({ ...fiado, time: e.target.value })}
                />
              </div>
              <p className="cm-hint">
                Vai para a sua Agenda pessoal com a tag Fiado. No dia e hora, o WhatsApp do
                restaurante manda a cobrança para o cliente (se ainda não tiver pago).
              </p>
            </div>
          )}
          {channel === 'table' && !preset?.tabId && (
            <div className="nsale__tables-wrap">
              <span className="nsale__label" id={tablesLabelId}>
                Mesa
              </span>
              {freeOrSame.length === 0 ? (
                <p className="cm-hint">Nenhuma mesa cadastrada. Crie as mesas no Salão.</p>
              ) : (
                <div className="nsale__tables" role="radiogroup" aria-labelledby={tablesLabelId}>
                  {freeOrSame.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      role="radio"
                      aria-checked={tableId === t.id}
                      aria-label={`Mesa ${t.label} ${t.tabId ? 'ocupada' : 'livre'}`}
                      className="nsale__tbl"
                      data-busy={t.tabId ? 'true' : undefined}
                      onClick={() => setTableId(t.id)}
                    >
                      <span className="nsale__tbl-name">{t.label}</span>
                      <span className="nsale__tbl-state">{t.tabId ? 'Ocupada' : 'Livre'}</span>
                      {t.tabId && <span className="nsale__tbl-total">{brl(t.tabTotal)}</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {channel === 'delivery' && (
            <>
              <AddressQuick value={address} onChange={setAddress} />
              <TextField
                label="Taxa de entrega"
                value={deliveryFee}
                onChange={(e) => setDeliveryFee(e.target.value)}
                inputMode="decimal"
                placeholder="0,00"
                error={
                  deliveryFee && !parseBrlInput(deliveryFee) ? 'Use o formato 5,00' : undefined
                }
              />
            </>
          )}
        </div>

        <div className="nsale__group nsale__group--notes">
          <label className="cm-field">
            <span className="cm-label">Observações do pedido</span>
            <textarea
              className="cm-input nsale__notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={500}
              rows={3}
            />
          </label>
        </div>
        {pages && cart.length > 0 && (
          <div className="nsale__group nsale__group--sum">
            <div className="nsale__sum-head">
              <span className="nsale__label">Itens ({itemCount})</span>
              <button type="button" className="link-btn" onClick={() => goPage(0)}>
                Alterar
              </button>
            </div>
            <ul className="nsale__sum-list">
              {cart.map((l) => {
                const opts = l.product.optionGroups
                  .flatMap((g) => g.options)
                  .filter((o) => l.optionIds.includes(o.id))
                  .map((o) => o.name);
                return (
                  <li key={l.uid}>
                    <span className="nsale__sum-q">
                      {l.product.soldByWeight ? qtyLabel(l.quantity, 'kg') : `${l.quantity}×`}
                    </span>
                    <span className="nsale__sum-name">
                      {l.product.name}
                      {opts.length > 0 && <small>{opts.join(' · ')}</small>}
                    </span>
                    <span className="nsale__sum-v">
                      {brl(fromCents(multiplyCents(unitCents(l.product, l.optionIds), l.quantity)))}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>

      <footer className="nsale__foot">
        <dl className="totals">
          {feeCents > 0 && (
            <>
              <dt>Subtotal</dt>
              <dd>{brl(fromCents(subtotal))}</dd>
            </>
          )}
          {feeCents > 0 && (
            <>
              <dt>Entrega</dt>
              <dd>{brl(fromCents(feeCents))}</dd>
            </>
          )}
          <dt className="totals__grand">
            Total
            <span className="nsale__foot-n">
              {' '}
              · {itemCount} {itemCount === 1 ? 'item' : 'itens'}
            </span>
          </dt>
          <dd className="totals__grand">{brl(fromCents(Math.max(0, total)))}</dd>
        </dl>
        {error && <Alert tone="danger">{error}</Alert>}
        {(needsTable || needsAddress || fiadoProblem) && cart.length > 0 && (
          <p className="nsale__need">
            {needsTable
              ? 'Escolha a mesa para enviar.'
              : needsAddress
                ? 'Informe o endereço de entrega.'
                : fiadoProblem}
          </p>
        )}
        <Button size="lg" block loading={busy} disabled={!canSubmit} onClick={submit}>
          {fiado ? 'Vender fiado' : phone ? sendLabel : 'Enviar pedido'}{' '}
          <kbd className="kbd nsale__kbd">Ctrl+Enter</kbd>
        </Button>
      </footer>
    </aside>
  );
  const phoneBag = (
    <>
      {cart.length > 0 && (
        <button
          type="button"
          className="nsale__bagbar"
          data-hidden={bag || undefined}
          onClick={() => setBag(true)}
        >
          <ShoppingCart size={20} aria-hidden />
          <span className="nsale__bagbar-t">Ver sacola</span>
          <span className="nsale__bagbar-n">{itemCount}</span>
          <span className="nsale__bagbar-sum cm-money">{brl(fromCents(Math.max(0, total)))}</span>
        </button>
      )}
      <div className="nsale__bag" data-open={bag || undefined} inert={!bag}>
        <button
          type="button"
          className="nsale__bag-veil"
          aria-label="Fechar a sacola"
          tabIndex={-1}
          onClick={() => setBag(false)}
        />
        <div
          ref={bagRef}
          className="nsale__bag-sheet"
          role="group"
          aria-label="Sacola"
          data-sheet={bag || undefined}
        >
          <header className="nsale__bag-head">
            <span className="nsale__bag-grab" aria-hidden />
            <div className="nsale__bag-titles">
              <h3>Sacola</h3>
              <span>
                {itemCount} {itemCount === 1 ? 'item' : 'itens'}
                {channel === 'table' && tableLabel ? ` · Mesa ${tableLabel}` : ''}
              </span>
            </div>
            <button
              type="button"
              className="nsale__bag-x"
              aria-label="Fechar a sacola"
              onClick={() => setBag(false)}
            >
              <X size={18} />
            </button>
          </header>
          <div className="nsale__bag-body">
            {itemsSection}
            {sideSection}
          </div>
        </div>
      </div>
    </>
  );

  return (
    <dialog
      ref={ref}
      className="nsale"
      // A barra "Ver sacola" e a Sacola são peças presas à tela dentro da janela (viewport.ts).
      data-fixed-inside=""
      aria-labelledby={titleId}
      data-pages={pages || undefined}
      data-page={pages ? page : undefined}
      data-empty={(pages && cart.length === 0) || undefined}
      onScroll={(e) => {
        if (!pages || e.target !== e.currentTarget) return;
        const d = e.currentTarget;
        setPage(d.scrollLeft > d.clientWidth / 2 ? 1 : 0);
      }}
      onCancel={(e) => {
        // Esc com a escolha de opções aberta fecha só a escolha.
        if (weighing) {
          e.preventDefault();
          setWeighing(null);
        } else if (editing) {
          e.preventDefault();
          setEditing(null);
        } else if (picking) {
          e.preventDefault();
          setPicking(null);
        }
      }}
      onClose={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onMouseDown={(e) => {
        downOutside.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (downOutside.current && e.target === e.currentTarget) {
          if (weighing) setWeighing(null);
          else if (editing) setEditing(null);
          else if (picking) setPicking(null);
          else ref.current?.close();
        }
        downOutside.current = false;
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          void submit();
        }
      }}
    >
      <div className="nsale__main" ref={mainRef} style={splitVars(split.share)}>
        <header className="nsale__head">
          <span className="nsale__icon" aria-hidden>
            <ReceiptText size={20} />
          </span>
          <div className="nsale__title">
            <h2 id={titleId}>{title}</h2>
            <p>Lance os produtos e informe os dados do pedido, se precisar.</p>
          </div>
          {pages && (
            // Só o valor (0.339, pedido do David). Sem itens não segue para Cliente e
            // atendimento: o toque avisa e a página não corre de lado (data-empty no CSS).
            <button
              type="button"
              className="nsale__next"
              data-ready={cart.length > 0 || undefined}
              aria-disabled={cart.length === 0 || undefined}
              aria-label={`Cliente e atendimento, ${itemCount} ${itemCount === 1 ? 'item' : 'itens'}, ${brl(fromCents(Math.max(0, total)))}`}
              onClick={() => {
                if (cart.length === 0) {
                  toast('Coloque pelo menos um item no pedido para seguir.');
                  return;
                }
                goPage(1);
              }}
            >
              <span className="nsale__next-sum">
                <strong className="cm-money">{brl(fromCents(Math.max(0, total)))}</strong>
              </span>
              <span className="nsale__next-go">
                Cliente e atendimento <ChevronRight size={20} aria-hidden />
              </span>
            </button>
          )}
          {onMinimize && (
            <button
              type="button"
              className="nsale__min"
              aria-label="Minimizar a venda"
              title="Minimizar: a venda fica numa caixinha e volta como está"
              onClick={onMinimize}
            >
              <Minimize2 size={18} aria-hidden />
              <span className="nsale__min-text">Minimizar</span>
            </button>
          )}
          <button type="button" className="nsale__cancel" onClick={() => ref.current?.close()}>
            Cancelar <kbd className="kbd">Esc</kbd>
          </button>
          <button
            type="button"
            className="nsale__x"
            aria-label="Fechar"
            onClick={() => ref.current?.close()}
          >
            <X size={20} />
          </button>
        </header>

        {phone && (
          <Segmented
            label="Tipo de atendimento"
            block
            className="nsale__ptype"
            value={channel}
            onChange={(c) => {
              setChannel(c);
              setFiado(null);
              if (c === 'table' && !tableId && !preset?.tabId) setBag(true);
            }}
            options={ORDER_CHANNELS.map((c) => ({
              value: c,
              label: c === 'table' && tableLabel ? `Mesa ${tableLabel}` : PHONE_TYPE[c],
              icon: CHANNEL_ICON[c],
              disabled: !!preset?.tabId && c !== 'table',
            }))}
          />
        )}
        <label className="nsale__search">
          <Search size={18} aria-hidden />
          <input
            ref={searchRef}
            placeholder="Pesquisar"
            aria-label="Buscar produto"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              // Enter com um só resultado já lança o produto (leitor de código / digitação rápida).
              if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && products.length === 1) {
                e.preventDefault();
                choose(products[0]!);
                setSearch('');
              }
            }}
          />
          {search && (
            <button type="button" aria-label="Limpar busca" onClick={() => setSearch('')}>
              <X size={16} />
            </button>
          )}
        </label>

        <div className="nsale__cats" role="tablist" aria-label="Categorias">
          <button
            type="button"
            role="tab"
            aria-selected={cat === null}
            className="nsale__cat"
            onClick={() => setCat(null)}
          >
            Todos
          </button>
          {(menu ?? []).map((c) => (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={c.id === cat}
              className="nsale__cat"
              onClick={() => setCat(c.id)}
            >
              {c.name}
            </button>
          ))}
        </div>

        <div className="nsale__grid" aria-label="Produtos" ref={gridRef}>
          {menu === null ? (
            <Skeleton variant="grid" className="nsale__sk" />
          ) : products.length === 0 ? (
            <p className="nsale__none">Nenhum produto encontrado.</p>
          ) : (
            products.map((p) => {
              const n = inCart(p.id);
              const price = p.soldOut
                ? p.stockOut
                  ? 'Sem estoque'
                  : 'Esgotado'
                : `${brl(p.price)}${p.soldByWeight ? '/kg' : ''}`;
              // Cartão no jeito do print do PedidoJá (0.383, pedido do David): a foto no cartão
              // inteiro, o preço numa pílula no canto de cima e o nome embaixo, numa faixa escura
              // por cima da foto. Sem foto: as iniciais grandes no meio, preço e nome no mesmo lugar.
              return (
                <button
                  key={p.id}
                  type="button"
                  className="nsale__tile"
                  data-in={n > 0 || undefined}
                  data-photo={p.imageId ? '' : undefined}
                  disabled={p.soldOut}
                  aria-label={`${p.name}, ${price}${n > 0 ? `, ${n} na sacola` : ''}`}
                  onClick={() => choose(p)}
                >
                  <span className="nsale__photo">
                    {p.imageId ? (
                      <img src={mediaUrl(p.imageId, 640)!} alt="" loading="lazy" decoding="async" />
                    ) : (
                      <span className="nsale__initials" aria-hidden>
                        {initials(p.name)}
                      </span>
                    )}
                    <span className="nsale__corner" aria-hidden>
                      <span className="nsale__price cm-num" data-out={p.soldOut || undefined}>
                        {price}
                      </span>
                      {!p.soldOut && p.points ? (
                        <span
                          className="nsale__pts"
                          title="Pontos de fidelidade que o cliente identificado ganha com este item"
                        >
                          <Gift size={11} aria-hidden />
                          <span className="cm-num">+{p.points.toLocaleString('pt-BR')}</span>
                          {p.points === 1 ? 'pt' : 'pts'}
                        </span>
                      ) : null}
                    </span>
                    {n > 0 && (
                      <span className="nsale__count cm-num" aria-hidden>
                        {n}
                      </span>
                    )}
                    <span className="nsale__name" aria-hidden>
                      {p.name}
                    </span>
                  </span>
                </button>
              );
            })
          )}
        </div>

        {/* Tablet e notebook (0.318): itens embaixo da grade, com a alça entre os dois. */}
        {!phone && (
          <SaleSplitter
            share={split.share}
            setShare={split.setShare}
            gridRef={gridRef}
            itemsRef={itemsRef}
          />
        )}
        {!phone && itemsSection}
      </div>

      {phone ? phoneBag : sideSection}

      {picking && (
        <OptionPicker
          product={picking}
          onCancel={() => setPicking(null)}
          onConfirm={(ids, n = 1, itemNotes = '') => {
            add(picking, ids, undefined, itemNotes, n);
            setPicking(null);
            // No celular, voltar o foco à busca abriria o teclado a cada item.
            if (!picking.soldByWeight && mouse) searchRef.current?.focus();
          }}
        />
      )}
      {editing && (
        <OptionPicker
          product={editing.product}
          initialIds={editing.optionIds}
          initialQty={editing.product.soldByWeight ? undefined : editing.quantity}
          initialNotes={editing.notes}
          focusNote={editNote}
          confirmLabel="Salvar"
          onCancel={() => setEditing(null)}
          onConfirm={(ids, n = 1, itemNotes = '') => {
            const key = `${editing.product.id}:${[...ids].sort().join(',')}`;
            const patch = editing.product.soldByWeight
              ? { optionIds: ids, key, notes: itemNotes }
              : { optionIds: ids, key, quantity: n, notes: itemNotes };
            setLine(editing, patch);
            setEditing(null);
            // Por peso: depois das opções, confere o peso na balança (só a observação: não).
            if (editing.product.soldByWeight && !editNote)
              setWeighing({
                product: editing.product,
                optionIds: ids,
                line: { ...editing, ...patch },
              });
          }}
        />
      )}
      {weighing && (
        <div
          className="picker"
          role="group"
          aria-label={`Peso de ${weighing.product.name}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setWeighing(null);
          }}
        >
          <div className="picker__panel">
            <WeighForm
              product={weighing.product}
              kgCents={unitCents(weighing.product, weighing.optionIds)}
              initialKg={weighing.line?.quantity}
              confirmLabel={weighing.line ? 'Salvar peso' : 'Adicionar'}
              onCancel={() => setWeighing(null)}
              onConfirm={(kg) => {
                if (weighing.line) setLine(weighing.line, { quantity: kg });
                else add(weighing.product, weighing.optionIds, kg, weighing.notes ?? '');
                setWeighing(null);
                if (mouse) searchRef.current?.focus();
              }}
            />
          </div>
        </div>
      )}
    </dialog>
  );
}

export function OptionPicker({
  product,
  onCancel,
  onConfirm,
  initialIds,
  initialQty,
  initialNotes,
  focusNote = false,
  confirmLabel = 'Adicionar',
}: {
  product: MenuProduct;
  onCancel(): void;
  /** `qty`: quantas unidades (o − n + do pé, no celular); `notes`: a observação do item. */
  onConfirm(ids: string[], qty?: number, notes?: string): void;
  /** Editar um item já lançado: começa com as opções, a quantidade e a observação dele. */
  initialIds?: string[];
  initialQty?: number;
  initialNotes?: string;
  /** Abre com a observação aberta e o cursor nela. */
  focusNote?: boolean;
  confirmLabel?: string;
}) {
  const [qty, setQty] = useState(initialQty ?? 1);
  // Observação do item (0.322, pedido do David: "lá embaixo um botão de observação que abre um
  // campo de texto"). Abre sozinha quando já tem texto ou quando o item não tem opções (aí ela é
  // o que dá para mudar no lápis).
  const [notes, setNotes] = useState(initialNotes ?? '');
  const [noteOpen, setNoteOpen] = useState(
    focusNote || !!initialNotes || product.optionGroups.length === 0,
  );
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const noteId = useId();
  // Depois da folha subir: cursor no fim do texto e o campo à vista acima do pé.
  useEffect(() => {
    if (!focusNote) return;
    const t = window.setTimeout(() => {
      const el = noteRef.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      el.setSelectionRange(el.value.length, el.value.length);
      el.scrollIntoView({ block: 'nearest' });
    }, 300);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Teclado subindo com o campo em uso (0.338.3): a folha encolhe para a parte visível e o campo
  // ficava atrás do pé. A cada mudança da área visível, o campo volta para a vista.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    let t = 0;
    const keep = () => {
      window.clearTimeout(t);
      t = window.setTimeout(() => {
        const el = noteRef.current;
        if (el && document.activeElement === el) el.scrollIntoView({ block: 'nearest' });
      }, 80);
    };
    vv.addEventListener('resize', keep);
    return () => {
      window.clearTimeout(t);
      vv.removeEventListener('resize', keep);
    };
  }, []);
  // Notebook (0.384.1, pedido do David: "não precisar rolar para chegar no Salvar" e "deixar na
  // horizontal"): a janela fica deitada, com os grupos em colunas, a observação sempre aberta ao
  // lado e o pé (Cancelar/Salvar) sempre à vista; só o meio rola.
  const desk = useDevice() === 'desktop';
  const wide = desk && product.optionGroups.length > 0;
  const noteShown = noteOpen || wide;
  function toggleNote() {
    if (wide) {
      noteRef.current?.focus();
      return;
    }
    const open = !noteOpen;
    setNoteOpen(open);
    if (open)
      window.setTimeout(() => {
        noteRef.current?.focus({ preventScroll: true });
        noteRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }, 280);
  }
  // Obrigatório primeiro (redesenho de 30/11), na ordem do cadastro dentro de cada parte.
  const groups = [...product.optionGroups].sort(
    (a, b) => Number(b.minSelect > 0) - Number(a.minSelect > 0),
  );
  // Começa com as opções marcadas como padrão no cadastro do grupo.
  const [sel, setSel] = useState<Record<string, string[]>>(() => {
    const defaults = initialIds ?? defaultOptionIds(product.optionGroups);
    return Object.fromEntries(
      product.optionGroups.map((g) => [
        g.id,
        g.options.filter((o) => defaults.includes(o.id)).map((o) => o.id),
      ]),
    );
  });
  const ids = Object.values(sel).flat();
  const valid = product.optionGroups.every((g) => {
    const n = sel[g.id]?.length ?? 0;
    return n >= g.minSelect && n <= g.maxSelect;
  });
  // Grupos obrigatórios (mínimo no cadastro do grupo) que ainda faltam: travam o Adicionar.
  const missing = product.optionGroups.filter((g) => (sel[g.id]?.length ?? 0) < g.minSelect);
  const [tried, setTried] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  function confirm() {
    if (valid) return onConfirm(ids, qty, notes.trim());
    setTried(true);
    panel.current
      ?.querySelector(`[data-group="${missing[0]?.id}"]`)
      ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  function toggle(gid: string, oid: string, single: boolean) {
    setSel((s) => {
      const cur = s[gid] ?? [];
      if (single) return { ...s, [gid]: [oid] };
      const g = product.optionGroups.find((x) => x.id === gid)!;
      if (cur.includes(oid)) return { ...s, [gid]: cur.filter((x) => x !== oid) };
      if (cur.length >= g.maxSelect) return s;
      return { ...s, [gid]: [...cur, oid] };
    });
  }
  return (
    <div
      className="picker"
      role="group"
      aria-label={`Opções de ${product.name}`}
      onClick={(e) => {
        // Clique no fundo escurecido fecha a escolha.
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        className="picker__panel"
        ref={panel}
        data-opts
        data-wide={wide || undefined}
        style={{ '--picker-cols': Math.min(groups.length, 3) } as CSSProperties}
      >
        <header className="picker__head">
          <span className="cm-sheet__handle picker__grab" aria-hidden />
          {product.imageId && (
            <img className="picker__img" src={mediaUrl(product.imageId, 320)!} alt="" />
          )}
          <div className="picker__titles">
            <h3>{product.name}</h3>
            <span>{brl(product.price)}</span>
          </div>
          <button type="button" className="picker__x" aria-label="Fechar" onClick={onCancel}>
            <X size={20} />
          </button>
        </header>
        <div className="picker__body">
          <div className="picker__groups">
            {groups.map((g) => {
              const single = g.minSelect === 1 && g.maxSelect === 1;
              const need = groupNeed(g, sel[g.id]?.length ?? 0);
              return (
                <fieldset
                  key={g.id}
                  className="picker__group"
                  data-group={g.id}
                  data-need={need}
                  data-late={(tried && need === 'required') || undefined}
                >
                  <legend>
                    <span className="picker__name">
                      {g.name}{' '}
                      <span className="cm-hint">
                        {single
                          ? 'escolha 1'
                          : g.minSelect > 0
                            ? g.minSelect === g.maxSelect
                              ? `escolha ${g.minSelect}`
                              : `escolha de ${g.minSelect} a ${g.maxSelect}`
                            : `até ${g.maxSelect}`}
                      </span>
                    </span>
                    <span className="picker__need" data-need={need}>
                      {need === 'done' ? (
                        <>
                          <CheckIcon size={12} strokeWidth={3} aria-hidden /> Escolhido
                        </>
                      ) : need === 'required' ? (
                        'Obrigatório'
                      ) : (
                        'Opcional'
                      )}
                    </span>
                  </legend>
                  {g.options.map((o) => {
                    const on = sel[g.id]?.includes(o.id) ?? false;
                    // Complemento com ficha técnica sem estoque: aparece, mas não dá para escolher.
                    const out = !!o.stockOut && !on;
                    return (
                      <label key={o.id} className="picker__opt" data-out={out || undefined}>
                        <input
                          type={single ? 'radio' : 'checkbox'}
                          name={g.id}
                          checked={on}
                          disabled={out}
                          onChange={() => toggle(g.id, o.id, single)}
                        />
                        <span>{o.name}</span>
                        {out ? (
                          <span className="picker__out">Sem estoque</span>
                        ) : (
                          toCents(o.priceDelta) > 0 && (
                            <span className="cm-hint">+ {brl(o.priceDelta)}</span>
                          )
                        )}
                      </label>
                    );
                  })}
                </fieldset>
              );
            })}
          </div>
          <div className="picker__note" data-open={noteShown || undefined}>
            <button
              type="button"
              className="picker__note-btn"
              aria-expanded={noteShown}
              aria-controls={noteId}
              onClick={toggleNote}
            >
              <MessageSquareText size={18} aria-hidden />
              <span className="picker__note-label">Observação</span>
              {!noteShown && notes.trim() && (
                <span className="picker__note-peek">{notes.trim()}</span>
              )}
              <ChevronDown size={16} aria-hidden className="picker__note-chev" />
            </button>
            <div className="picker__note-body" id={noteId} inert={!noteShown}>
              <div className="picker__note-inner">
                <textarea
                  ref={noteRef}
                  className="cm-input picker__note-text"
                  aria-label={`Observação de ${product.name}`}
                  placeholder="Ex.: sem cebola, ponto da carne, molho à parte"
                  rows={3}
                  maxLength={200}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
                <span className="picker__note-count cm-num" aria-hidden>
                  {notes.length}/200
                </span>
              </div>
            </div>
          </div>
        </div>
        <div className="picker__foot">
          {/* Por peso a quantidade é o peso da balança: sem o − n +. */}
          {!product.soldByWeight && (
            <span className="picker__qty" aria-label="Quantidade">
              <button
                type="button"
                aria-label="Diminuir"
                disabled={qty <= 1}
                onClick={() => setQty((q) => Math.max(1, q - 1))}
              >
                <Minus size={20} />
              </button>
              <span className="cm-num">{qty}</span>
              <button type="button" aria-label="Aumentar" onClick={() => setQty((q) => q + 1)}>
                <Plus size={20} />
              </button>
            </span>
          )}
          <span className="picker__total">
            <strong>{brl(fromCents(unitCents(product, ids)))}</strong>
            {missing.length > 0 && (
              <span className="picker__missing" role="status">
                Escolha {missing.map((g) => g.name).join(', ')}
              </span>
            )}
          </span>
          <div className="picker__acts">
            <Button variant="secondary" className="picker__cancel" onClick={onCancel}>
              Cancelar
            </Button>
            <Button
              className="picker__go"
              aria-disabled={!valid || undefined}
              data-blocked={!valid || undefined}
              onClick={confirm}
            >
              <span className="picker__go-desk">{confirmLabel}</span>
              <span className="picker__go-phone">
                {missing.length
                  ? `Escolha ${missing[0]!.name.toLowerCase()}`
                  : `${confirmLabel} · ${brl(fromCents(unitCents(product, ids) * qty))}`}
              </span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
