import {
  Bike,
  Check,
  ChevronRight,
  Clock,
  MapPin,
  MapPinned,
  ShoppingBag,
  Store,
  UtensilsCrossed,
} from 'lucide-react';
import { lazy, Suspense, useState, type ReactElement } from 'react';
import { useNavigate } from 'react-router';
import { toCents } from '@comandou/shared';
import { Modal, useToast } from '../../design-system';
import { api, ApiError } from '../../lib/api';
import { brl } from '../../lib/money';
import { AddressFields } from './AddressFields';
import { useStore } from './context';
import { TableCard } from './TableCard';
import {
  addressLine,
  type AccountState,
  type PinnedQuote,
  type SavedAddress,
  guestPinFor,
  rememberGuestPin,
  tableIdFromQr,
} from './store';
import './order-mode.css';
import { haptic } from '../../lib/haptics';

const AddressPin = lazy(() => import('./AddressPin'));
// A câmera só baixa quando o cliente toca em "Na mesa".
const QrScanner = lazy(() =>
  import('../../features/ui/QrScanner').then((m) => ({ default: m.QrScanner })),
);

type Mode = 'delivery' | 'pickup' | 'table';

/**
 * Cardápio do Início de app (0.306, pedido do David): antes dos produtos, o cliente escolhe como
 * vai pedir (Delivery, Retirar ou Na mesa) e confirma a localização:
 * - Delivery: o endereço de entrega com o ponto no mapa (o mesmo mapa da sacola). O ponto
 *   confirmado fica no endereço salvo da conta (ou neste aparelho, sem conta) e a sacola já
 *   abre com ele.
 * - Retirar: onde fica a loja e o tempo de preparo.
 * - Na mesa: lê o QR Code da mesa; a mesa confere se o celular está no restaurante (TableHere).
 */
