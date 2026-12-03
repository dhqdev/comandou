import { isValidCnpj, isValidCpf, BIRTHDAY_MONTHS } from '@comandou/shared';
import {
  Cake,
  Check,
  ChevronLeft,
  IdCard,
  Mail,
  MapPin,
  Megaphone,
  PartyPopper,
  ReceiptText,
  UserRound,
} from 'lucide-react';
import { CSSProperties, FormEvent, lazy, ReactNode, Suspense, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { useToast } from '../../design-system';
import { api, ApiError } from '../../lib/api';
import { birthdayForm, readBirthday } from '../../lib/birthday';
import { maskDocument, onlyDigits } from '../../lib/br-format';
import { AddressDraft, AddressFields, addressPayload } from './AddressFields';
import { useStore } from './context';
import { ProfilePhoto } from './ProfilePhoto';
import { AccountState, addressLine, CustomerAccount, PinnedQuote } from './store';
import { Switch } from './ui';
import './signup-steps.css';

const AddressPin = lazy(() => import('./AddressPin'));

/**
 * Cadastro em etapas (0.313, pedido do David: "faça sessões para ele ir preenchendo, como colocar o
 * CPF, nome, aonde mora, mas faça abas bonitas e intuitivas"). A conta nasce só com o celular e o
 * nome (código do WhatsApp ou senha); logo depois esta tela completa o resto em abas: Você (nome,
 * e-mail, aniversário), CPF (vai na nota), Onde mora (endereço com o ponto no mapa) e Pronto.
 * Cada aba salva ao avançar; as opcionais têm "Agora não". Quem veio da sacola volta para ela.
 */
type StepId = 'voce' | 'cpf' | 'casa' | 'pronto';
const STEPS: { id: StepId; label: string; icon: ReactNode }[] = [
  { id: 'voce', label: 'Você', icon: <UserRound size={18} /> },
  { id: 'cpf', label: 'CPF', icon: <IdCard size={18} /> },
  { id: 'casa', label: 'Onde mora', icon: <MapPin size={18} /> },
  { id: 'pronto', label: 'Pronto', icon: <PartyPopper size={18} /> },
];

type Back = { back?: 'checkout' | 'reserve' } | null;

/** Endereço da conta como rascunho vazio (cidade e UF da loja entram pelo AddressFields). */
const EMPTY: AddressDraft = {
  cep: '',
  street: '',
  number: '',
  district: '',
  city: '',
  state: '',
  complement: '',
  reference: '',
};

export function SignupStepsScreen() {
  const { account } = useStore();
  const me = account?.customer;
  if (!account) return null;
  // Sem conta (saiu, sessão vencida): volta para entrar.
  if (!me) return <Navigate to="/pedir/conta" replace />;
  return <SignupSteps me={me} account={account} />;
}

function SignupSteps({ me, account }: { me: CustomerAccount; account: AccountState }) {
  const { menu, setAccount, table } = useStore();
  const navigate = useNavigate();
  const back = (useLocation().state as Back)?.back;
  const toast = useToast();
  const [step, setStep] = useState<StepId>('voce');
  // Para onde a aba anda (a próxima entra pela direita, a anterior pela esquerda).
  const [dir, setDir] = useState<1 | -1>(1);
  const [done, setDone] = useState<Set<StepId>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [you, setYou] = useState({
    name: me.name,
    email: me.email ?? '',
    birthday: birthdayForm(me),
    optIn: me.marketingOptIn,
  });
  const [cpf, setCpf] = useState(maskDocument(me.cpf ?? ''));
  const home = account.addresses.find((a) => a.isDefault) ?? account.addresses[0] ?? null;
  const [addr, setAddr] = useState<AddressDraft>(EMPTY);
  const [label, setLabel] = useState('Casa');
  const [pinned, setPinned] = useState<PinnedQuote | null>(null);

  const idx = STEPS.findIndex((s) => s.id === step);
  const bday = readBirthday(you.birthday);
  const cpfDigits = onlyDigits(cpf);
  const cpfError =
    cpfDigits.length === 11
      ? isValidCpf(cpfDigits)
        ? null
        : 'Esse CPF não existe. Confira os números.'
      : cpfDigits.length === 14
        ? isValidCnpj(cpfDigits)
          ? null
          : 'Esse CNPJ não existe. Confira os números.'
        : cpfDigits.length > 0
          ? 'Faltam números'
          : null;
  const typedOk = !!(addr.street.trim() && addr.number.trim() && addr.district.trim());
  const needsPin = !!menu.store.deliveryZones && !pinned;

  function go(to: StepId, mark?: StepId) {
    const next = STEPS.findIndex((s) => s.id === to);
    setDir(next >= idx ? 1 : -1);
    if (mark) setDone((d) => new Set(d).add(mark));
    setError(null);
    setStep(to);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function save<T>(fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      const err = e as ApiError;
      setError(err.status === 0 ? 'Sem conexão. Tente de novo.' : err.message);
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  const patch = (json: Record<string, unknown>) =>
    save(() => api<AccountState>('/store/account', { method: 'PATCH', json }));

  async function saveYou(e: FormEvent) {
    e.preventDefault();
    if (!you.name.trim() || bday.error) return;
    const acc = await patch({
      name: you.name.trim(),
      email: you.email.trim() || null,
      birthday: bday.value,
      marketingOptIn: you.optIn,
    });
    if (!acc) return;
    setAccount(acc);
    go('cpf', 'voce');
  }

  async function saveCpf(e: FormEvent) {
    e.preventDefault();
    if (!cpfDigits) return go('casa');
    if (cpfError) return;
    const acc = await patch({ cpf: cpfDigits });
    if (!acc) return;
    setAccount(acc);
    go('casa', 'cpf');
  }

  async function saveHome(e: FormEvent) {
    e.preventDefault();
    if (home) return go('pronto', 'casa');
    if (!typedOk) return go('pronto');
    if (needsPin) {
      setError('Confirme o local no mapa para a gente achar você.');
      return;
    }
    const p = addressPayload(addr);
    const ok = await save(() =>
      api('/store/account/addresses', {
        method: 'POST',
        json: {
          ...p,
          label: label || null,
          complement: p.complement ?? null,
          reference: p.reference ?? null,
          cep: p.cep ?? null,
          city: p.city ?? null,
          state: p.state ?? null,
          ...(pinned ? { lat: pinned.lat, lng: pinned.lng } : {}),
        },
      }),
    );
    if (ok === undefined) return;
    const acc = await save(() => api<AccountState>('/store/account'));
    if (acc) setAccount(acc);
    toast('Endereço salvo', 'success');
    go('pronto', 'casa');
  }

  function finish() {
    if (back === 'checkout')
      navigate('/pedir/sacola', { replace: true, state: { checkout: true } });
    else if (back === 'reserve') navigate('/pedir/reservar', { replace: true });
    else navigate(table ? '/pedir/cardapio' : '/pedir', { replace: true });
  }

  const first = (account.customer?.name ?? me.name).split(' ')[0];
  const savedHome = account.addresses.find((a) => a.isDefault) ?? account.addresses[0] ?? null;
  const skip = (to: StepId) => (
    <button type="button" className="su-skip" disabled={busy} onClick={() => go(to)}>
      Agora não
    </button>
  );
  const err = error && (
    <p className="form-error" role="alert">
      {error}
    </p>
  );

  return (
    <div className="sf-wrap sf-page su" style={{ '--su-i': idx } as CSSProperties}>
      <header className="su-head">
        {idx > 0 && step !== 'pronto' ? (
          <button
            type="button"
            className="iconbtn"
            aria-label="Voltar"
            onClick={() => go(STEPS[idx - 1].id)}
          >
            <ChevronLeft size={20} />
          </button>
        ) : (
          <span />
        )}
        <strong>Complete seu cadastro</strong>
        {step !== 'pronto' ? (
          <button type="button" className="su-later" onClick={finish}>
            Depois
          </button>
        ) : (
          <span />
        )}
      </header>

      <nav className="su-tabs" aria-label="Etapas do cadastro">
        <span className="su-tabs__bar" aria-hidden>
          <i style={{ '--p': idx / (STEPS.length - 1) } as CSSProperties} />
        </span>
        {STEPS.map((s, i) => {
          const isDone = done.has(s.id);
          return (
            <button
              key={s.id}
              type="button"
              className="su-tab"
              data-on={s.id === step || undefined}
              data-done={isDone || undefined}
              aria-current={s.id === step ? 'step' : undefined}
              // Volta para uma aba já vista; as da frente abrem pelo Continuar.
              disabled={i > idx || step === 'pronto'}
              onClick={() => go(s.id)}
            >
              <span className="su-tab__dot" aria-hidden>
                {isDone && s.id !== step ? <Check size={16} strokeWidth={3} /> : s.icon}
              </span>
              <span className="su-tab__label">{s.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="su-stage" key={step} data-dir={dir}>
        {step === 'voce' && (
          <form className="su-card" onSubmit={saveYou}>
            <div className="su-intro">
              <span className="su-photo">
                <ProfilePhoto me={account.customer ?? me} size={72} />
              </span>
              <h1>Oi, {first}! Vamos nos conhecer?</h1>
              <p>Leva menos de um minuto.</p>
            </div>
            <label className="su-field" style={{ '--i': 0 } as CSSProperties}>
              <span className="su-field__icon" data-c="orange" aria-hidden>
                <UserRound size={18} />
              </span>
              <span className="su-field__body">
                <span className="su-field__label">Nome completo</span>
                <input
                  required
                  maxLength={80}
                  autoComplete="name"
                  value={you.name}
                  onChange={(e) => setYou({ ...you, name: e.target.value })}
                />
              </span>
            </label>
            <label className="su-field" style={{ '--i': 1 } as CSSProperties}>
              <span className="su-field__icon" data-c="blue" aria-hidden>
                <Mail size={18} />
              </span>
              <span className="su-field__body">
                <span className="su-field__label">E-mail (opcional)</span>
                <input
                  type="email"
                  maxLength={254}
                  autoComplete="email"
                  placeholder="voce@email.com"
                  value={you.email}
                  onChange={(e) => setYou({ ...you, email: e.target.value })}
                />
              </span>
            </label>
            <fieldset className="su-field su-bday" style={{ '--i': 2 } as CSSProperties}>
              <span className="su-field__icon" data-c="pink" aria-hidden>
                <Cake size={18} />
              </span>
              <span className="su-field__body">
                <legend className="su-field__label">Aniversário (ganhe um mimo)</legend>
                <span className="su-bday__row">
                  <input
                    inputMode="numeric"
                    maxLength={2}
                    placeholder="Dia"
                    aria-label="Dia"
                    autoComplete="bday-day"
                    value={you.birthday.day}
                    onChange={(e) =>
                      setYou({
                        ...you,
                        birthday: { ...you.birthday, day: e.target.value.replace(/\D/g, '') },
                      })
                    }
                  />
                  <select
                    aria-label="Mês"
                    autoComplete="bday-month"
                    value={you.birthday.month}
                    onChange={(e) =>
                      setYou({ ...you, birthday: { ...you.birthday, month: e.target.value } })
                    }
                  >
                    <option value="">Mês</option>
                    {BIRTHDAY_MONTHS.map((m, i) => (
                      <option key={m} value={i + 1}>
                        {m}
                      </option>
                    ))}
                  </select>
                </span>
              </span>
            </fieldset>
            {bday.error && <small className="form-error">{bday.error}</small>}
            <label className="su-field su-field--switch" style={{ '--i': 3 } as CSSProperties}>
              <span className="su-field__icon" data-c="amber" aria-hidden>
                <Megaphone size={18} />
              </span>
              <span className="su-field__label">Quero receber promoções</span>
              <Switch
                label="Receber promoções"
                checked={you.optIn}
                onChange={(v) => setYou({ ...you, optIn: v })}
              />
            </label>
            {err}
            <button className="cta su-go" disabled={busy || !you.name.trim() || !!bday.error}>
              {busy ? 'Salvando…' : 'Continuar'}
            </button>
          </form>
        )}

        {step === 'cpf' && (
          <form className="su-card" onSubmit={saveCpf}>
            <div className="su-intro">
              <span className="su-badge" data-c="green" aria-hidden>
                <ReceiptText size={30} />
              </span>
              <h1>CPF na nota</h1>
              <p>Vai na nota de todos os pedidos, sem precisar digitar de novo.</p>
            </div>
            <label className="su-big" data-bad={(cpfError && cpfDigits.length >= 11) || undefined}>
              <span className="cm-sr-only">CPF</span>
              <input
                inputMode="numeric"
                autoComplete="off"
                placeholder="000.000.000-00"
                maxLength={18}
                autoFocus
                value={cpf}
                onChange={(e) => setCpf(maskDocument(e.target.value))}
              />
              {cpfDigits.length >= 11 && !cpfError && (
                <span className="su-big__ok" aria-label="CPF válido">
                  <Check size={18} strokeWidth={3} />
                </span>
              )}
            </label>
            {cpfError && cpfDigits.length >= 11 && <small className="form-error">{cpfError}</small>}
            <p className="su-note">
              <IdCard size={15} aria-hidden /> Fica só na sua conta. A loja usa apenas na nota.
            </p>
            {err}
            <button className="cta su-go" disabled={busy || (!!cpfDigits && !!cpfError)}>
              {busy ? 'Salvando…' : cpfDigits ? 'Continuar' : 'Pular'}
            </button>
            {!!cpfDigits && skip('casa')}
          </form>
        )}

        {step === 'casa' && (
          <form className="su-card" onSubmit={saveHome}>
            <div className="su-intro">
              <span className="su-badge" data-c="blue" aria-hidden>
                <MapPin size={30} />
              </span>
              <h1>Onde você mora?</h1>
              <p>Para o pedido chegar sem erro. Dá para salvar outros depois.</p>
            </div>
            {home ? (
              <div className="su-home">
                <MapPin size={18} aria-hidden />
                <span>
                  <strong>{home.label || 'Endereço'}</strong>
                  {addressLine(home)}
                </span>
                <Check size={18} strokeWidth={3} className="su-home__ok" aria-hidden />
              </div>
            ) : (
              <>
                <div className="label-chips" role="radiogroup" aria-label="Tipo">
                  {['Casa', 'Trabalho', 'Outro'].map((l) => (
                    <button
                      key={l}
                      type="button"
                      role="radio"
                      aria-checked={label === l}
                      className="pill"
                      onClick={() => setLabel(l)}
                    >
                      {l}
                    </button>
                  ))}
                </div>
                <AddressFields
                  className="auth__form su-addr"
                  value={addr}
                  onChange={(p) => setAddr((a) => ({ ...a, ...p }))}
                  city={menu.restaurant.city}
                  state={menu.restaurant.state}
                />
                {typedOk && (
                  <Suspense fallback={<p className="form-hint">Carregando o mapa…</p>}>
                    <AddressPin
                      address={addr}
                      saved={null}
                      onChange={(v) => {
                        setPinned(v);
                        if (v) setError(null);
                      }}
                    />
                  </Suspense>
                )}
              </>
            )}
            {err}
            <button className="cta su-go" disabled={busy}>
              {busy
                ? 'Salvando…'
                : home || typedOk
                  ? home
                    ? 'Continuar'
                    : 'Salvar endereço'
                  : 'Pular'}
            </button>
            {!home && typedOk && skip('pronto')}
          </form>
        )}

        {step === 'pronto' && (
          <div className="su-card su-done">
            <div className="su-intro">
              <span className="su-confetti" aria-hidden>
                {Array.from({ length: 12 }, (_, i) => (
                  <i key={i} style={{ '--k': i } as CSSProperties} />
                ))}
              </span>
              <span className="su-badge su-badge--done" data-c="orange" aria-hidden>
                <PartyPopper size={34} />
              </span>
              <h1>Tudo pronto, {first}!</h1>
              <p>
                {account.customer?.cpf && savedHome
                  ? 'Sua conta está completa. Agora é só escolher.'
                  : 'Conta criada! O que faltou dá para completar quando quiser.'}
              </p>
            </div>
            <ul className="su-summary">
              <SummaryRow
                i={0}
                icon={<UserRound size={17} />}
                ok
                label={account.customer?.name ?? me.name}
              />
              <SummaryRow
                i={1}
                icon={<IdCard size={17} />}
                ok={!!account.customer?.cpf}
                label={account.customer?.cpf ? maskDocument(account.customer.cpf) : 'Sem CPF'}
                onFix={() => go('cpf')}
              />
              <SummaryRow
                i={2}
                icon={<MapPin size={17} />}
                ok={!!savedHome}
                label={savedHome ? addressLine(savedHome) : 'Sem endereço'}
                onFix={() => go('casa')}
              />
            </ul>
            <button type="button" className="cta su-go" onClick={finish}>
              {back === 'checkout'
                ? 'Continuar o pedido'
                : back === 'reserve'
                  ? 'Reservar a mesa'
                  : 'Começar a pedir'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function SummaryRow({
  i,
  icon,
  ok,
  label,
  onFix,
}: {
  i: number;
  icon: ReactNode;
  ok: boolean;
  label: string;
  onFix?(): void;
}) {
  return (
    <li className="su-sum" data-ok={ok || undefined} style={{ '--i': i } as CSSProperties}>
      <span className="su-sum__icon" aria-hidden>
        {icon}
      </span>
      <span className="su-sum__text">{label}</span>
      {ok ? (
        <Check size={17} strokeWidth={3} className="su-sum__ok" aria-label="Feito" />
      ) : (
        onFix && (
          <button type="button" className="su-sum__fix" onClick={onFix}>
            Adicionar
          </button>
        )
      )}
    </li>
  );
}
