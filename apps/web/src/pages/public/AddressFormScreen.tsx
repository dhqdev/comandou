import { Briefcase, Check, Home, MapPin, Star } from 'lucide-react';
import { lazy, Suspense, useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useToast } from '../../design-system';
import { api, ApiError } from '../../lib/api';
import { maskCep } from '../../lib/cep';
import { haptic } from '../../lib/haptics';
import { movedAddress } from './AddressEdit';
import { AddressDraft, AddressFields, addressPayload } from './AddressFields';
import { useStore } from './context';
import {
  guestPinFor,
  rememberGuestPin,
  type AccountState,
  type PinnedQuote,
  type SavedAddress,
} from './store';
import { ScreenHeader, Switch } from './ui';
import './address-form.css';

const AddressPin = lazy(() => import('./AddressPin'));

/**
 * Endereço em uma tela só dele (0.320, pedido do David: "quando eu clicar em novo endereço quero
 * que ele abra uma nova página e me dê a opção de colocar tudo e salvar").
 *
 * - `/pedir/conta/enderecos/novo` e `/pedir/conta/enderecos/:id` (editar).
 * - Com conta: nome do lugar (Casa, Trabalho ou um nome livre), os campos, o ponto no mapa e
 *   "Usar como padrão"; Salvar grava na conta e volta para a tela de onde veio. Na sacola, o
 *   endereço novo já volta escolhido (`takePickedAddress`).
 * - Sem conta: os mesmos campos e o mapa, e Salvar guarda o endereço do pedido neste aparelho.
 */

const PICK_KEY = 'cm-sf-pick-address';

/** Endereço salvo agora: a sacola abre com ele escolhido. */
export function rememberPickedAddress(id: string) {
  try {
    sessionStorage.setItem(PICK_KEY, id);
  } catch {
    /* sem armazenamento: a sacola escolhe o padrão */
  }
}
/** Lê e apaga o endereço salvo agora (só uma vez). */
export function takePickedAddress(): string | null {
  try {
    const v = sessionStorage.getItem(PICK_KEY);
    sessionStorage.removeItem(PICK_KEY);
    return v;
  } catch {
    return null;
  }
}

const KINDS: { label: string; icon: ReactNode }[] = [
  { label: 'Casa', icon: <Home size={18} /> },
  { label: 'Trabalho', icon: <Briefcase size={18} /> },
  { label: 'Outro', icon: <MapPin size={18} /> },
];

const draftOf = (a: SavedAddress): AddressDraft => ({
  cep: maskCep(a.cep ?? ''),
  street: a.street,
  number: a.number,
  district: a.district,
  city: a.city ?? '',
  state: a.state ?? '',
  complement: a.complement ?? '',
  reference: a.reference ?? '',
});

export function AddressFormScreen() {
  const { id } = useParams();
  const { account } = useStore();
  // Editar pelo link: espera a conta chegar para preencher os campos.
  if (id && id !== 'novo' && !account) return null;
  return <AddressForm key={id ?? 'novo'} />;
}

