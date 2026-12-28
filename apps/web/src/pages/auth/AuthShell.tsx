import { Eye, EyeOff, Lock, Mail } from 'lucide-react';
import {
  CSSProperties,
  InputHTMLAttributes,
  KeyboardEvent,
  ReactNode,
  RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';
import { BRAND_CACHED_EVENT, cachedBranding, Logo, TextField, useMedia } from '../../design-system';
import { APP_VERSION } from '../../lib/app-version';
import { LoginChefs } from './LoginChefs';
import './login.css';

/** Painel ao lado só no computador (mouse e tela larga): a mesma regra do login.css. */
export const LOGIN_ASIDE_MQ = '(min-width: 1100px) and (min-height: 560px) and (pointer: fine)';

/**
 * Moldura de todas as telas de entrada (restaurante, garçom, cozinha, entregas e Super Admin).
 * 0.347 (pedido do David): no computador a tela divide em duas. 0.355: os cozinheiros animados
 * (`LoginChefs`) no painel da direita. 0.374.1 (David): o painel leva a logo e o nome do
 * restaurante no alto, no lugar da frase, e a esquerda fica só com os campos (`fieldsOnly`). A
 * tela inteira cabe na janela do computador, sem rolar. No tablet e no celular fica só a coluna
 * dos campos, com a marca em cima.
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
  /** No computador, só os campos à esquerda: o título fica só para o leitor de tela. */
  fieldsOnly?: boolean;
}) {
  const sub = props.sub && props.sub !== props.title ? props.sub : null;
  const root = useRef<HTMLDivElement>(null);
  const brand = props.brand ?? <Logo size={44} />;
  // A marca e a área aparecem num lugar só: no painel (computador) ou em cima dos campos. Uma
  // cópia escondida deixava o mesmo texto duas vezes na página (o e2e achava a escondida).
  const wide = useMedia(LOGIN_ASIDE_MQ);
  return (
    <div className="login" ref={root} data-fields-only={props.fieldsOnly || undefined}>
      <section className="login__main">
        <main className="login__body">
          {!wide && <div className="login__brand">{brand}</div>}
          {!wide && sub && <p className="login__sub">{sub}</p>}
          <h1 className="login__title">{props.title}</h1>
          {props.children}
          {props.help && <p className="login__help">{props.help}</p>}
        </main>
        <span className="login__version">v{APP_VERSION}</span>
      </section>
      {wide && <LoginAside brand={brand} sub={sub} root={root} />}
    </div>
  );
}

/** Painel do lado (só no computador): parede na cor da loja, a marca no alto e os cozinheiros. */
function LoginAside({
  brand,
  sub,
  root,
}: {
  brand: ReactNode;
  sub: ReactNode;
  root: RefObject<HTMLDivElement | null>;
}) {
  return (
    <aside className="login__aside">
      <div className="login-wallbrand">
        {brand}
        {sub && <span className="login-wallbrand__sub">{sub}</span>}
      </div>
      <LoginChefs root={root} />
    </aside>
  );
}

/**
 * Campo em linha com o ícone na frente (e-mail, senha, código), no estilo do login. Com `float`, o
 * nome do campo fica dentro dele e sobe letra por letra, em onda, no toque ou quando já tem algo
 * escrito (0.374.1, efeito pedido pelo David). O rótulo de verdade continua escondido para o
 * leitor de tela; o que sobe é só desenho. O campo precisa de `placeholder=" "`.
 */
export function LineField({
  icon,
  float,
  children,
}: {
  icon: ReactNode;
  float?: string;
  children: ReactNode;
}) {
  return (
    <div className="login-line" data-float={float ? '' : undefined}>
      <span className="login-line__icon" aria-hidden>
        {icon}
      </span>
      {children}
      {float && <FloatLabel text={float} />}
    </div>
  );
}

/** As letras do nome do campo, cada uma com o seu atraso (a onda). */
function FloatLabel({ text }: { text: string }) {
  const chars = [...text];
  // 50 ms por letra, como no exemplo; nome comprido anda mais rápido para a onda não arrastar.
  const step = Math.min(50, Math.round(360 / Math.max(1, chars.length)));
  return (
    <span className="login-float" aria-hidden>
      {chars.map((c, i) => (
        <span key={i} style={{ transitionDelay: `${i * step}ms` } as CSSProperties}>
          {c === ' ' ? '\u00a0' : c}
        </span>
      ))}
    </span>
  );
}

/** E-mail do login, em linha com o envelope. */
export function EmailLine(props: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <LineField icon={<Mail size={20} />} float="E-mail">
      <TextField
        label="E-mail"
        type="email"
        inputMode="email"
        autoComplete="username"
        autoCapitalize="none"
        {...props}
        placeholder=" "
      />
    </LineField>
  );
}

/** Senha do login, em linha com o cadeado. */
export function PasswordLine(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  return (
    <LineField icon={<Lock size={20} />} float="Senha">
      <PasswordField {...props} placeholder=" " />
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
      <span className="login__store-name" data-len={nameSize(name)}>
        {name ?? '\u00a0'}
      </span>
    </span>
  );
}

/** Tamanho do nome, para a letra caber bem ao lado da logo (curto, médio ou comprido). */
export const nameSize = (name: string | null | undefined) => {
  const n = name?.trim().length ?? 0;
  return n <= 14 ? 's' : n <= 26 ? 'm' : 'l';
};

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
