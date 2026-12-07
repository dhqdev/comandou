import { FormEvent, useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { Alert, Button } from '../../design-system';
import { useAuth } from '../../app/auth';
import { loginAreaFor } from '../../app/role-home';
import { api, ApiError } from '../../lib/api';
import { AuthShell, deskFocus, EmailLine, PasswordLine, StoreLoginBrand } from './AuthShell';
import { PinPad } from './PinPad';
import { ForgotLink, ForgotPassword } from './ForgotPassword';
import { isStandalone } from '../../platform/pwa';

/** E-mail lembrado neste aparelho (a senha nunca é guardada). */
const REMEMBER_KEY = 'cm-login-email';
/** Quem já entrou com PIN neste aparelho (só o nome, para "Quem está entrando?"). */
const PEOPLE_KEY = 'cm-pin-people';
const PEOPLE_COLORS = ['#0f7b6c', '#6a4ce2', '#257de0', '#b45309', '#be185d', '#475569'];

function pinPeople(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(PEOPLE_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 6) : [];
  } catch {
    return [];
  }
}
function rememberPerson(name: string) {
  try {
    const list = [name, ...pinPeople().filter((n) => n !== name)].slice(0, 6);
    localStorage.setItem(PEOPLE_KEY, JSON.stringify(list));
  } catch {
    /* sem armazenamento: só não lembra quem entrou */
  }
}
const firstName = (n: string) => n.trim().split(/\s+/)[0] ?? n;
const initialsOf = (n: string) =>
  n
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

function rememberedEmail() {
  try {
    return localStorage.getItem(REMEMBER_KEY) ?? '';
  } catch {
    return '';
  }
}

const WHO = {
  waiter: {
    place: 'Salão',
    title: 'Acesso do garçom',
    cta: 'Entrar no salão',
    pin: 'waiter',
    pitch: {
      title: 'Mesas e pedidos na palma da mão',
      text: 'Lance pedidos, acompanhe a cozinha e feche a conta sem sair do salão.',
    },
  },
  kitchen: {
    place: 'Cozinha',
    title: 'Acesso da cozinha',
    cta: 'Entrar na cozinha',
    pin: 'kitchen',
    pitch: {
      title: 'Cada pedido na hora certa',
      text: 'A comanda aparece na tela assim que o pedido é lançado, com o tempo de cada um.',
    },
  },
  driver: {
    place: 'Entregas',
    title: 'Acesso do entregador',
    cta: 'Entrar nas entregas',
    pin: 'driver',
    pitch: {
      title: 'Suas entregas em ordem',
      text: 'Endereços, rotas e o que receber de cada pedido, direto no celular.',
    },
  },
  attendant: {
    place: 'Balcão',
    title: 'Acesso do PDV',
    cta: 'Entrar no PDV',
    pin: 'attendant',
    pitch: {
      title: 'Venda rápida no balcão',
      text: 'Balcão, mesas, retirada e entregas num quadro só, ao vivo.',
    },
  },
  cashier: {
    place: 'Caixa',
    title: 'Acesso do caixa',
    cta: 'Entrar no caixa',
    pin: 'cashier',
    pitch: {
      title: 'Caixa sempre conferido',
      text: 'Abra, receba, faça sangria e feche o caixa com o resumo pronto.',
    },
  },
  // Contador: e-mail e senha (sem PIN), cai direto no Fiscal.
  accountant: {
    place: 'Fiscal',
    title: 'Acesso do contador',
    cta: 'Entrar no fiscal',
    pin: null,
    pitch: {
      title: 'Notas fiscais em ordem',
      text: 'Notas emitidas e recebidas e os XMLs prontos para a contabilidade.',
    },
  },
} as const;

/**
 * Login do restaurante (painel, /garcom, /entregas, /cozinha, /pdv, /caixa e /fiscal). Quem entra fica conectado neste
 * aparelho: a sessão se renova a cada uso, então não precisa entrar de novo. Para trocar de pessoa,
 * use "Sair".
 */