export function OrderModeCard() {
  const { menu, customer, setCustomer, table, enterTable, account } = useStore();
  const navigate = useNavigate();
  const toast = useToast();
  const [scan, setScan] = useState(false);
  const [locate, setLocate] = useState(false);
  const s = menu.store;
  // Mesa do QR Code: no lugar do Delivery/Retirar, a mesa e os atalhos dela.
  if (table) return <TableCard />;
  const options: { value: Mode; label: string; hint: string; icon: ReactElement }[] = [];
  if (s.acceptsDelivery)
    options.push({
      value: 'delivery',
      label: 'Delivery',
      hint: `${s.etaMin}–${s.etaMax} min`,
      icon: <Bike />,
    });
  if (s.acceptsPickup)
    options.push({ value: 'pickup', label: 'Retirar', hint: 'No balcão', icon: <ShoppingBag /> });
  if (s.tables && s.isOpen)
    options.push({
      value: 'table',
      label: 'Na mesa',
      hint: 'Estou aqui',
      icon: <UtensilsCrossed />,
    });
  if (!options.length) return null;
  const mode: Mode =
    customer.channel === 'pickup' && s.acceptsPickup
      ? 'pickup'
      : s.acceptsDelivery
        ? 'delivery'
        : s.acceptsPickup
          ? 'pickup'
          : 'table';

  const pick = (m: Mode) => {
    haptic('select');
    if (m === 'table') return setScan(true);
    setCustomer((c) => ({ ...c, channel: m }));
  };

  const me = account?.customer ?? null;
  const saved = account?.addresses ?? [];
  const home = saved.find((a) => a.isDefault) ?? saved[0] ?? null;
  const typed = !!(customer.street.trim() && customer.number.trim() && customer.district.trim());
  const guestPin = !me && typed ? guestPinFor(customer) : null;
  const addrText = home ? addressLine(home) : typed ? addressLine(customer) : null;
  const confirmed = home ? !!(home.lat && home.lng) : !!guestPin;
  const fee = s.deliveryZones
    ? 'Taxa pelo bairro'
    : toCents(s.deliveryFee)
      ? `Entrega ${brl(s.deliveryFee)}`
      : 'Entrega grátis';

  return (
    <section className="om" aria-labelledby="om-title">
      <h2 className="om__title" id="om-title">
        Como você vai pedir?
      </h2>
      <div className="om__modes" role="radiogroup" aria-label="Como você vai pedir">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={mode === o.value}
            className="om__mode"
            data-mode={o.value}
            onClick={() => pick(o.value)}
          >
            <span className="om__mode-ic" aria-hidden>
              {o.icon}
            </span>
            <strong>{o.label}</strong>
            <small>{o.hint}</small>
            {mode === o.value && (
              <span className="om__check" aria-hidden>
                <Check size={12} strokeWidth={3} />
              </span>
            )}
          </button>
        ))}
      </div>

      {mode === 'delivery' && (
        <button
          type="button"
          className="om__where"
          data-ok={(addrText && confirmed) || undefined}
          onClick={() => setLocate(true)}
        >
          <span className="om__where-ic" aria-hidden>
            {addrText && confirmed ? <MapPinned size={20} /> : <MapPin size={20} />}
          </span>
          <span className="om__where-text">
            <small>
              {addrText
                ? confirmed
                  ? 'Entregar em · local confirmado'
                  : 'Entregar em · confirme no mapa'
                : 'Onde vamos entregar?'}
            </small>
            <strong>{addrText ?? 'Informe o endereço e confirme no mapa'}</strong>
            <span className="om__where-fee">
              <Clock size={13} aria-hidden /> {s.etaMin}–{s.etaMax} min · {fee}
            </span>
          </span>
          {addrText && confirmed ? (
            <span className="om__ok">
              <Check size={14} strokeWidth={3} aria-hidden /> Confirmado
            </span>
          ) : (
            <span className="om__go">
              Confirmar <ChevronRight size={16} aria-hidden />
            </span>
          )}
        </button>
      )}

      {mode === 'pickup' && (
        <a
          className="om__where"
          data-ok
          href={
            menu.restaurant.address
              ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(menu.restaurant.address)}`
              : undefined
          }
          target="_blank"
          rel="noopener noreferrer"
        >
          <span className="om__where-ic" aria-hidden>
            <Store size={20} />
          </span>
          <span className="om__where-text">
            <small>Retire em · fica pronto em {s.etaMin} min</small>
            <strong>{menu.restaurant.address || menu.restaurant.name}</strong>
          </span>
          {menu.restaurant.address && (
            <span className="om__go">
              Mapa <ChevronRight size={16} aria-hidden />
            </span>
          )}
        </a>
      )}

      {locate && (
        <LocateModal
          home={home}
          logged={!!me}
          onClose={() => setLocate(false)}
          onAddNew={() => {
            setLocate(false);
            navigate('/pedir/conta/enderecos/novo');
          }}
        />
      )}

      {scan && (
        <Suspense fallback={null}>
          <QrScanner
            open
            onClose={() => setScan(false)}
            title="Pedir na mesa"
            hint="Aponte para o QR Code colado na mesa. Depois a gente confere se você está no restaurante."
            onResult={(text) => {
              setScan(false);
              const id = tableIdFromQr(text, window.location.host);
              if (!id) return toast('Este QR Code não é de uma mesa deste restaurante', 'danger');
              enterTable(id);
              navigate('/pedir', { replace: true });
              window.scrollTo({ top: 0 });
            }}
          />
        </Suspense>
      )}
    </section>
  );
}

/**
 * Confirmar o local da entrega: com conta, o endereço salvo (o ponto fica nele); sem conta, o
 * endereço digitado (o ponto fica neste aparelho e a sacola usa).
 */
function LocateModal({
  home,
  logged,
  onClose,
  onAddNew,
}: {
  home: SavedAddress | null;
  logged: boolean;
  onClose(): void;
  onAddNew(): void;
}) {
  const { menu, customer, setCustomer, setAccount, account } = useStore();
  const toast = useToast();
  const [pinned, setPinned] = useState<PinnedQuote | null>(null);
  const [busy, setBusy] = useState(false);
  const [chosen, setChosen] = useState<SavedAddress | null>(home);
  const saved = account?.addresses ?? [];
  const typed = !!(customer.street.trim() && customer.number.trim() && customer.district.trim());

  async function save() {
    if (!pinned) return;
    setBusy(true);
    try {
      if (logged && chosen) {
        await api(`/store/account/addresses/${chosen.id}`, {
          method: 'PATCH',
          json: { lat: pinned.lat, lng: pinned.lng, isDefault: true },
        });
        setAccount(await api<AccountState>('/store/account'));
      } else {
        rememberGuestPin(customer, pinned);
      }
      setCustomer((c) => ({ ...c, channel: 'delivery' }));
      toast('Local da entrega confirmado', 'success');
      onClose();
    } catch (e) {
      toast((e as ApiError).message || 'Não deu para salvar agora', 'danger');
    } finally {
      setBusy(false);
    }
  }

  const covered = !!pinned?.quote.covered || !menu.store.deliveryZones;
  return (
    <Modal open title="Confirme o local da entrega" onClose={onClose}>
      <div className="om-locate">
        {logged && saved.length > 0 ? (
          <div className="om-locate__list" role="radiogroup" aria-label="Endereço">
            {saved.map((a) => (
              <button
                key={a.id}
                type="button"
                role="radio"
                aria-checked={chosen?.id === a.id}
                className="om-locate__addr"
                onClick={() => {
                  setChosen(a);
                  setPinned(null);
                }}
              >
                <MapPin size={16} aria-hidden />
                <span>
                  <strong>{a.label || 'Endereço'}</strong>
                  <small>{addressLine(a)}</small>
                </span>
                {a.lat && a.lng ? <Check size={16} aria-label="Local confirmado" /> : null}
              </button>
            ))}
            <button type="button" className="om-locate__new" onClick={onAddNew}>
              + Outro endereço
            </button>
          </div>
        ) : logged ? (
          <div className="om-locate__empty">
            <p>Você ainda não tem endereço salvo.</p>
            <button type="button" className="cta" onClick={onAddNew}>
              Adicionar endereço
            </button>
          </div>
        ) : (
          <AddressFields
            value={customer}
            onChange={(patch) => setCustomer((c) => ({ ...c, ...patch }))}
            city={menu.restaurant.city}
            state={menu.restaurant.state}
          />
        )}
        {(chosen || (!logged && typed)) && (
          <Suspense fallback={<p className="form-hint">Carregando o mapa…</p>}>
            <AddressPin
              key={chosen ? `${chosen.id}:${chosen.lat ?? '-'}` : `guest:${addressLine(customer)}`}
              address={chosen ?? customer}
              saved={
                chosen?.lat && chosen.lng
                  ? { lat: Number(chosen.lat), lng: Number(chosen.lng) }
                  : !chosen
                    ? guestPinFor(customer)
                    : null
              }
              onChange={setPinned}
            />
          </Suspense>
        )}
        {(chosen || (!logged && typed)) && (
          <button
            type="button"
            className="cta om-locate__save"
            disabled={!pinned || !covered || busy}
            onClick={() => void save()}
          >
            {busy ? 'Salvando…' : pinned ? 'Confirmar este local' : 'Confirme o pino no mapa'}
          </button>
        )}
      </div>
    </Modal>
  );
}

/**
 * Forma de pedir dentro do Finalizar pedido (03/12, David: "no checkout dê a opção de mudar a
 * entrega, selecionar uma das três"): Delivery, Retirar e Na mesa, as mesmas do "Como você vai
 * pedir?" do cardápio. "Na mesa" lê o QR Code. Já na mesa (QR Code lido), a troca some: o pedido
 * é só para a mesa (0.314).
 */
export function CheckoutModes() {
  const { menu, customer, setCustomer, table, enterTable } = useStore();
  const toast = useToast();
  const [scan, setScan] = useState(false);
  const s = menu.store;
  // Quem leu o QR Code da mesa pede só para ela (0.314): sem a troca para Delivery ou Retirar.
  if (table) return null;
  const options: { value: Mode; label: string; icon: ReactElement }[] = [];
  if (s.acceptsDelivery) options.push({ value: 'delivery', label: 'Delivery', icon: <Bike /> });
  if (s.acceptsPickup) options.push({ value: 'pickup', label: 'Retirar', icon: <ShoppingBag /> });
  if (s.tables && s.isOpen)
    options.push({ value: 'table', label: 'Na mesa', icon: <UtensilsCrossed /> });
  if (options.length < 2) return null;
  const mode: Mode =
    customer.channel === 'pickup' && s.acceptsPickup
      ? 'pickup'
      : s.acceptsDelivery
        ? 'delivery'
        : 'pickup';
  const idx = Math.max(
    0,
    options.findIndex((o) => o.value === mode),
  );

  const pick = (m: Mode) => {
    if (m === mode) return;
    haptic('select');
    if (m === 'table') return setScan(true);
    setCustomer((c) => ({ ...c, channel: m }));
  };

  return (
    <>
      <div
        className="ck-modes"
        role="radiogroup"
        aria-label="Como você vai pedir"
        style={{ '--n': options.length, '--k': idx } as React.CSSProperties}
      >
        <span className="ck-modes__thumb" data-mode={mode} aria-hidden />
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={mode === o.value}
            className="ck-modes__opt"
            data-mode={o.value}
            onClick={() => pick(o.value)}
          >
            {o.icon}
            <span>{o.label}</span>
          </button>
        ))}
      </div>
      {scan && (
        <Suspense fallback={null}>
          <QrScanner
            open
            onClose={() => setScan(false)}
            title="Pedir na mesa"
            hint="Aponte para o QR Code colado na mesa. Depois a gente confere se você está no restaurante."
            onResult={(text) => {
              setScan(false);
              const id = tableIdFromQr(text, window.location.host);
              if (!id) return toast('Este QR Code não é de uma mesa deste restaurante', 'danger');
              enterTable(id);
            }}
          />
        </Suspense>
      )}
    </>
  );
}
