import {
  createContext,
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useAuth } from '../../app/auth';
import { useToast } from '../../design-system';
import type { OrderCustomer } from '../customers/CustomerPicker';
import type { SaleSnapshot } from './NewSaleModal';
import { SaleMini } from './SaleMini';

const NewSaleModal = lazy(() =>
  import('./NewSaleModal').then((m) => ({ default: m.NewSaleModal })),
);

/** Venda começada pela conversa do WhatsApp: de quem é, como está e o que tem escolhido. */
export interface ChatSale {
  chatId: string;
  /** Nova venda = componente novo (o carrinho da anterior não vaza). */
  key: number;
  name: string;
  customer: OrderCustomer;
  open: boolean;
  items: number;
  /** Em centavos. */
  total: number;
  /** Tudo o que estava escolhido quando foi guardada (para voltar depois de recarregar). */
  snapshot?: SaleSnapshot | null;
}

interface ChatSaleApi {
  sale: ChatSale | null;
  /** Novo pedido para o cliente da conversa; a mesma conversa volta para a venda que já existe. */
  start(chatId: string, name: string, customer: OrderCustomer): void;
}

const Ctx = createContext<ChatSaleApi>({ sale: null, start: () => undefined });

/** A venda da conversa do WhatsApp, que vale no app inteiro. */
export const useChatSale = () => useContext(Ctx);

const storeKey = (tenantId: string, userId: string) => `cm.chatSale:${tenantId}:${userId}`;

function readSaved(key: string | null): ChatSale | null {
  if (!key) return null;
  try {
    const s = JSON.parse(localStorage.getItem(key) ?? 'null') as ChatSale | null;
    if (!s || typeof s.chatId !== 'string' || !s.customer || !Array.isArray(s.snapshot?.cart))
      return null;
    // Volta sempre minimizada: quem recarregou o app escolhe quando retomar.
    return { ...s, key: Date.now(), open: false };
  } catch {
    return null;
  }
}

/**
 * Venda aberta pela conversa do WhatsApp (0.383; 0.383.1, pedido do David: "mesmo se eu sair da
 * tela do WhatsApp, o pedido vai continuar lá"). Mora no topo do app, não na tela do WhatsApp:
 * trocar de tela mantém a caixinha minimizada e a venda montada, e tudo o que está escolhido fica
 * guardado no aparelho (por pessoa), então nem recarregar o app perde o pedido. Só sai quando é
 * lançado ou descartado no X da caixinha.
 */
export function ChatSaleProvider({ children }: { children: ReactNode }) {
  const me = useAuth().me;
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const key = me ? storeKey(me.tenant.id, me.user.id) : null;
  const [sale, setSaleState] = useState<ChatSale | null>(() => readSaved(key));
  const saleRef = useRef<ChatSale | null>(sale);
  // Restaurante ou pessoa trocou (outro login no mesmo aparelho): a venda guardada é a dela.
  const keyRef = useRef(key);
  useEffect(() => {
    if (keyRef.current === key) return;
    keyRef.current = key;
    const s = readSaved(key);
    saleRef.current = s;
    setSaleState(s);
  }, [key]);

  const setSale = useCallback(
    (next: ChatSale | null | ((s: ChatSale | null) => ChatSale | null)) => {
      const v = typeof next === 'function' ? next(saleRef.current) : next;
      saleRef.current = v;
      setSaleState(v);
      if (!keyRef.current) return;
      try {
        if (v) localStorage.setItem(keyRef.current, JSON.stringify({ ...v, open: false }));
        else localStorage.removeItem(keyRef.current);
      } catch {
        /* aba anônima ou cheia: vale até fechar o app */
      }
    },
    [],
  );

  const start = useCallback(
    (chatId: string, name: string, customer: OrderCustomer) => {
      const s = saleRef.current;
      if (s?.chatId === chatId) {
        setSale({ ...s, open: true });
        return;
      }
      if (
        s &&
        s.items > 0 &&
        !window.confirm(
          `O pedido de ${s.name} está minimizado com ${s.items} ${s.items === 1 ? 'item' : 'itens'}. Descartar e começar o de ${name}?`,
        )
      )
        return;
      setSale({ chatId, key: Date.now(), name, customer, open: true, items: 0, total: 0 });
    },
    [setSale],
  );

  function discard() {
    const s = saleRef.current;
    if (!s) return;
    if (
      s.items > 0 &&
      !window.confirm(`Descartar o pedido de ${s.name}? Os itens escolhidos saem.`)
    )
      return;
    setSale(null);
  }

  const here =
    !!sale &&
    location.pathname === '/whatsapp' &&
    new URLSearchParams(location.search).get('c') === sale.chatId;
  const api = useMemo(() => ({ sale, start }), [sale, start]);

  return (
    <Ctx.Provider value={api}>
      {children}
      {sale && (
        <Suspense fallback={null}>
          <NewSaleModal
            key={sale.key}
            open={sale.open}
            initial={sale.snapshot}
            preset={{ customer: sale.customer, label: sale.name }}
            onMinimize={() => setSale((s) => (s ? { ...s, open: false } : s))}
            onDraft={(d) => setSale((s) => (s ? { ...s, ...d } : s))}
            onSnapshot={(snapshot) => setSale((s) => (s ? { ...s, snapshot } : s))}
            onClose={() => {
              // Esc, Cancelar e o X com itens escolhidos minimizam (nada se perde sem querer);
              // sem itens, a venda some.
              const s = saleRef.current;
              if (!s) return;
              if (s.items > 0) {
                setSale({ ...s, open: false });
                toast('A venda ficou minimizada. Para descartar, use o X da caixinha.');
              } else setSale(null);
            }}
            onCreated={() => setSale(null)}
          />
        </Suspense>
      )}
      {sale && !sale.open && (
        <SaleMini
          name={sale.name}
          items={sale.items}
          total={sale.total}
          onResume={() => setSale((s) => (s ? { ...s, open: true } : s))}
          onDiscard={discard}
          onOpenChat={
            here ? undefined : () => navigate(`/whatsapp?c=${encodeURIComponent(sale.chatId)}`)
          }
        />
      )}
    </Ctx.Provider>
  );
}
