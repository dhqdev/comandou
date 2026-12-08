import { Download, Eye, EyeOff, Lock, Mail } from 'lucide-react';
import { InputHTMLAttributes, KeyboardEvent, ReactNode, useEffect, useRef, useState } from 'react';
import { BRAND_CACHED_EVENT, cachedBranding, Logo, TextField, useMedia } from '../../design-system';
import { SceneBackdrop, SceneStage, useLoginLook } from '../../features/login-scene/LoginScene';
import { splitPitch } from '../../features/login-scene/scene-motion';
import { canPromptInstall, isStandalone, promptInstall } from '../../platform/pwa';
import './login.css';

/** Frase da tela de entrada: a primeira parte em branco e o fim (`accent`) na cor da loja. */
export interface LoginPitch {
  title: string;
  accent?: string;
  text: string;
}

const DEFAULT_PITCH: LoginPitch = {
  title: 'Seu restaurante',
  accent: 'num lugar só',
  text: 'Pedidos, salão, cozinha, caixa e entregas ao vivo, no computador, no tablet e no celular.',
};

/** Computador (mouse e tela larga): cartão à esquerda e os personagens num balcão à direita. */
export const LOGIN_ASIDE_MQ = '(min-width: 1100px) and (min-height: 560px)';

/**
 * Moldura de todas as telas de entrada (restaurante, garçom, cozinha, entregas e Super Admin).
 * 0.372 (pedido do David, com as imagens de referência): cena de cinema. A foto do restaurante
 * (ou a padrão) ocupa a tela, o cartão de vidro escuro tem a marca, o título e os campos, e os
 * personagens 3D (`SceneStage`) olham o que se digita e tampam os olhos na senha. No computador o
 * cartão fica à esquerda, com a frase e o balcão dos personagens à direita; no tablet e no
 * celular a frase vai no alto e o Touco espia por cima do cartão, segurando a borda.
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
  /** Frase da tela (sem ela, a do restaurante ou a padrão). */
  pitch?: LoginPitch;
}) {
  const sub = props.sub && props.sub !== props.title ? props.sub : null;
  const root = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLElement>(null);
  const look = useLoginLook();
  const wide = useMedia(LOGIN_ASIDE_MQ);
  const pitch =
    props.pitch ?? (look.title ? { title: look.title, text: look.text ?? '' } : DEFAULT_PITCH);
  return (
    <div className="login lscene-dark" ref={root} data-side={wide || undefined}>
      <SceneBackdrop look={look} />
      <div className="login__frame">
        <LoginPitchBlock pitch={pitch} wide={wide} />
        <section className="login__card" ref={card}>
          <main className="login__body">
            <div className="login__brand">{props.brand ?? <Logo size={44} />}</div>
            {sub && <p className="login__sub">{sub}</p>}
            <h1 className="login__title">{props.title}</h1>
            {props.children}
            {props.help && <p className="login__help">{props.help}</p>}
          </main>
        </section>
      </div>
      <SceneStage
        root={root}
        card={card}
        mode={wide ? 'side' : 'stack'}
        ceiling={() => root.current?.querySelector('.login-pitch')}
        on={look.mascots}
      />
      <span className="login__version">v{__APP_VERSION__}</span>
    </div>
  );
}

/** A frase da tela, com o "Instalar o app" no computador quando o navegador deixa. */
function LoginPitchBlock({ pitch, wide }: { pitch: LoginPitch; wide: boolean }) {
  const [install, setInstall] = useState(() => canPromptInstall() && !isStandalone());
  useEffect(() => {
    if (!wide) return;
    // O aviso de "pode instalar" do navegador pode chegar depois da primeira tela.
    const t = window.setInterval(() => setInstall(canPromptInstall() && !isStandalone()), 1500);
    return () => window.clearInterval(t);
  }, [wide]);
  const [first, second] = pitch.accent ? [pitch.title, pitch.accent] : splitPitch(pitch.title);
  return (
    <header className="login-pitch">
      <h2 className="login-pitch__title">
        <span>{first}</span>
        {second && <span className="login-pitch__accent">{second}</span>}
      </h2>
      {pitch.text && <p className="login-pitch__text">{pitch.text}</p>}
      {wide && install && (
        <button
          type="button"
          className="login-pitch__install"
          onClick={() => void promptInstall().then((ok) => ok && setInstall(false))}
        >
          <Download size={18} aria-hidden />
          Instalar o app
        </button>
      )}
    </header>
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
      <StoreName name={name} />
    </span>
  );
}

/** Nome da loja em duas linhas, a segunda na cor da loja ("Fumaça / Burger"). */
function StoreName({ name }: { name: string | null }) {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return <span className="login__store-name">{name ?? '\u00a0'}</span>;
  const cut = Math.ceil(words.length / 2);
  return (
    <span className="login__store-name" data-two>
      <span>{words.slice(0, cut).join(' ')}</span>{' '}
      <span className="login__store-accent">{words.slice(cut).join(' ')}</span>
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
