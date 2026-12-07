import {
  ChefHat,
  ClipboardList,
  Download,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Search,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react';
import { InputHTMLAttributes, KeyboardEvent, ReactNode, useEffect, useState } from 'react';
import { BRAND_CACHED_EVENT, cachedBranding, Logo, TextField } from '../../design-system';
import { canPromptInstall, isStandalone, promptInstall } from '../../platform/pwa';
import { LoginBackdrop } from './LoginBackdrop';
import './login.css';

/** Frase do painel ao lado do login (computador). */
export interface LoginPitch {
  title: string;
  text: string;
}

const DEFAULT_PITCH: LoginPitch = {
  title: 'Seu restaurante num lugar só',
  text: 'Pedidos, salão, cozinha, caixa e entregas ao vivo, no computador, no tablet e no celular.',
};

/**
 * Moldura de todas as telas de entrada (restaurante, garçom, cozinha, entregas e Super Admin).
 * 0.347 (pedido do David, com o print de outro sistema só como ideia de layout): no computador a
 * tela divide em duas. À esquerda, a logo e o nome do restaurante, o título e os campos em linha
 * com ícone; à direita, um painel na cor da loja com os pontinhos claros (LoginBackdrop) e um
 * cartão com a frase da área, o botão de instalar o app (quando o navegador deixa) e o celular
 * desenhado com a logo e o nome da loja. No tablet e no celular fica só a coluna dos campos.
 */
export function AuthShell(props: {
  /** Marca no topo; sem ela, o logo do Comandou. */
  brand?: ReactNode;
  /** Título da tela (aparece em cima dos campos). */
  title: string;
  /** Linha pequena abaixo da marca (ex.: "Salão"). */
  sub?: ReactNode;
  /** Formulário. */
  children: ReactNode;
  /** Link pequeno abaixo do formulário (entrar com PIN etc.). */
  help?: ReactNode;
  /** Frase do painel ao lado (computador). */
  pitch?: LoginPitch;
  /** Nome e logo que aparecem no celular desenhado do painel. */
  mock?: ReactNode;
}) {
  const sub = props.sub && props.sub !== props.title ? props.sub : null;
  return (
    <div className="login">
      <section className="login__main">
        <main className="login__body">
          <div className="login__brand">{props.brand ?? <Logo size={44} />}</div>
          {sub && <p className="login__sub">{sub}</p>}
          <h1 className="login__title">{props.title}</h1>
          {props.children}
          {props.help && <p className="login__help">{props.help}</p>}
        </main>
        <span className="login__version">v{__APP_VERSION__}</span>
      </section>
      <LoginAside pitch={props.pitch ?? DEFAULT_PITCH} mock={props.mock ?? props.brand} />
    </div>
  );
}

/** Painel do lado (só no computador): cor da loja, pontinhos e o cartão com o celular. */
function LoginAside({ pitch, mock }: { pitch: LoginPitch; mock?: ReactNode }) {
  const [install, setInstall] = useState(() => canPromptInstall() && !isStandalone());
  useEffect(() => {
    // O aviso de "pode instalar" do navegador pode chegar depois da primeira tela.
    const t = window.setInterval(() => setInstall(canPromptInstall() && !isStandalone()), 1500);
    return () => window.clearInterval(t);
  }, []);
  return (
    <aside className="login__aside">
      <LoginBackdrop tone="panel" />
      <div className="login-card">
        <h2 className="login-card__title">{pitch.title}</h2>
        <p className="login-card__text">{pitch.text}</p>
        {install && (
          <button
            type="button"
            className="login-card__install"
            onClick={() => void promptInstall().then((ok) => ok && setInstall(false))}
          >
            <Download size={18} aria-hidden />
            Instalar o app
          </button>
        )}
        <div className="login-phone" aria-hidden>
          <div className="login-phone__screen">
            <div className="login-phone__top">{mock ?? <Logo size={22} />}</div>
            <div className="login-phone__search">
              <Search size={14} />
              Pesquisar
            </div>
            <div className="login-phone__card">
              <span className="login-phone__label">Vendas de hoje</span>
              <span className="login-phone__bone login-phone__bone--big" />
              <span className="login-phone__bars">
                {[38, 62, 48, 80, 56, 92, 70].map((h, i) => (
                  <i key={i} style={{ height: `${h}%` }} />
                ))}
              </span>
            </div>
            <div className="login-phone__grid">
              {(
                [
                  [ClipboardList, 'Pedidos'],
                  [UtensilsCrossed, 'Mesas'],
                  [ChefHat, 'Cozinha'],
                  [Wallet, 'Caixa'],
                ] as const
              ).map(([Icon, label]) => (
                <div key={label} className="login-phone__tile">
                  <Icon size={18} />
                  <span>{label}</span>
                  <span className="login-phone__bone" />
                </div>
              ))}
            </div>
            <div className="login-phone__card login-phone__list">
              <span className="login-phone__label">Pedidos agora</span>
              {[0, 1, 2].map((i) => (
                <span key={i} className="login-phone__row">
                  <i data-tone={i} />
                  <span className="login-phone__bone" />
                  <span className="login-phone__bone login-phone__bone--end" />
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}

/** Campo em linha com o ícone na frente (e-mail, senha, código), no estilo do login. */
export function LineField({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="login-line">
      <span className="login-line__icon" aria-hidden>
        {icon}
      </span>
      {children}
    </div>
  );
}

/** E-mail do login, em linha com o envelope. */
export function EmailLine(props: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <LineField icon={<Mail size={20} />}>
      <TextField
        label="E-mail"
        type="email"
        inputMode="email"
        autoComplete="username"
        autoCapitalize="none"
        placeholder="E-mail"
        {...props}
      />
    </LineField>
  );
}

/** Senha do login, em linha com o cadeado. */
export function PasswordLine(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  return (
    <LineField icon={<Lock size={20} />}>
      <PasswordField placeholder="Senha" {...props} />
    </LineField>
  );
}

/**
 * Logo e nome do restaurante no login. A logo vem da identidade guardada neste navegador (e
 * atualiza quando a loja responde); sem logo, a inicial do nome num quadrado da cor da marca.
 */
export function StoreLoginBrand({ name }: { name: string | null }) {
  const [logo, setLogo] = useState(() => cachedBranding()?.logoUrl ?? null);
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    const sync = () => {
      setLogo(cachedBranding()?.logoUrl ?? null);
      setBroken(false);
    };
    window.addEventListener(BRAND_CACHED_EVENT, sync);
    return () => window.removeEventListener(BRAND_CACHED_EVENT, sync);
  }, []);
  // Nome ainda carregando e sem logo guardada: espaço reservado, sem piscar o panda.
  const initial = (name?.trim()[0] ?? '').toUpperCase();
  return (
    <span className="login__store">
      {logo && !broken ? (
        <img
          className="login__store-logo"
          src={logo}
          alt=""
          width={72}
          height={72}
          decoding="async"
          onError={() => setBroken(true)}
        />
      ) : (
        <span className="login__store-logo login__store-logo--initial" aria-hidden>
          {initial}
        </span>
      )}
      <span className="login__store-name">{name ?? '\u00a0'}</span>
    </span>
  );
}

/** Foco automático só com mouse: no celular ele abria o teclado e empurrava a tela para cima. */
export const deskFocus = () =>
  typeof window !== 'undefined' && !window.matchMedia?.('(pointer: coarse)').matches;

/** Senha com o olho de mostrar/esconder e o aviso de Caps Lock. */
export function PasswordField(
  props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label?: string },
) {
  const { label = 'Senha', ...rest } = props;
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const onKey = (e: KeyboardEvent<HTMLInputElement>) =>
    setCaps(e.getModifierState?.('CapsLock') ?? false);
  return (
    <div className="login__password">
      <TextField
        {...rest}
        label={label}
        type={show ? 'text' : 'password'}
        onKeyUp={onKey}
        onKeyDown={onKey}
        hint={caps ? 'Caps Lock está ligado.' : undefined}
      />
      <button
        type="button"
        className="login__reveal"
        onClick={() => setShow((v) => !v)}
        aria-label={show ? 'Esconder senha' : 'Mostrar senha'}
        title={show ? 'Esconder senha' : 'Mostrar senha'}
      >
        {show ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </div>
  );
}