export function LoginPage() {
  const { login, loginWithPin, refresh } = useAuth();
  const { pathname } = useLocation();
  // Cada área tem o seu link (Equipe, copiar o link da pessoa); também nas telas de dentro (/garcom/mesas),
  // a sessão que venceu ali volta para o login da mesma área.
  const area = loginAreaFor(pathname);
  const who = area ? WHO[area] : null;
  const [tenantName, setTenantName] = useState<string | null>(null);
  const [tenantMissing, setTenantMissing] = useState(false);
  const [email, setEmail] = useState(rememberedEmail);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [desk] = useState(deskFocus);
  /** Garçom, entregador, caixa, PDV e cozinha entram pelo PIN; o e-mail e senha fica como alternativa. */
  const [usePassword, setUsePassword] = useState(false);
  /** Redesenho de 30/11: quem já usou o aparelho aparece primeiro; tocar no nome pede o PIN. */
  const [people] = useState(pinPeople);
  const [who2, setWho2] = useState<string | null>(() => pinPeople()[0] ?? null);
  const [forgotPin, setForgotPin] = useState(false);
  /** Esqueci minha senha (código por e-mail). Também abre por /?nova-senha. */
  const [forgot, setForgot] = useState(
    () =>
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).has('nova-senha'),
  );
  const pinApp = who?.pin ?? null;
  /** App instalado que nunca entrou na equipe: quase sempre o cliente que instalou o cardápio. */
  const [customerApp] = useState(() => !who && isStandalone() && !rememberedEmail());

  useEffect(() => {
    api<{ name: string }>('/tenant')
      .then((t) => {
        setTenantName(t.name);
        document.title = t.name; // aba com o nome do restaurante, não "Comandou"
      })
      .catch(() => setTenantMissing(true));
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await login(email.trim(), password);
      try {
        localStorage.setItem(REMEMBER_KEY, email.trim());
      } catch {
        /* sem armazenamento: só não lembra o e-mail */
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 429)
        setError('Muitas tentativas. Aguarde um minuto e tente de novo.');
      else if (err instanceof ApiError && err.status === 401)
        setError('E-mail ou senha incorretos. Confira e tente de novo.');
      else setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function onPin(pin: string) {
    if (!pinApp) return false;
    setError(null);
    try {
      await loginWithPin(pin, pinApp);
      // Guarda o nome de quem entrou para a próxima vez (o PIN é que diz quem é).
      void api<{ user: { name: string } }>('/auth/me')
        .then((m) => m?.user?.name && rememberPerson(m.user.name))
        .catch(() => undefined);
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 429)
        setError(err.message || 'Muitas tentativas. Aguarde um minuto e tente de novo.');
      else if (err instanceof ApiError && err.status === 401)
        setError('PIN incorreto. Confira e tente de novo.');
      else setError((err as Error).message);
      return false;
    }
  }

  const brand = <StoreLoginBrand name={tenantName} />;

  if (forgot)
    return (
      <ForgotPassword
        base="/auth/password-reset"
        brand={brand}
        sub={who?.place}
        initialEmail={email}
        onBack={() => {
          setError(null);
          setForgot(false);
        }}
        onDone={async (em) => {
          try {
            localStorage.setItem(REMEMBER_KEY, em);
          } catch {
            /* sem armazenamento: só não lembra o e-mail */
          }
          // A senha nova já abriu a sessão: carrega quem entrou e segue para o sistema.
          await refresh();
        }}
      />
    );

  if (pinApp && !usePassword)
    return (
      <AuthShell
        brand={brand}
        title={who!.title}
        sub={who?.place}
        pitch={who?.pitch}
        help={
          <button
            type="button"
            className="login__link"
            onClick={() => {
              setError(null);
              setUsePassword(true);
            }}
          >
            Entrar com e-mail
          </button>
        }
      >
        {tenantMissing && (
          <Alert tone="warning">
            Restaurante não encontrado neste endereço. Confira o link enviado pelo administrador.
          </Alert>
        )}
        {people.length > 0 && (
          <div className="login-who">
            <h2 className="login-who__title">Quem está entrando?</h2>
            <div className="login-who__list" role="radiogroup" aria-label="Quem está entrando">
              {people.map((n, i) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={who2 === n}
                  className="login-who__p"
                  onClick={() => setWho2(n)}
                >
                  <span
                    className="login-who__av"
                    style={{ background: PEOPLE_COLORS[i % PEOPLE_COLORS.length] }}
                    aria-hidden
                  >
                    {initialsOf(n)}
                  </span>
                  {firstName(n)}
                </button>
              ))}
              <button
                type="button"
                role="radio"
                aria-checked={who2 === null}
                className="login-who__p"
                onClick={() => setWho2(null)}
              >
                <span className="login-who__av login-who__av--other" aria-hidden>
                  +
                </span>
                Outra
              </button>
            </div>
          </div>
        )}
        <PinPad
          onSubmit={onPin}
          error={forgotPin ? 'Peça um PIN novo ao gerente em Equipe.' : error}
          disabled={tenantMissing}
          label={who2 ? `PIN de ${firstName(who2)}` : undefined}
          onForgot={() => setForgotPin(true)}
        />
      </AuthShell>
    );

  return (
    <AuthShell
      brand={brand}
      title={who?.title ?? 'Entrar na sua conta'}
      sub={who?.place}
      pitch={who?.pitch}
      help={
        pinApp ? (
          <button
            type="button"
            className="login__link"
            onClick={() => {
              setError(null);
              setUsePassword(false);
            }}
          >
            Entrar com PIN
          </button>
        ) : customerApp ? (
          // App instalado antes, quando o cardápio ainda abria aqui: um toque volta para ele.
          <>
            Veio fazer um pedido?{' '}
            <a className="login__link" href="/pedir">
              Abrir o cardápio
            </a>
          </>
        ) : undefined
      }
    >
      {tenantMissing && (
        <Alert tone="warning">
          Restaurante não encontrado neste endereço. Confira o link enviado pelo administrador.
        </Alert>
      )}
      <form onSubmit={onSubmit} className="login__form" noValidate>
        <EmailLine
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoFocus={desk && !email}
          required
        />
        <PasswordLine
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoFocus={desk && !!email}
          required
        />
        <ForgotLink
          onClick={() => {
            setError(null);
            setForgot(true);
          }}
        />
        {error && <Alert tone="danger">{error}</Alert>}
        <Button
          type="submit"
          size="lg"
          block
          loading={busy}
          disabled={!email || !password || tenantMissing}
        >
          {who?.cta ?? 'Entrar'}
        </Button>
      </form>
    </AuthShell>
  );
}