function AddressForm() {
  const { id } = useParams();
  const { account, setAccount, menu, customer, setCustomer } = useStore();
  const navigate = useNavigate();
  const toast = useToast();
  const me = account?.customer ?? null;
  const editing = id && id !== 'novo' ? account?.addresses.find((a) => a.id === id) : undefined;
  const count = account?.addresses.length ?? 0;

  // Sem conta (ou conta sem endereço ainda): começa pelo que já foi digitado no pedido.
  const [form, setForm] = useState<AddressDraft>(() =>
    editing
      ? draftOf(editing)
      : {
          cep: customer.cep,
          street: customer.street,
          number: customer.number,
          district: customer.district,
          city: customer.city,
          state: customer.state,
          complement: customer.complement,
          reference: customer.reference,
        },
  );
  // Tipo do lugar (Casa, Trabalho ou Outro com um nome livre).
  const first = editing?.label?.trim() ?? '';
  const [kind, setKind] = useState(() =>
    editing
      ? first === 'Casa' || first === 'Trabalho'
        ? first
        : first
          ? 'Outro'
          : ''
      : count === 0
        ? 'Casa'
        : '',
  );
  const [name, setName] = useState(first === 'Casa' || first === 'Trabalho' ? '' : first);
  const label = kind === 'Outro' ? name.trim() || 'Outro' : kind;
  const [isDefault, setIsDefault] = useState(editing ? editing.isDefault : count === 0);
  const [pinned, setPinned] = useState<PinnedQuote | null>(null);
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const typedOk = !!(form.street.trim() && form.number.trim() && form.district.trim());
  const moved = editing ? movedAddress(editing, form) : true;
  const savedPoint =
    editing && !moved && editing.lat && editing.lng
      ? { lat: Number(editing.lat), lng: Number(editing.lng) }
      : !me && typedOk
        ? guestPinFor(form)
        : null;
  // Com áreas de entrega, o endereço só vale com o local confirmado no mapa.
  const needsPin = !!menu.store.deliveryZones && !savedPoint && !pinned;

  function leave() {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate(me ? '/pedir/conta/enderecos' : '/pedir/sacola', { replace: true });
  }

  async function save() {
    if (busy) return;
    if (!typedOk || needsPin) {
      setAsk(true);
      haptic('warning');
      return;
    }
    const p = addressPayload(form);
    const point = pinned ? { lat: pinned.lat, lng: pinned.lng } : null;
    if (!me) {
      // Sem conta: vira o endereço do pedido (e o ponto fica guardado no aparelho).
      setCustomer((c) => ({ ...c, ...form }));
      if (point) rememberGuestPin(form, point);
      haptic('success');
      return leave();
    }
    setBusy(true);
    setError(null);
    const body = {
      ...p,
      label: label || null,
      complement: p.complement ?? null,
      reference: p.reference ?? null,
      cep: p.cep ?? null,
      city: p.city ?? null,
      state: p.state ?? null,
      isDefault,
      // Ponto confirmado no mapa; endereço mudou sem ponto novo: o antigo sai.
      ...(point ? point : editing && moved ? { lat: null, lng: null } : {}),
    };
    try {
      const a = editing
        ? await api<SavedAddress>(`/store/account/addresses/${editing.id}`, {
            method: 'PATCH',
            json: body,
          })
        : await api<SavedAddress>('/store/account/addresses', { method: 'POST', json: body });
      const acc = await api<AccountState>('/store/account').catch(() => null);
      setAccount(
        acc ?? {
          customer: me,
          addresses: editing
            ? account!.addresses.map((x) => (x.id === a.id ? a : x))
            : [...account!.addresses, a],
        },
      );
      rememberPickedAddress(a.id);
      haptic('success');
      toast(editing ? 'Endereço atualizado' : 'Endereço salvo', 'success');
      leave();
    } catch (e) {
      haptic('error');
      setError(e instanceof ApiError ? e.message : 'Não deu para salvar agora. Tente de novo.');
    } finally {
      setBusy(false);
    }
  }

  if (id && id !== 'novo' && account && !editing) {
    // Endereço que não existe (apagado em outro aparelho): volta para a lista.
    return (
      <div className="sf-wrap sf-page">
        <ScreenHeader title="Endereço" back="/pedir/conta/enderecos" />
        <p className="form-hint">Esse endereço não está mais na sua conta.</p>
      </div>
    );
  }

  return (
    <div className="sf-wrap sf-page adf">
      <ScreenHeader
        title={editing ? 'Editar endereço' : 'Novo endereço'}
        back={me ? '/pedir/conta/enderecos' : '/pedir/sacola'}
      />
      <form
        className="adf__form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {me && (
          <section className="adf__card">
            <h2 className="adf__title">Que lugar é esse?</h2>
            <div className="adf__kinds" role="radiogroup" aria-label="Tipo do endereço">
              {KINDS.map((k) => (
                <button
                  key={k.label}
                  type="button"
                  role="radio"
                  aria-checked={kind === k.label}
                  className="adf__kind"
                  onClick={() => {
                    haptic('select');
                    setKind(k.label);
                  }}
                >
                  <span className="adf__kind-ico" aria-hidden>
                    {k.icon}
                  </span>
                  {k.label}
                </button>
              ))}
            </div>
            {kind === 'Outro' && (
              <label className="f adf__name">
                <span>Nome do lugar</span>
                <input
                  maxLength={30}
                  autoFocus={!editing}
                  placeholder="Ex.: Casa da mãe, Academia"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
            )}
          </section>
        )}

        <section className="adf__card">
          <h2 className="adf__title">Endereço</h2>
          <AddressFields
            value={form}
            onChange={(patch) => setForm((f) => ({ ...f, ...patch }))}
            city={menu.restaurant.city}
            state={menu.restaurant.state}
          />
        </section>

        <section className="adf__card adf__card--map">
          <h2 className="adf__title">Local no mapa</h2>
          {typedOk ? (
            <Suspense fallback={<p className="form-hint">Carregando o mapa…</p>}>
              <AddressPin
                key={editing ? editing.id : 'novo'}
                address={form}
                saved={savedPoint}
                onChange={(v) => {
                  setPinned(v);
                  if (v) setAsk(false);
                }}
              />
            </Suspense>
          ) : (
            <p className="adf__hint">
              <MapPin size={16} aria-hidden /> Preencha rua, número e bairro e o mapa aparece aqui
              para você confirmar o local.
            </p>
          )}
        </section>

        {me && (
          <label className="adf__card adf__default">
            <span className="adf__default-ico" aria-hidden>
              <Star size={18} />
            </span>
            <span className="adf__default-text">
              <strong>Usar como padrão</strong>
              <small>A sacola já abre com este endereço</small>
            </span>
            <Switch label="Usar como padrão" checked={isDefault} onChange={setIsDefault} />
          </label>
        )}

        {ask && (!typedOk || needsPin) && (
          <p className="form-error" role="alert">
            {typedOk
              ? 'Confirme o local no mapa antes de salvar.'
              : 'Preencha rua, número e bairro.'}
          </p>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        <div className="adf__save">
          <button className="cta" disabled={busy}>
            <Check size={18} aria-hidden />
            {busy ? 'Salvando…' : me ? 'Salvar endereço' : 'Usar este endereço'}
          </button>
        </div>
      </form>
    </div>
  );
}
