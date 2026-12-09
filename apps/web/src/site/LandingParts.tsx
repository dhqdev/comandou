import { landingModules, type PlanModule } from '@comandou/shared';
import {
  BadgeCheck,
  Bell,
  Bookmark,
  Check,
  ChartLine,
  ChefHat,
  HandPlatter,
  Heart,
  MessageCircle,
  Monitor,
  Package,
  Plus,
  QrCode,
  Receipt,
  Send,
  Sparkles,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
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
 * tudo parado no estado final. Estilos em landing.css (`st-loop`, `st-sq`, `st-queue`,
 * `st-social`, `st-acc`, `st-wm`, `st-mcta`).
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
  stack,
}: {
  id?: string;
  title: string;
  accent: string;
  tone?: 'brand' | 'muted';
  text?: string;
  center?: boolean;
  /** O destaque em serifa vai para a linha de baixo (título dos Recursos, 0.379.0). */
  stack?: boolean;
}) {
  return (
    <div className={`st-h st-reveal${center ? ' st-h--center' : ''}${stack ? ' st-h--stack' : ''}`}>
      <h2 id={id}>
        {title} <Accent tone={tone}>{accent}</Accent>
      </h2>
      {text && <p>{text}</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ topo */

/* ------------------------------------------------------------------ faixa dos aplicativos */

/** Logo Loop: os logos coloridos passam em roda, sem parar (pedido do David, 0.379.0). */
export function LogoLoop() {
  const row = (copy: boolean) =>
    DELIVERY_APPS.map((a) => (
      <li key={`${a.id}${copy ? '-2' : ''}`} aria-hidden={copy || undefined}>
        <AppLogo channel={a.id} size={52} />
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

/* ------------------------------------------------------------------ recursos em quadrados */

/** Counter: os algarismos rolam como um odômetro até o número quando a grade aparece. */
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

/** Cores clarinhas dos quadrados, em roda: vizinhos nunca repetem em 2, 3 ou 4 colunas. */
const TONES = ['peach', 'sky', 'mint', 'butter', 'lilac', 'teal'] as const;
/** Partes que ganham quadrado próprio; as outras ligadas viram pílula no "E mais". */
const SQUARE_PARTS: readonly PlanModule[] = [
  'store',
  'kitchen',
  'finance',
  'ai',
  'stock',
  'fiscal',
];
/** Ícone solto de cada quadrado de recurso. */
const SQUARE_ICON: Record<string, LucideIcon> = {
  pdv: Monitor,
  salao: HandPlatter,
  caixa: Wallet,
  store: QrCode,
  kitchen: ChefHat,
  finance: ChartLine,
  ai: Sparkles,
  stock: Package,
  fiscal: Receipt,
};
/** Onde os números entram no meio dos recursos: na diagonal da grade de 4 colunas. */
const FACT_AT = [0, 5, 10, 15];

/**
 * Mosaico (0.384, pedido do David: "redimensione para não ficar todos do mesmo tamanho"): o PDV é
 * o quadrado grande (2 × 2), o cardápio com QR Code é alto (1 × 2) e o login, os aplicativos e a IA
 * são largos (2 × 1). No tablet o grande vira largo; no celular os largos e o grande ocupam a linha.
 */
type SqSize = 'big' | 'wide' | 'tall';
const SQUARE_SIZE: Record<string, SqSize> = {
  pdv: 'big',
  store: 'tall',
  login: 'wide',
  apps: 'wide',
  ai: 'wide',
};
/** Quantas casas cada tamanho ocupa no notebook (4 colunas) e no tablet (3 colunas). */
const AREA4: Record<SqSize, number> = { big: 4, wide: 2, tall: 2 };
const AREA3: Record<SqSize, number> = { big: 2, wide: 2, tall: 2 };
/** Quem é a equipe que entra com o mesmo login (quadrado "1 login"). */
const LOGIN_ROLES = ['Dono', 'Caixa', 'Garçom', 'Cozinha', 'Entregador'];

export interface Square {
  key: string;
  title: string;
  text: string;
  /** Número que rola antes do título (1 login, 6 apps, 3 telas). */
  n?: number;
  /** Bolinha verde ao vivo (Offline). */
  live?: boolean;
}

/**
 * Os quadrados, na ordem da grade: os números (1 login, 6 apps, 3 telas, Offline) na diagonal e os
 * recursos entre eles. A base vem sempre (PDV, salão, caixa); cada parte da assinatura só aparece
 * se estiver ligada no Super Admin › Preço, com o texto do `landing` dela. `more` são as pílulas
 * do "E mais" (equipe, impressão e as outras partes ligadas).
 */
export function squaresOf(off: readonly PlanModule[]) {
  const on = new Map(landingModules(off).map((m) => [m.key as string, m]));
  const base = new Map(MODULES.map((m) => [m.key, m]));
  const facts: Square[] = [
    {
      key: 'login',
      n: 1,
      title: 'login',
      text: 'Salão, cozinha, caixa, entregas e loja online no mesmo sistema.',
    },
    ...(off.includes('channels')
      ? []
      : [
          {
            key: 'apps',
            n: DELIVERY_APPS.length,
            title: 'apps',
            text: 'iFood, 99Food, Keeta, Rappi, aiqfome e Open Delivery numa fila só.',
          },
        ]),
    {
      key: 'telas',
      n: 3,
      title: 'telas',
      text: 'Computador, tablet e celular. Instala como app, sem loja.',
    },
    {
      key: 'offline',
      live: true,
      title: 'Offline',
      text: 'A internet caiu, a venda não para. Tudo sobe quando ela volta.',
    },
  ];
  const mods: Square[] = [
    'pdv',
    'store',
    'salao',
    'kitchen',
    'caixa',
    'finance',
    'ai',
    'stock',
    'fiscal',
  ]
    .map((k) => base.get(k) ?? on.get(k))
    .filter((m): m is NonNullable<typeof m> => !!m)
    .map((m) => ({ key: m.key, title: m.title, text: m.text }));
  const list: Square[] = [];
  while (facts.length || mods.length) {
    const fact = facts.length > 0 && (FACT_AT.includes(list.length) || !mods.length);
    list.push((fact ? facts.shift() : mods.shift())!);
  }
  const more = [
    ...['equipe', 'impressao'].map((k) => base.get(k)?.title).filter(Boolean),
    ...landingModules(off)
      .filter((m) => !SQUARE_PARTS.includes(m.key))
      .map((m) => m.title),
  ] as string[];
  return { list, more };
}

/** Quantos lugares o "E mais" ocupa para fechar a última linha de `cols` colunas. */
const restOf = (n: number, cols: number) => (cols - (n % cols)) % cols || cols;

/**
 * Recursos em quadrados (pedido do David, 09/12: "cards com um quadrado de cores bem clarinhas de
 * fundo, formando esse conjunto de quadrados e cada um falando uma coisa"), no lugar da faixa de
 * números e do bento com fotos. Efeito: os quadrados entram um depois do outro (Animated List) e os
 * números rolam como odômetro (Counter). Cores em landing.css (`data-tone`).
 */
export function Squares({ off }: { off: readonly PlanModule[] }) {
  const { list, more } = squaresOf(off);
  const n = list.length;
  const area = (t: Record<SqSize, number>) =>
    list.reduce((a, q) => a + (SQUARE_SIZE[q.key] ? t[SQUARE_SIZE[q.key]!] : 1), 0);
  // Celular (2 colunas): grande, largos e o alto ocupam a linha; os pequenos andam em pares e,
  // sobrando um, o último ocupa a linha.
  const singles = list.filter((q) => !SQUARE_SIZE[q.key]);
  const solo = singles.length % 2 === 1 ? singles[singles.length - 1]!.key : null;
  // Os desenhos em laço só correm com a grade na tela (`data-play`).
  const ref = useRef<HTMLUListElement>(null);
  useWhileVisible(ref, () => {
    ref.current?.setAttribute('data-play', '');
    return () => ref.current?.removeAttribute('data-play');
  });
  return (
    <ul
      ref={ref}
      className="st-sq st-reveal"
      style={
        {
          '--more4': restOf(area(AREA4), 4),
          '--more3': restOf(area(AREA3), 3),
        } as CSSProperties
      }
    >
      {list.map((q, i) => {
        const Icon = SQUARE_ICON[q.key];
        const fact = q.n !== undefined || q.live;
        const size = SQUARE_SIZE[q.key];
        const art = squareArt(q.key);
        return (
          <li
            key={q.key}
            className="st-sq__it"
            data-tone={TONES[i % TONES.length]}
            data-fact={fact || undefined}
            data-size={size}
            data-art={art ? q.key : undefined}
            data-solo={q.key === solo || undefined}
            style={{ '--k': i } as CSSProperties}
          >
            {fact ? (
              <h3 className="st-sq__big">
                {q.n !== undefined ? (
                  <>
                    <span className="cm-sr-only">{q.n}</span>
                    <Odometer n={q.n} /> {q.title}
                  </>
                ) : (
                  <>
                    {q.title}
                    <i className="st-sq__live" aria-hidden />
                  </>
                )}
              </h3>
            ) : (
              Icon &&
              q.key !== 'store' && (
                <span className="st-sq__ic" aria-hidden>
                  <Icon strokeWidth={1.6} />
                </span>
              )
            )}
            {art && (
              <div className="st-sq__art" aria-hidden>
                {art}
              </div>
            )}
            <div className="st-sq__tx">
              {!fact && <h3>{q.title}</h3>}
              <p>{q.text}</p>
            </div>
          </li>
        );
      })}
      {more.length > 0 && (
        <li
          className="st-sq__it st-sq__more"
          data-tone={TONES[n % TONES.length]}
          style={{ '--k': n } as CSSProperties}
        >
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

/**
 * Desenho vivo dos quadrados maiores (0.384, pedido do David: "efeitos e coisas mais bem
 * elaboradas"): o cupom do PDV se montando, a linha que lê o QR Code, os aplicativos boiando, a
 * conversa da IA digitando e a equipe do mesmo login. Só transform em laço; parado com "reduzir
 * movimento" (landing.css).
 */
function squareArt(key: string): ReactNode {
  if (key === 'pdv')
    return (
      <div className="st-tk">
        {[
          ['2×', 'Smash duplo', 'R$ 65,80'],
          ['1×', 'Batata rústica', 'R$ 22,00'],
          ['1×', 'Limonada suíça', 'R$ 14,00'],
        ].map(([q, name, v], j) => (
          <div key={name} className="st-tk__row" style={{ '--j': j } as CSSProperties}>
            <b>{q}</b>
            <span>{name}</span>
            <span className="st-tk__v">{v}</span>
          </div>
        ))}
        <div className="st-tk__total">
          <span>Total</span>
          <strong>R$ 101,80</strong>
        </div>
        <span className="st-tk__go">Lançar pedido</span>
      </div>
    );
  if (key === 'store')
    return (
      <div className="st-qr">
        <QrCode strokeWidth={1.25} />
        <i className="st-qr__scan" />
      </div>
    );
  if (key === 'apps')
    return (
      <div className="st-sq-apps">
        {DELIVERY_APPS.map((a, j) => (
          <span key={a.id} style={{ '--j': j } as CSSProperties}>
            <AppLogo channel={a.id} size={44} />
          </span>
        ))}
      </div>
    );
  if (key === 'ai')
    return (
      <div className="st-sq-chat">
        <p className="st-sq-chat__in">Tem combo hoje?</p>
        <p className="st-sq-chat__out">Tem sim: Combo Fumaça por R$ 39,90. Quer que eu monte?</p>
        <p className="st-sq-chat__typing">
          <i />
          <i />
          <i />
        </p>
      </div>
    );
  if (key === 'login')
    return (
      <ul className="st-sq-roles">
        {LOGIN_ROLES.map((r, j) => (
          <li key={r} style={{ '--j': j } as CSSProperties}>
            {r}
          </li>
        ))}
      </ul>
    );
  return null;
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
    item: 'X-Bendito · R$ 36,90',
    likes: 48,
    text: 'O molho da casa é outro nível. Batata sequinha, chegou quente.',
  },
  {
    ini: 'CR',
    tone: 'blue',
    name: 'Caio R.',
    meta: '★ 4,8 · comeu no salão · 5 h',
    photo: '/site/food/burger-picanha.webp',
    alt: 'Burger de picanha postado por um cliente',
    item: 'X-Picanha · R$ 42,90',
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
    item: 'X-Frango · R$ 27,90',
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
