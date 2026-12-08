import { landingModules, type PlanModule } from '@comandou/shared';
import {
  ArrowRight,
  BadgeCheck,
  Bell,
  Bookmark,
  Check,
  ChefHat,
  Heart,
  MessageCircle,
  Monitor,
  Package,
  Plus,
  Receipt,
  Send,
  Sparkles,
  Wallet,
  WifiOff,
} from 'lucide-react';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { AppLogo } from '../features/channels/AppLogo';
import { calmMotion } from './motion';
import {
  APP_FEATURES,
  APP_ORDERS,
  DELIVERY_APPS,
  MODULES,
  SITE_FAQ,
  type AppOrder,
} from './site-data';

/*
 * Peças da landing nova (0.367, pedido do David: "redesenhe ela deixando bem mais bonita… coloque
 * elementos diferentes e bonitos", com um efeito do React Bits ou do Uiverse por seção, aprovado no
 * mockup do canvas). Cada peça diz de onde veio a ideia do efeito; tudo feito aqui, sem biblioteca,
 * com os tokens do sistema. Em laço, só transform (nada de opacidade); com "reduzir movimento",
 * tudo parado no estado final. Estilos em landing.css (`st-show`, `st-loop`, `st-facts`,
 * `st-bento`, `st-devs`, `st-queue`, `st-social`, `st-acc`, `st-final`, `st-wm`, `st-mcta`).
 */

