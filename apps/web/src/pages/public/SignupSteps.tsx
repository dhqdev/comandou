import {
  Cake,
  Check,
  ChevronLeft,
  Gift,
  Mail,
  MapPin,
  Megaphone,
  PartyPopper,
  Smartphone,
  UserRound,
} from 'lucide-react';
import { CSSProperties, FormEvent, lazy, ReactNode, Suspense, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { useToast } from '../../design-system';
import { api, ApiError } from '../../lib/api';
import { birthdayForm, readBirthday } from '../../lib/birthday';
import { haptic } from '../../lib/haptics';
import { AddressDraft, AddressFields, addressPayload } from './AddressFields';
import { BirthdayPicker, birthdayLabel } from './BirthdayPicker';
import { backToCart, cartAfterLogin, type LoginBack } from './checkout-steps';
import { useStore } from './context';
import { nextGoal, useLoyalty } from './LoyaltyScreens';
import { ProfilePhoto } from './ProfilePhoto';
import { signupSteps, SignupProgress, SignupStepId } from './SignupProgress';
import {
  AccountState,
  addressLine,
  CustomerAccount,
  fmtPhone,
  LoyaltyOn,
  loyaltyRule,
  loyaltyUnit,
  PinnedQuote,
} from './store';
import { Switch } from './ui';

const AddressPin = lazy(() => import('./AddressPin'));

/**
 * Cadastro em etapas do cliente (0.313, refeito na 0.353 a pedido do David: "etapas curtas e
 * claras, barra de progresso, pular o que é opcional, boas-vindas com o nome e os pontos, e no fim
 * levar de volta para onde ele estava").
 *
 * A conta nasce no login com o celular (código do WhatsApp ou senha) e o nome; esta tela segue o
 * mesmo caminho com E-mail (opcional, mas incentivado: entra com ele e recupera a senha),
 * Aniversário e Endereço (só no cardápio com entrega), cada uma com "Pular". Cada etapa salva ao
 * avançar. No fim, volta para a sacola, a reserva, a mesa ou a tela de antes do login.
 *
 * Nada entra crescendo (pedido do David): só a etapa desliza de lado, sem opacidade.
 */
type Step = Exclude<SignupStepId, 'celular'> | 'pronto';

type Back = { back?: LoginBack } | null;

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

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function SignupStepsScreen() {
  const { account } = useStore();
  const me = account?.customer;
  if (!account) return null;
  // Sem conta (saiu, sessão vencida): volta para entrar.
  if (!me) return <Navigate to="/pedir/conta" replace />;
  return <SignupSteps me={me} account={account} />;
}

/** Primeira etapa que falta (quem volta pelo "Complete seu cadastro" do perfil cai nela). */
function firstMissing(me: CustomerAccount, account: AccountState, delivery: boolean): Step {
  if (!me.email) return 'email';
  if (!me.birthDay) return 'aniver';
  if (delivery && !account.addresses.length) return 'casa';
  return 'pronto';
}

function SignupSteps({ me, account }: { me: CustomerAccount; account: AccountState }) {
  const { menu, setAccount, table, rules } = useStore();
  const navigate = useNavigate();
  const back = (useLocation().state as Back)?.back;
  const toast = useToast();
  const loyalty = useLoyalty();
  const delivery = rules.delivery && !table;
  const steps = signupSteps(delivery);
  const [step, setStep] = useState<Step>(() => firstMissing(me, account, delivery));
  // Para onde a etapa anda (a próxima entra pela direita, a anterior pela esquerda).
  const [dir, setDir] = useState<1 | -1>(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState(me.name);
  const [email, setEmail] = useState(me.email ?? '');
  const [birthday, setBirthday] = useState(birthdayForm(me));
  const [optIn, setOptIn] = useState(me.marketingOptIn);
  const home = account.addresses.find((a) => a.isDefault) ?? account.addresses[0] ?? null;
  const [addr, setAddr] = useState<AddressDraft>(EMPTY);
  const [label, setLabel] = useState('Casa');
  const [pinned, setPinned] = useState<PinnedQuote | null>(null);

  const order: Step[] = [...(steps.slice(1) as Step[]), 'pronto'];
  const idx = order.indexOf(step);
  const bday = readBirthday(birthday);
  const emailBad = !!email.trim() && !EMAIL_RE.test(email.trim());
  const typedOk = !!(addr.street.trim() && addr.number.trim() && addr.district.trim());
  const needsPin = !!menu.store.deliveryZones && !pinned;
  const cur = account.customer ?? me;
  const first = cur.name.split(' ')[0];

  function go(to: Step) {
    setDir(order.indexOf(to) >= idx ? 1 : -1);
    setError(null);
    setStep(to);
    if (to === 'pronto') haptic('success');
    window.scrollTo({ top: 0 });
  }
  const next = () => go(order[Math.min(idx + 1, order.length - 1)]);

  async function save<T>(fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      const err = e as ApiError;
      setError(err.status === 0 ? 'Sem conexão. Tente de novo.' : err.message);
      haptic('error');
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  async function patch(json: Record<string, unknown>) {
    const acc = await save(() => api<AccountState>('/store/account', { method: 'PATCH', json }));
    if (acc) setAccount(acc);
    return acc;
  }

  async function saveName(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    if (name.trim() !== cur.name && !(await patch({ name: name.trim() }))) return;
    next();
  }

  async function saveEmail(e: FormEvent) {
    e.preventDefault();
    const v = email.trim();
    if (!v) return next();
    if (emailBad) return;
    if (v !== (cur.email ?? '') && !(await patch({ email: v }))) return;
    next();
  }

  async function saveBirthday(e: FormEvent) {
    e.preventDefault();
    if (bday.error) return;
    if (!bday.value && optIn === cur.marketingOptIn) return next();
    if (!(await patch({ birthday: bday.value, marketingOptIn: optIn }))) return;
    next();
  }

  async function saveHome(e: FormEvent) {
    e.preventDefault();
    if (home || !typedOk) return next();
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
    next();
  }

  /** Volta para onde a pessoa estava antes de entrar: sacola, reserva, mesa ou a tela anterior. */
  function finish() {
    if (backToCart(back))
      return navigate('/pedir/sacola', { replace: true, state: cartAfterLogin(back) });
    if (back === 'reserve') return navigate('/pedir/reservar', { replace: true });
    // O login foi trocado por esta tela (replace): um passo atrás é a tela de antes dele.
    if ((window.history.state?.idx ?? 0) > 0) return navigate(-1);
    navigate(table ? '/pedir/cardapio' : '/pedir', { replace: true });
  }
  const finishLabel = backToCart(back)
    ? 'Voltar para a sacola'
    : back === 'reserve'
      ? 'Reservar a mesa'
      : table
        ? `Voltar para a Mesa ${table.label}`
        : 'Começar a pedir';

  const skip = (
    <button type="button" className="su-skip" disabled={busy} onClick={next}>
      Pular
    </button>
  );
  const err = error && (
    <p className="form-error" role="alert">
      {error}
    </p>
  );
  const busyText = busy ? 'Salvando…' : null;

  return (
    <div className="sf-wrap sf-page su">
      <header className="su-head">
        {step !== 'pronto' && idx > 0 ? (
          <button
            type="button"
            className="iconbtn"
            aria-label="Voltar"
            onClick={() => go(order[idx - 1])}
          >
            <ChevronLeft size={20} />
          </button>
        ) : (
          <span />
        )}
        <strong>{step === 'pronto' ? 'Bem-vindo!' : 'Seu cadastro'}</strong>
        {step !== 'pronto' ? (
          <button type="button" className="su-later" onClick={finish}>
            Depois
          </button>
        ) : (
          <span />
        )}
      </header>

      <SignupProgress steps={steps} current={step === 'pronto' ? null : step} />

      <div className="su-stage" key={step} data-dir={dir}>
        {step === 'nome' && (
          <form className="su-card" onSubmit={saveName}>
            <Intro
              art={
                <span className="su-photo">
                  <ProfilePhoto me={cur} size={64} />
                </span>
              }
              title="Como podemos te chamar?"
              text="É o nome que aparece nos seus pedidos."
            />
            <label className="su-field">
              <span className="su-field__icon" data-c="orange" aria-hidden>
                <UserRound size={18} />
              </span>
              <span className="su-field__body">
                <span className="su-field__label">Nome</span>
                <input
                  required
                  maxLength={80}
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </span>
            </label>
            {err}
            <button className="cta su-go" disabled={busy || !name.trim()}>
              {busyText ?? 'Continuar'}
            </button>
          </form>
        )}

        {step === 'email' && (
          <form className="su-card" onSubmit={saveEmail} noValidate>
            <Intro
              art={
                <span className="su-photo">
                  <ProfilePhoto me={cur} size={64} />
                </span>
              }
              title={`Bem-vindo, ${first}!`}
              text={
                <>
                  Sua conta em <strong>{menu.restaurant.name}</strong> está criada.
                </>
              }
            />
            {loyalty && <WelcomePoints l={loyalty} />}
            <p className="su-why">
              <Mail size={16} aria-hidden />
              <span>
                <strong>Coloque o seu e-mail.</strong> Com ele você também entra na conta e recupera
                a senha se trocar de celular.
              </span>
            </p>
            <label className="su-field" data-bad={emailBad || undefined}>
              <span className="su-field__icon" data-c="blue" aria-hidden>
                <Mail size={18} />
              </span>
              <span className="su-field__body">
                <span className="su-field__label">E-mail (opcional)</span>
                <input
                  type="email"
                  inputMode="email"
                  maxLength={254}
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="voce@email.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </span>
            </label>
            {emailBad && (
              <small className="form-error">Confira o e-mail (falta o @ ou o final).</small>
            )}
            {err}
            <button className="cta su-go" disabled={busy || emailBad}>
              {busyText ?? (email.trim() ? 'Salvar e continuar' : 'Continuar sem e-mail')}
            </button>
            {!!email.trim() && skip}
          </form>
        )}

        {step === 'aniver' && (
          <form className="su-card" onSubmit={saveBirthday}>
            <Intro
              art={
                <span className="su-badge" data-c="pink" aria-hidden>
                  <Cake size={28} />
                </span>
              }
              title="Quando é o seu aniversário?"
              text="A loja lembra do seu dia e pode mandar um mimo. O ano não precisa."
            />
            <fieldset className="su-field su-bday">
              <span className="su-field__icon" data-c="pink" aria-hidden>
                <Cake size={18} />
              </span>
              <span className="su-field__body">
                <legend className="su-field__label">Aniversário (opcional)</legend>
                <BirthdayPicker
                  className="su-bday__pick"
                  withYear={false}
                  value={birthday}
                  onChange={setBirthday}
                />
              </span>
            </fieldset>
            {bday.error && <small className="form-error">{bday.error}</small>}
            <label className="su-field su-field--switch">
              <span className="su-field__icon" data-c="amber" aria-hidden>
                <Megaphone size={18} />
              </span>
              <span className="su-field__label">Quero receber promoções</span>
              <Switch label="Receber promoções" checked={optIn} onChange={setOptIn} />
            </label>
            {err}
            <button className="cta su-go" disabled={busy || !!bday.error}>
              {busyText ?? (bday.value ? 'Salvar e continuar' : 'Continuar')}
            </button>
            {!!bday.value && skip}
          </form>
        )}

        {step === 'casa' && (
          <form className="su-card" onSubmit={saveHome}>
            <Intro
              art={
                <span className="su-badge" data-c="blue" aria-hidden>
                  <MapPin size={28} />
                </span>
              }
              title="Onde entregamos?"
              text="Salve o endereço e o pedido já sai com ele. Dá para pôr outros depois."
            />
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
              {busyText ??
                (home ? 'Continuar' : typedOk ? 'Salvar endereço' : 'Continuar sem endereço')}
            </button>
            {!home && typedOk && skip}
          </form>
        )}

        {step === 'pronto' && (
          <div className="su-card su-done">
            <span className="su-confetti" aria-hidden>
              {Array.from({ length: 12 }, (_, i) => (
                <i key={i} style={{ '--k': i } as CSSProperties} />
              ))}
            </span>
            <Intro
              art={
                <span className="su-badge su-badge--done" data-c="orange" aria-hidden>
                  <PartyPopper size={32} />
                </span>
              }
              title={`Tudo pronto, ${first}!`}
              text={
                <>
                  Sua conta em <strong>{menu.restaurant.name}</strong> está pronta. O que faltou dá
                  para pôr quando quiser.
                </>
              }
            />
            {loyalty && <WelcomePoints l={loyalty} />}
            <ul className="su-summary">
              <SummaryRow icon={<Smartphone size={17} />} ok label={fmtPhone(cur.phone)} />
              <SummaryRow
                icon={<UserRound size={17} />}
                ok
                label={cur.name}
                onFix={() => go('nome')}
              />
              <SummaryRow
                icon={<Mail size={17} />}
                ok={!!cur.email}
                label={cur.email ?? 'Sem e-mail'}
                onFix={() => go('email')}
              />
              <SummaryRow
                icon={<Cake size={17} />}
                ok={!!cur.birthDay}
                label={
                  cur.birthDay
                    ? birthdayLabel(
                        birthdayForm({ birthDay: cur.birthDay, birthMonth: cur.birthMonth }),
                      )
                    : 'Sem aniversário'
                }
                onFix={() => go('aniver')}
              />
              {delivery && (
                <SummaryRow
                  icon={<MapPin size={17} />}
                  ok={!!account.addresses.length}
                  label={account.addresses[0] ? addressLine(account.addresses[0]) : 'Sem endereço'}
                  onFix={() => go('casa')}
                />
              )}
            </ul>
            <button type="button" className="cta su-go" onClick={finish}>
              {finishLabel}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function Intro({ art, title, text }: { art: ReactNode; title: string; text: ReactNode }) {
  return (
    <div className="su-intro">
      {art}
      <h1>{title}</h1>
      <p>{text}</p>
    </div>
  );
}

/**
 * Boas-vindas do programa de fidelidade: o saldo (o amigo que veio por convite já começa com
 * pontos), a regra e a próxima recompensa com a barra até ela.
 */
function WelcomePoints({ l }: { l: LoyaltyOn }) {
  const balance = l.account?.balance ?? 0;
  const goal = nextGoal(l, balance);
  const unit = (n: number) => loyaltyUnit(l, n);
  const pct = goal ? Math.min(100, Math.round((balance / goal.cost) * 100)) : 100;
  return (
    <section className="su-loy" aria-label="Programa de fidelidade">
      <span className="su-loy__icon" aria-hidden>
        <Gift size={20} />
      </span>
      <div className="su-loy__text">
        <strong>
          {balance > 0
            ? `Você já tem ${balance.toLocaleString('pt-BR')} ${unit(balance)}`
            : `Você já junta ${unit(2)} aqui`}
        </strong>
        <small>{loyaltyRule(l)}</small>
        {goal ? (
          <>
            <span className="su-loy__bar" aria-hidden>
              <i style={{ '--p': pct / 100 } as CSSProperties} />
            </span>
            <small>
              Com {goal.cost.toLocaleString('pt-BR')} {unit(goal.cost)}:{' '}
              <strong>{goal.name}</strong>
            </small>
          </>
        ) : (
          l.rewards.length > 0 && (
            <small>
              <strong>Você já pode trocar por uma recompensa.</strong>
            </small>
          )
        )}
      </div>
    </section>
  );
}

function SummaryRow({
  icon,
  ok,
  label,
  onFix,
}: {
  icon: ReactNode;
  ok: boolean;
  label: string;
  onFix?(): void;
}) {
  return (
    <li className="su-sum" data-ok={ok || undefined}>
      <span className="su-sum__icon" aria-hidden>
        {icon}
      </span>
      <span className="su-sum__text">{label}</span>
      {ok ? (
        onFix ? (
          <button type="button" className="su-sum__fix su-sum__fix--edit" onClick={onFix}>
            Alterar
          </button>
        ) : (
          <Check size={17} strokeWidth={3} className="su-sum__ok" aria-label="Feito" />
        )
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