/** Chama `fn` só enquanto o elemento está na tela (e nunca com "reduzir movimento"). */
export function useWhileVisible(
  ref: RefObject<HTMLElement | null>,
  fn: () => () => void,
  deps: unknown[] = [],
) {
  useEffect(() => {
    const el = ref.current;
    if (!el || calmMotion() || !('IntersectionObserver' in window)) return;
    let stop: (() => void) | null = null;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting && !stop) stop = fn();
        else if (!e?.isIntersecting && stop) {
          stop();
          stop = null;
        }
      },
      { threshold: 0.2 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      stop?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/** Só com mouse ou trackpad: no toque, inclinar e acender a borda não fazem sentido. */
const finePointer = () => !!window.matchMedia?.('(pointer: fine)').matches;

/** Destaque do título em Instrument Serif itálico (só no site, aprovado no mockup). */
export function Accent({ children, tone }: { children: ReactNode; tone?: 'brand' | 'muted' }) {
  return <em className={`st-accent${tone ? ` st-accent--${tone}` : ''}`}>{children}</em>;
}

/** Título de seção: frase em Inter e o fim em serifa itálica. */
export function Head({
  id,
  title,
  accent,
  tone = 'muted',
  text,
  center,
}: {
  id?: string;
  title: string;
  accent: string;
  tone?: 'brand' | 'muted';
  text?: string;
  center?: boolean;
}) {
  return (
    <div className={`st-h st-reveal${center ? ' st-h--center' : ''}`}>
      <h2 id={id}>
        {title} <Accent tone={tone}>{accent}</Accent>
      </h2>
      {text && <p>{text}</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ topo */

/** Selo "Novo" em cima do título (Shiny Text: um brilho passa pelo selo). Chama a barra. */
export function HeroBadge({ onPick }: { onPick: () => void }) {
  return (
    <button type="button" className="st-badge" onClick={onPick}>
      <span className="st-badge__new">
        <Sparkles size={14} aria-hidden />
        Novo
      </span>
      <span className="st-badge__tx">A IA monta sua loja sozinha</span>
      <ArrowRight size={14} aria-hidden className="st-badge__go" />
    </button>
  );
}

/** Três garantias embaixo da barra; o visto se desenha um depois do outro. */
export function HeroTicks() {
  return (
    <ul className="st-ticks">
      {[
        'Teste grátis, sem cartão',
        'Você confere antes de publicar',
        'Computador, tablet e celular',
      ].map((t, i) => (
        <li key={t} style={{ '--k': i } as CSSProperties}>
          <svg viewBox="0 0 24 24" width={16} height={16} aria-hidden focusable="false">
            <path d="M20 6 9 17l-5-5" pathLength={1} />
          </svg>
          {t}
        </li>
      ))}
    </ul>
  );
}

/** Aviso que flutua em volta do notebook (Animated List: entram um a um, com mola). */
function Chip({
  k,
  className,
  icon,
  title,
  sub,
}: {
  k: number;
  className: string;
  icon: ReactNode;
  title: string;
  sub: string;
}) {
  return (
    <div className={`st-chip-f ${className}`} style={{ '--k': k } as CSSProperties}>
      <div className="st-chip-f__in">
        {icon}
        <span>
          <strong>{title}</strong>
          <small>{sub}</small>
        </span>
      </div>
    </div>
  );
}

/**
 * Vitrine do topo (Tilted Card): o notebook com o PDV de verdade inclina de leve com o mouse e dois
 * celulares (cardápio do cliente e app do garçom) ficam na frente, com os avisos flutuando. No
 * toque fica parada na inclinação inicial.
 */
export function Showcase({ off }: { off: readonly PlanModule[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el || e.pointerType !== 'mouse' || calmMotion()) return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty('--ry', `${(x * 7).toFixed(2)}deg`);
    el.style.setProperty('--rx', `${(9 - y * 6).toFixed(2)}deg`);
  };
  const rest = () => {
    ref.current?.style.removeProperty('--ry');
    ref.current?.style.removeProperty('--rx');
  };
  return (
    <div className="st-show" ref={ref} onPointerMove={move} onPointerLeave={rest}>
      <div className="st-show__tilt">
        <div className="st-show__lid">
          <img
            src="/site/pdv-light.webp"
            alt="PDV do Comandou: o salão em cima e os pedidos por etapa embaixo"
            width={1600}
            height={1000}
            fetchPriority="high"
          />
        </div>
        <div className="st-show__base" aria-hidden />
      </div>
      {!off.includes('store') && (
        <figure className="st-show__cel st-show__cel--l">
          <img
            src="/site/celular-loja.webp"
            alt="Cardápio online no celular do cliente"
            width={640}
            height={1089}
          />
        </figure>
      )}
      <figure className="st-show__cel st-show__cel--r">
        <img
          src="/site/celular-garcom.webp"
          alt="App do garçom no celular"
          width={640}
          height={1089}
        />
      </figure>
      <div aria-hidden>
        {!off.includes('channels') && (
          <Chip
            k={0}
            className="st-chip-f--a"
            icon={<AppLogo channel="ifood" size={36} />}
            title="Novo pedido #7421"
            sub="2× Smash duplo · R$ 71,80"
          />
        )}
        <Chip
          k={1}
          className="st-chip-f--b"
          icon={
            <i className="st-chip-f__ic" data-tone="warn">
              <Bell size={18} className="st-bell" />
            </i>
          }
          title="Mesa 7 pediu a conta"
          sub="há 1 min"
        />
        {!off.includes('fiscal') && (
          <Chip
            k={2}
            className="st-chip-f--c"
            icon={
              <i className="st-chip-f__ic" data-tone="ok">
                <Check size={18} />
              </i>
            }
            title="NFC-e emitida"
            sub="Pedido #18575 · Pix"
          />
        )}
        <Chip
          k={3}
          className="st-chip-f--d"
          icon={
            <i className="st-chip-f__ic" data-tone="dark">
              <WifiOff size={18} />
            </i>
          }
          title="Caiu a internet?"
          sub="O caixa continua vendendo"
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ faixa dos aplicativos */

/** Logo Loop: os logos passam em roda; param com o mouse em cima e ganham cor. */
export function LogoLoop() {
  const row = (copy: boolean) =>
    DELIVERY_APPS.map((a) => (
      <li key={`${a.id}${copy ? '-2' : ''}`} aria-hidden={copy || undefined}>
        <AppLogo channel={a.id} size={30} />
        {a.name}
      </li>
    ));
  return (
    <section className="st-loop st-reveal" aria-label="Aplicativos de delivery ligados ao Comandou">
      <p>Recebe os pedidos de</p>
      <div className="st-loop__track">
        <ul className="st-loop__row">
          {row(false)}
          {row(true)}
        </ul>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ fatos */

/** Counter: os algarismos rolam como um odômetro até o número quando a faixa aparece. */
function Odometer({ n }: { n: number }) {
  return (
    <span className="st-odo" aria-hidden>
      <span className="st-odo__col" style={{ '--n': n } as CSSProperties}>
        {Array.from({ length: n + 1 }, (_, i) => (
          <span key={i}>{i}</span>
        ))}
      </span>
    </span>
  );
}

export function Facts({ off }: { off: readonly PlanModule[] }) {
  const facts: { n?: number; unit: string; text: string }[] = [
    {
      n: 1,
      unit: 'login',
      text: 'Salão, cozinha, caixa, entregas e loja online no mesmo sistema.',
    },
    ...(off.includes('channels')
      ? []
      : [
          {
            n: DELIVERY_APPS.length,
            unit: 'apps',
            text: 'iFood, 99Food, Keeta, Rappi, aiqfome e Open Delivery numa fila só.',
          },
        ]),
    { n: 3, unit: 'telas', text: 'Computador, tablet e celular. Instala como app, sem loja.' },
    { unit: 'Offline', text: 'A internet caiu, a venda não para. Tudo sobe quando ela volta.' },
  ];
  return (
    <section className="st-sec st-sec--tight" aria-label="O Comandou em números">
      <ul className="st-facts st-reveal" style={{ '--cols': facts.length } as CSSProperties}>
        {facts.map((f) => (
          <li key={f.unit}>
            <strong>
              {f.n !== undefined ? (
                <>
                  <span className="cm-sr-only">{f.n}</span>
                  <Odometer n={f.n} /> {f.unit}
                </>
              ) : (
                <>
                  {f.unit}
                  <i className="st-facts__live" aria-hidden />
                </>
              )}
            </strong>
            <p>{f.text}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ------------------------------------------------------------------ recursos (bento) */

/** Moldura escura de celular com o print dentro. */
function Cel({ src, alt, className = '' }: { src: string; alt: string; className?: string }) {
  return (
    <span className={`st-cel ${className}`}>
      <img src={src} alt={alt} width={640} height={1089} loading="lazy" />
    </span>
  );
}

/** Quadro do bento: título com o ícone solto, frase e o desenho de cada um. */
function Tile({
  className,
  icon,
  title,
  text,
  children,
}: {
  className: string;
  icon?: ReactNode;
  title: string;
  text: string;
  children?: ReactNode;
}) {
  return (
    <li className={`st-tile ${className}`}>
      <h3>
        {icon}
        {title}
      </h3>
      <p>{text}</p>
      {children}
    </li>
  );
}

/** Partes que ganham quadro próprio; as outras ligadas viram pílula no "E mais". */
const TILE_PARTS: readonly PlanModule[] = ['store', 'kitchen', 'finance', 'ai', 'stock', 'fiscal'];
/** Quantos lugares da grade de 4 colunas cada quadro ocupa (para o "E mais" fechar a linha). */
const TILE_AREA: Partial<Record<string, number>> = { pdv: 4, store: 2, finance: 2 };

/**
 * Recursos em bento (Magic Bento, só o Border Glow: o contorno do quadro acende perto do mouse,
 * nunca o quadro inteiro). A base vem sempre (PDV, salão, caixa); cada parte da assinatura só
 * aparece se estiver ligada no Super Admin › Preço, com o texto do `landing` dela.
 */
export function Bento({ off }: { off: readonly PlanModule[] }) {
  const on = new Map(landingModules(off).map((m) => [m.key, m]));
  const base = new Map(MODULES.map((m) => [m.key, m]));
  const part = (k: PlanModule) => on.get(k);
  const store = part('store');
  const kitchen = part('kitchen');
  const finance = part('finance');
  const ai = part('ai');
  const stock = part('stock');
  const fiscal = part('fiscal');
  const pdv = base.get('pdv')!;
  const salao = base.get('salao')!;
  const caixa = base.get('caixa')!;
  const more = [
    ...['equipe', 'impressao'].map((k) => base.get(k)?.title).filter(Boolean),
    ...landingModules(off)
      .filter((m) => !TILE_PARTS.includes(m.key))
      .map((m) => m.title),
  ] as string[];
  // O "E mais" ocupa o que sobra da última linha (4 colunas); linha cheia, ele fica com a linha.
  const used = ['pdv', 'salao', 'caixa', ...TILE_PARTS.filter((k) => on.has(k))].reduce(
    (s, k) => s + (TILE_AREA[k] ?? 1),
    0,
  );
  const rest = (4 - (used % 4)) % 4 || 4;

  const glow = (e: PointerEvent<HTMLUListElement>) => {
    if (e.pointerType !== 'mouse') return;
    const tile = (e.target as HTMLElement).closest<HTMLElement>('.st-tile');
    if (!tile) return;
    const r = tile.getBoundingClientRect();
    tile.style.setProperty('--mx', `${e.clientX - r.left}px`);
    tile.style.setProperty('--my', `${e.clientY - r.top}px`);
  };

  return (
    <ul
      className="st-bento st-reveal"
      onPointerMove={finePointer() ? glow : undefined}
      style={{ '--more': rest } as CSSProperties}
    >
      <Tile
        className="st-tile--pdv"
        icon={<Monitor size={20} aria-hidden />}
        title={pdv.title}
        text={pdv.text}
      >
        <img
          className="st-tile__shot"
          src="/site/pdv-light.webp"
          alt="Tela do PDV"
          width={1600}
          height={1000}
          loading="lazy"
        />
      </Tile>
      {store && (
        <Tile className="st-tile--store" title={store.title} text={store.text}>
          <Cel
            className="st-cel--tall"
            src="/site/celular-loja.webp"
            alt="Cardápio online no celular"
          />
        </Tile>
      )}
      {kitchen && (
        <Tile
          className="st-tile--kitchen"
          icon={<ChefHat size={18} aria-hidden />}
          title={kitchen.title}
          text={kitchen.text}
        >
          <span className="st-tile__late" aria-hidden>
            <i />
            16 min
          </span>
          <img
            className="st-tile__shot st-tile__shot--wide"
            src="/site/cozinha-light.webp"
            alt="Fila da cozinha"
            width={1600}
            height={1000}
            loading="lazy"
          />
        </Tile>
      )}
      <Tile className="st-tile--waiter" title={salao.title} text={salao.text}>
        <Cel className="st-cel--side" src="/site/celular-garcom.webp" alt="App do garçom" />
      </Tile>
      <Tile
        className="st-tile--cash"
        icon={<Wallet size={18} aria-hidden />}
        title={caixa.title}
        text={caixa.text}
      >
        <dl className="st-tile__pay" aria-label="Caixa do dia por forma de pagamento">
          {[
            ['Pix', 'R$ 1.284,50', 'pix'],
            ['Crédito', 'R$ 932,00', 'card'],
            ['Dinheiro', 'R$ 418,40', 'cash'],
          ].map(([k, v, t]) => (
            <div key={k} data-tone={t}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </Tile>
      {finance && (
        <Tile className="st-tile--fin" title={finance.title} text={finance.text}>
          <img
            className="st-tile__shot"
            src="/site/financeiro-light.webp"
            alt="Visão geral do financeiro"
            width={1600}
            height={1000}
            loading="lazy"
          />
        </Tile>
      )}
      {ai && (
        <Tile
          className="st-tile--ai"
          icon={<Sparkles size={18} aria-hidden />}
          title={ai.title}
          text={ai.text}
        >
          <div className="st-tile__chat" aria-hidden>
            <span className="st-tile__msg st-tile__msg--in">Tem mesa pra 4 hoje às 20h?</span>
            <span className="st-tile__typing">
              <i />
              <i />
              <i />
            </span>
            <span className="st-tile__msg st-tile__msg--out">
              Tem sim! Reservei a mesa 12 no seu nome.
            </span>
          </div>
        </Tile>
      )}
      {stock && (
        <Tile
          className="st-tile--stock"
          icon={<Package size={18} aria-hidden />}
          title={stock.title}
          text={stock.text}
        >
          <div className="st-tile__bars" aria-hidden>
            {[
              ['Pão brioche', 'dura ~2 dias', 22, 'low'],
              ['Blend 160 g', 'dura ~6 dias', 64, 'ok'],
            ].map(([n, d, w, t]) => (
              <div key={n} data-tone={t}>
                <span>
                  {n}
                  <b>{d}</b>
                </span>
                <i style={{ '--w': `${w}%` } as CSSProperties} />
              </div>
            ))}
          </div>
        </Tile>
      )}
      {fiscal && (
        <Tile
          className="st-tile--fiscal"
          icon={<Receipt size={18} aria-hidden />}
          title={fiscal.title}
          text={fiscal.text}
        >
          <div className="st-tile__nfce" aria-hidden>
            <strong>FUMAÇA BURGER</strong>
            <span>
              1 Smash duplo<b>38,90</b>
            </span>
            <span>
              1 Batata<b>18,00</b>
            </span>
            <span className="st-tile__nfce-sum">
              TOTAL<b>56,90</b>
            </span>
          </div>
        </Tile>
      )}
      {more.length > 0 && (
        <li className="st-tile st-tile--more">
          <h3>E mais, sem pagar à parte por módulo</h3>
          <ul>
            {more.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </li>
      )}
    </ul>
  );
}

/* ------------------------------------------------------------------ telas */

const DEVICES = [
  {
    id: 'note',
    label: 'Notebook',
    caps: [
      ['Menu ao lado', 'Tudo a um clique, com atalhos e a busca Ctrl K.'],
      ['Janelas deitadas', 'Formulários largos, sem rolar à toa.'],
      ['Salão e pedidos juntos', 'O mapa das mesas em cima, a fila embaixo.'],
    ],
  },
  {
    id: 'tab',
    label: 'Tablet',
    caps: [
      ['Feito para o dedo', 'Botões grandes e o trilho de telas ao lado.'],
      ['Lista e detalhe lado a lado', 'Abre o pedido sem sair da lista.'],
      ['Em pé ou deitado', 'A tela se ajeita sozinha.'],
    ],
  },
  {
    id: 'cel',
    label: 'Celular',
    caps: [
      ['Abas embaixo', 'Hoje, Vender e as suas abas favoritas.'],
      ['Garçom e cozinha', 'Cada função com o app dela.'],
      ['Instala como app', 'Sem loja de aplicativos, direto do navegador.'],
    ],
  },
] as const;

/**
 * Telas (seletor do Uiverse com o fundo que desliza + Animated Content do React Bits): o fundo
 * branco corre entre Notebook, Tablet e Celular e a tela escolhida sobe no palco.
 */
export function Devices() {
  const [at, setAt] = useState(0);
  const uid = useId();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const dev = DEVICES[at]!;
  const key = (e: KeyboardEvent<HTMLButtonElement>) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (at + step + DEVICES.length) % DEVICES.length;
    setAt(next);
    tabs.current[next]?.focus();
  };
  return (
    <div className="st-devs">
      <div
        className="st-devs__tabs"
        role="tablist"
        aria-label="Escolha o aparelho"
        style={{ '--at': at } as CSSProperties}
      >
        <i className="st-devs__glider" aria-hidden />
        {DEVICES.map((d, i) => (
          <button
            key={d.id}
            ref={(el) => {
              tabs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`${uid}-${d.id}`}
            aria-selected={i === at}
            aria-controls={`${uid}-panel`}
            tabIndex={i === at ? 0 : -1}
            onClick={() => setAt(i)}
            onKeyDown={key}
          >
            {d.label}
          </button>
        ))}
      </div>
      <div
        className="st-devs__stage"
        role="tabpanel"
        id={`${uid}-panel`}
        aria-labelledby={`${uid}-${dev.id}`}
      >
        {dev.id === 'note' && (
          <div key="note" className="st-devs__note st-swap">
            <img
              src="/site/mesas-light.webp"
              alt="Mapa do salão no notebook"
              width={1600}
              height={1000}
              loading="lazy"
            />
          </div>
        )}
        {dev.id === 'tab' && (
          <div key="tab" className="st-devs__tab st-swap">
            <img
              src="/site/tablet-garcom.webp"
              alt="App do garçom no tablet deitado"
              width={1194}
              height={834}
              loading="lazy"
            />
          </div>
        )}
        {dev.id === 'cel' && (
          <div key="cel" className="st-devs__cels">
            <Cel className="st-swap" src="/site/celular-garcom.webp" alt="Garçom no celular" />
            <Cel
              className="st-swap st-devs__cel2"
              src="/site/celular-cozinha.webp"
              alt="Cozinha no celular"
            />
          </div>
        )}
      </div>
      <ul className="st-devs__caps" key={dev.id}>
        {dev.caps.map(([t, d], i) => (
          <li key={t} style={{ '--k': i } as CSSProperties}>
            <strong>{t}</strong>
            <span>{d}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ aplicativos */

/** Passo de cada lugar da fila: o de cima acabou de chegar, o de baixo já saiu. */
const QUEUE_STEPS = [
  { label: 'Aceitar', tone: 'new' },
  { label: 'Preparando', tone: 'cook' },
  { label: 'Pronto', tone: 'ready' },
  { label: 'Saiu', tone: 'out' },
] as const;
const QUEUE_EVERY_MS = 2600;

/**
 * Aplicativos (Animated List, 0.357 refeita na 0.367): o texto e o que dá para fazer de um lado e a
 * fila do Comandou do outro. A cada 2,6 s o pedido de um aplicativo entra no topo da fila, os outros
 * descem um passo (Aceitar → Preparando → Pronto → Saiu), o mais velho sai por baixo e o sino
 * balança. Cada pedido mora num lugar de altura fixa e só o `--j` muda, então a descida é uma
 * transição de transform. Fora da tela ou com "reduzir movimento", a fila fica parada.
 */
export function AppsQueue() {
  const ref = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(QUEUE_STEPS.length - 1);
  useWhileVisible(ref, () => {
    const t = window.setInterval(() => setCount((c) => c + 1), QUEUE_EVERY_MS);
    return () => window.clearInterval(t);
  });
  const order = (i: number): AppOrder => APP_ORDERS[i % APP_ORDERS.length]!;
  // Um a mais do que cabe: o último está saindo (some e desce) antes de ser tirado.
  const slots = Array.from({ length: QUEUE_STEPS.length + 1 }, (_, j) => count - j).filter(
    (i) => i >= 0,
  );
  return (
    <div className="st-apps2">
      <div className="st-apps2__tx st-reveal">
        <h2 id="aplicativos-titulo">
          Os pedidos dos aplicativos <Accent tone="brand">caem aqui.</Accent>
        </h2>
        <p>
          Ligue a loja do iFood, 99Food, Keeta, Rappi ou aiqfome e pare de pular entre tablets. Tudo
          na mesma fila da cozinha.
        </p>
        <ul className="st-apps2__list">
          {APP_FEATURES.map((f) => (
            <li key={f.title}>
              <Check size={20} aria-hidden />
              <span>
                <strong>{f.title}</strong>
                {f.text}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div className="st-queue st-reveal" ref={ref} aria-hidden>
        <div className="st-queue__float">
          {['ifood', 'rappi', '99food'].map((id, k) => (
            <span key={id} style={{ '--k': k } as CSSProperties}>
              <AppLogo channel={id} size={46} />
            </span>
          ))}
        </div>
        <div className="st-queue__panel">
          <div className="st-queue__bar">
            <span className="st-queue__bell" key={count}>
              <Bell size={18} />
            </span>
            <strong>Pedidos</strong>
            <span className="st-queue__count">{120 + count} hoje</span>
            <span className="st-live-dot">
              <i /> Ao vivo
            </span>
          </div>
          <ol className="st-queue__list">
            {slots.map((i, j) => {
              const o = order(i);
              const step = QUEUE_STEPS[Math.min(j, QUEUE_STEPS.length - 1)]!;
              return (
                <li
                  key={i}
                  data-out={j >= QUEUE_STEPS.length || undefined}
                  data-fresh={(j === 0 && i > QUEUE_STEPS.length - 1) || undefined}
                  style={{ '--j': j } as CSSProperties}
                >
                  <AppLogo channel={o.app} size={40} />
                  <span className="st-queue__who">
                    <strong>
                      #{o.n} <span>· {o.who}</span>
                    </strong>
                    <small>{o.items}</small>
                  </span>
                  <span className="st-queue__val">
                    <strong>R$ {o.total}</strong>
                    <small>{o.kind}</small>
                  </span>
                  <span className="st-queue__st" data-tone={step.tone}>
                    {step.label}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ cardápio social */

const POSTS = [
  {
    ini: 'IQ',
    tone: 'amber',
    name: 'Isadora Q.',
    meta: '★ 5,0 · pediu no delivery · 2 h',
    photo: '/site/food/burger-fumaca.webp',
    alt: 'Burger postado por uma cliente',
    item: 'Fumaça · R$ 38,90',
    likes: 48,
    text: 'O defumado é outro nível. Batata sequinha, chegou quente.',
  },
  {
    ini: 'CR',
    tone: 'blue',
    name: 'Caio R.',
    meta: '★ 4,8 · comeu no salão · 5 h',
    photo: '/site/food/burger-picanha.webp',
    alt: 'Burger de picanha postado por um cliente',
    item: 'Picanha · R$ 44,90',
    likes: 31,
    text: 'Pedi pelo QR da mesa e chegou rapidinho. Picanha no ponto.',
  },
  {
    ini: 'LS',
    tone: 'rose',
    name: 'Lívia S.',
    meta: '★ 5,0 · retirou na loja · ontem',
    photo: '/site/food/burger-crispy.webp',
    alt: 'Burger crocante postado por uma cliente',
    item: 'Crispy · R$ 36,90',
    likes: 57,
    text: 'Crocante de verdade. Juntei pontos e ganhei a batata.',
  },
] as const;
const SWAP_EVERY_MS = 3800;

/**
 * "Seu cardápio vira rede social" (Card Swap do React Bits + botão de curtir do Uiverse): os posts
 * dos clientes trocam de lugar numa pilha e o coração pula com um anel ao curtir. Só transform e
 * opacidade, sem laço de opacidade (a troca é uma transição a cada 3,8 s).
 */
export function Social() {
  const ref = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  const [liked, setLiked] = useState<boolean[]>(() => POSTS.map(() => false));
  useWhileVisible(ref, () => {
    const t = window.setInterval(() => setTop((c) => (c + 1) % POSTS.length), SWAP_EVERY_MS);
    return () => window.clearInterval(t);
  });
  return (
    <div className="st-social st-reveal">
      <div className="st-social__stack" ref={ref}>
        {POSTS.map((p, i) => {
          const slot = (i - top + POSTS.length) % POSTS.length;
          const on = liked[i]!;
          return (
            <article
              key={p.name}
              className="st-post"
              data-slot={slot}
              aria-hidden={slot !== 0 || undefined}
              inert={slot !== 0 || undefined}
            >
              <header>
                <span className="st-post__ini" data-tone={p.tone} aria-hidden>
                  {p.ini}
                </span>
                <span className="st-post__who">
                  <strong>
                    {p.name}
                    <span>
                      <BadgeCheck size={13} aria-hidden />
                      Pediu aqui
                    </span>
                  </strong>
                  <small>{p.meta}</small>
                </span>
              </header>
              <div className="st-post__ph">
                <img src={p.photo} alt={p.alt} width={640} height={480} loading="lazy" />
                <span>{p.item}</span>
              </div>
              <div className="st-post__acts">
                <button
                  type="button"
                  className="st-post__like"
                  aria-label="Curtir"
                  aria-pressed={on}
                  data-on={on || undefined}
                  onClick={() => setLiked((l) => l.map((v, k) => (k === i ? !v : v)))}
                >
                  {on && <i className="st-post__ring" key="ring" aria-hidden />}
                  <Heart size={22} aria-hidden key={on ? 'on' : 'off'} />
                </button>
                <MessageCircle size={22} aria-hidden />
                <Send size={22} aria-hidden />
                <Bookmark size={22} aria-hidden className="st-post__save" />
              </div>
              <p>
                <strong>{p.likes + (on ? 1 : 0)} curtidas</strong> · {p.text}
              </p>
            </article>
          );
        })}
      </div>
      <div className="st-social__tx">
        <h2>
          Seu cardápio <Accent tone="brand">vira rede social.</Accent>
        </h2>
        <p>
          O cliente posta a foto do que pediu, dá a nota e marca os amigos. Quem vê, pede. E cada
          pedido vira ponto para ele voltar.
        </p>
        <dl className="st-social__stats">
          {[
            ['Posts', 'fotos e vídeos dos clientes'],
            ['Pontos', 'níveis e prêmios'],
            ['Cupons', 'direto no Finalizar'],
          ].map(([t, d]) => (
            <div key={t}>
              <dt>{t}</dt>
              <dd>{d}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ perguntas */

/** Sanfona do Uiverse: a resposta abre sem pulo (linha da grade 0fr → 1fr) e o + vira ×. */
export function Faq() {
  const [open, setOpen] = useState(0);
  const uid = useId();
  return (
    <div className="st-acc st-reveal">
      {SITE_FAQ.map((f, i) => {
        const on = open === i;
        return (
          <div key={f.q} className="st-acc__item" data-open={on || undefined}>
            <h3>
              <button
                type="button"
                id={`${uid}-q${i}`}
                aria-expanded={on}
                aria-controls={`${uid}-a${i}`}
                onClick={() => setOpen(on ? -1 : i)}
              >
                <span>{f.q}</span>
                <i aria-hidden>
                  <Plus size={16} />
                </i>
              </button>
            </h3>
            <div
              className="st-acc__a"
              id={`${uid}-a${i}`}
              role="region"
              aria-labelledby={`${uid}-q${i}`}
              inert={!on || undefined}
            >
              <div>
                <p>{f.a}</p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ chamada final */

/**
 * Chamada final (Magic Rings): o painel laranja com anéis saindo do centro, um atrás do outro (só
 * transform e a cor da borda, que vai até transparente). Com o link escrito, vai direto para a
 * conversa de criar; vazio, volta para a barra do topo.
 */
export function FinalCta({ onSend }: { onSend: (text: string) => void }) {
  const [text, setText] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState(false);
  useWhileVisible(ref, () => {
    setLive(true);
    return () => setLive(false);
  });
  return (
    <div className="st-final st-reveal" ref={ref} data-live={live || undefined}>
      <i className="st-final__ring" aria-hidden />
      <i className="st-final__ring" aria-hidden />
      <i className="st-final__ring" aria-hidden />
      <i className="st-final__dash" aria-hidden />
      <div className="st-final__in">
        <h2>
          Cole o link do seu cardápio. <Accent>O resto é com a gente.</Accent>
        </h2>
        <p>Em poucos minutos você tem a loja, o PDV e a cozinha prontos para conferir.</p>
        <form
          className="st-final__form"
          onSubmit={(e) => {
            e.preventDefault();
            onSend(text.trim());
          }}
        >
          <input
            className="st-final__field"
            aria-label="Link do seu site ou cardápio"
            placeholder="seurestaurante.com.br"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button type="submit" className="st-final__go st-arrow">
            Criar grátis
            <ArrowRight size={18} aria-hidden className="st-arrow__i" />
          </button>
        </form>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ rodapé */

/** "comandou" grande em contorno (Stroke Text) que enche de laranja com o mouse em cima. */
export function Wordmark() {
  return (
    <div className="st-wm" aria-hidden>
      <span className="st-wm__line">comandou</span>
      <span className="st-wm__fill">comandou</span>
    </div>
  );
}

/**
 * Botão preso embaixo no celular: aparece depois que a barra de criar sai da tela e some quando
 * ela volta (para não ficar dois "criar" juntos).
 */
export function MobileCta({ system, onStart }: { system: string | null; onStart: () => void }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const bar = document.getElementById('criar');
    if (!bar || !('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver(([e]) =>
      setShow(!e?.isIntersecting && (e?.boundingClientRect.top ?? 1) < 0),
    );
    io.observe(bar);
    return () => io.disconnect();
  }, []);
  return (
    <div className="st-mcta" data-show={show || undefined} inert={!show || undefined}>
      {system && (
        <a className="cm-btn cm-btn--secondary cm-btn--lg" href={system}>
          Ver o sistema
        </a>
      )}
      <button
        type="button"
        className="cm-btn cm-btn--primary cm-btn--lg st-press"
        onClick={onStart}
      >
        Testar grátis
      </button>
    </div>
  );
}
