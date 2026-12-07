import {
  Armchair,
  ArrowRight,
  Bell,
  Bike,
  CalendarDays,
  ChartColumn,
  Check,
  CheckCheck,
  ChefHat,
  Gift,
  Globe,
  Layers,
  Menu,
  MessageCircle,
  Monitor,
  Package,
  PiggyBank,
  Printer,
  QrCode,
  Receipt,
  Sparkles,
  Store,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { applyTheme, Button, Mascot, Modal, type ButtonProps } from '../design-system';
import { AppLogo } from '../features/channels/AppLogo';
import { lazyPage } from '../lib/lazy-page';
import { contactHref, type PublicPlan } from '../pages/pricing/pricing-data';
import { landingModules, modulesOffOf, type PlanModule } from '@comandou/shared';
import { askCompose, Builder } from './Builder';
import { PrivacyPage } from './PrivacyPage';
import { HeroTitle, SiteLink, useSitePath } from './fx';
import { loadSiteConfig, type SiteConfig } from './host';
import { scrollToSection, useReadingBar, useSmoothScroll } from './motion';
import JellyRadio from './JellyRadio';
import { Shuffle } from './Shuffle';
import {
  APP_FEATURES,
  APP_ORDERS,
  DELIVERY_APPS,
  MODULES,
  SITE_FAQ,
  type AppOrder,
} from './site-data';
import './site.css';
import './landing.css';

// O site é sempre claro (pedido do dono): não segue o tema do aparelho nem guarda escolha.
// Roda ao carregar este arquivo, antes do primeiro desenho, para não piscar escuro.
applyTheme('light');

/** A lanchonete de demonstração (/demo) é um arquivo à parte: só baixa quando alguém abre. */
/** Criar o restaurante em conversa (0.282): página própria, com o cardápio de verdade ao lado. */
const CreatePage = lazyPage(
  () => import('./create/CreatePage'),
  (m) => m.CreatePage,
);

const DemoStore = lazyPage(
  () => import('./DemoStore'),
  (m) => m.DemoStore,
);

/**
 * Site público do Comandou (comandou.com). Minimalista, com movimento de propósito: os títulos
 * com o Shuffle do React Bits, a barra de criar no meio do topo (com luz no contorno e o panda
 * espiando) e a lanchonete de demonstração (/demo) para testar na hora.
 * Tudo com os tokens do sistema; com "reduzir movimento" ligado, a página fica parada.
 */
export function SiteApp() {
  const path = useSitePath();
  if (/^\/demo\/?$/.test(path)) return <DemoStore />;
  if (/^\/criar\/?$/.test(path)) return <CreatePage />;
  if (/^\/privacidade\/?$/.test(path)) return <PrivacyPage />;
  return <Landing />;
}

/** Botão principal do site: afunda ao clicar (`.st-press`); com `arrow`, a seta anda no hover. */
function CtaButton({
  className = '',
  arrow,
  children,
  ...props
}: ButtonProps & { arrow?: boolean }) {
  return (
    <Button {...props} className={`st-press ${arrow ? 'st-arrow' : ''} ${className}`}>
      {children}
      {arrow && <ArrowRight size={16} className="st-arrow__i" aria-hidden />}
    </Button>
  );
}

/** Seções entram quando chegam na tela (uma vez só), com os filhos em cascata. */
function useReveal() {
  useEffect(() => {
    const els = [...document.querySelectorAll<HTMLElement>('.st-reveal')];
    if (!('IntersectionObserver' in window) || !els.length) return;
    document.documentElement.classList.add('st-js');
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          if (e.isIntersecting) {
            e.target.classList.add('is-in');
            io.unobserve(e.target);
          }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
    );
    els.forEach((el) => io.observe(el));
    return () => {
      io.disconnect();
      document.documentElement.classList.remove('st-js');
    };
  }, []);
}

/** "Entrar": quem já é cliente diz o endereço do restaurante e vai para a tela de login dele. */
function EnterModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [slug, setSlug] = useState('');
  const base = window.location.host.replace(/^www\./, '');
  const clean = slug
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(new RegExp(`\\.${base.replace(/[.:]/g, '\\$&')}.*$`), '')
    .replace(/[^a-z0-9-]/g, '');
  const go = () => {
    if (clean.length >= 3) window.location.assign(`${window.location.protocol}//${clean}.${base}/`);
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Entrar no seu restaurante"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={go} disabled={clean.length < 3}>
            Continuar
          </Button>
        </>
      }
    >
      <form
        className="st-enter"
        onSubmit={(e) => {
          e.preventDefault();
          go();
        }}
      >
        <label className="cm-label" htmlFor="st-enter">
          Endereço do restaurante
        </label>
        <div className="st-enter__row">
          <input
            id="st-enter"
            className="cm-input"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="seu-restaurante"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
          />
          <span>.{base}</span>
        </div>
        <span className="cm-hint">É o endereço que veio no e-mail de boas-vindas.</span>
      </form>
    </Modal>
  );
}

/**
 * Cabeçalho de seção: título com o Shuffle (as letras correm na fita ao chegar e ao passar o
 * mouse) e uma frase curta. Sem número nem rótulo em cima (a skill impeccable proíbe o "eyebrow").
 */
function SectionHead({ title, text, center }: { title: string; text?: string; center?: boolean }) {
  return (
    <div className={`st-head st-reveal ${center ? 'st-head--center' : ''}`}>
      <h2>
        <Shuffle text={title} />
      </h2>
      {text && <p>{text}</p>}
    </div>
  );
}

/** Ícone de cada cartão da base (mesma chave de MODULES). */
const BASE_ICONS: Record<string, LucideIcon> = {
  pdv: Monitor,
  salao: Armchair,
  caixa: Wallet,
  equipe: Users,
  impressao: Printer,
};

/** Ícone de cada parte da assinatura (o texto vem do `landing` de `plan-modules.ts`). */
const PART_ICONS: Record<PlanModule, LucideIcon> = {
  store: QrCode,
  delivery: Bike,
  channels: Layers,
  kitchen: ChefHat,
  stock: Package,
  finance: PiggyBank,
  reports: ChartColumn,
  reservations: CalendarDays,
  loyalty: Gift,
  fiscal: Receipt,
  whatsapp: MessageCircle,
  ai: Sparkles,
  custom_domain: Globe,
};

/**
 * Movimento próprio de cada ícone (0.357, pedido do David: "cada ícone tenha movimentos
 * específicos de cada um"): o PDV aperta a tecla, a moto anda, a gaveta chacoalha as moedas, o
 * gráfico cresce barra a barra... O nome vira `data-move` e o CSS (`st-m-*` em landing.css) faz o
 * resto, só com transform. Chave nova sem movimento fica parada.
 */
const MOVES: Record<string, string> = {
  pdv: 'tap',
  salao: 'hop',
  caixa: 'coins',
  equipe: 'team',
  impressao: 'print',
  store: 'scan',
  delivery: 'ride',
  channels: 'stack',
  kitchen: 'stir',
  stock: 'drop',
  finance: 'nod',
  reports: 'grow',
  reservations: 'flip',
  loyalty: 'shake',
  fiscal: 'print',
  whatsapp: 'pop',
  ai: 'twinkle',
  custom_domain: 'spin',
};

const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Chama `fn` só enquanto o elemento está na tela (e nunca com "reduzir movimento"). */
function useWhileVisible(
  ref: RefObject<HTMLElement | null>,
  fn: () => () => void,
  deps: unknown[] = [],
) {
  useEffect(() => {
    const el = ref.current;
    if (!el || reducedMotion() || !('IntersectionObserver' in window)) return;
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

/**
 * Tudo o que vem junto: cartões de linha fina com o ícone num palco redondo, cada um com o seu
 * movimento. Com o mouse em cima o ícone se mexe; parado, um de cada vez se mexe sozinho enquanto a
 * grade está na tela (sorteado, nunca o mesmo duas vezes seguidas). Primeiro a base (sempre),
 * depois cada parte ligada no Super Admin › Preço, com o texto dela (`landingModules`).
 */
function Modules({ off }: { off: readonly PlanModule[] }) {
  const ref = useRef<HTMLUListElement>(null);
  const items = [
    ...MODULES.map((m) => ({ ...m, Icon: BASE_ICONS[m.key] ?? Check })),
    ...landingModules(off).map((m) => ({ ...m, Icon: PART_ICONS[m.key] ?? Check })),
  ];
  useWhileVisible(ref, () => {
    let last = -1;
    let t = 0;
    const tick = () => {
      const all = [...(ref.current?.querySelectorAll<HTMLElement>(':scope > li') ?? [])];
      if (all.length > 1) {
        let k = Math.floor(Math.random() * all.length);
        if (k === last) k = (k + 1) % all.length;
        last = k;
        const li = all[k]!;
        li.dataset.play = '';
        window.setTimeout(() => delete li.dataset.play, 1400);
      }
      t = window.setTimeout(tick, 1100);
    };
    t = window.setTimeout(tick, 900);
    return () => window.clearTimeout(t);
  }, [items.length]);
  return (
    <ul className="st-mods st-reveal" ref={ref}>
      {items.map(({ key, title, text, Icon }, i) => (
        <li key={key} data-move={MOVES[key]} style={{ '--k': i } as CSSProperties}>
          <span className="st-mods__ic" aria-hidden>
            <Icon size={26} strokeWidth={1.6} />
          </span>
          <span className="st-mods__tx">
            <h3>{title}</h3>
            <p>{text}</p>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Ícone de cada item de APP_FEATURES (mesma ordem). */
const APP_FEATURE_ICONS = [Layers, CheckCheck, Bike, Store, Wallet];

/** Passo de cada lugar da fila: o de cima acabou de chegar, o de baixo já saiu. */
const QUEUE_STEPS = [
  { label: 'Aceitar', tone: 'new' },
  { label: 'Preparando', tone: 'cook' },
  { label: 'Pronto', tone: 'ready' },
  { label: 'Saiu', tone: 'out' },
] as const;
const QUEUE_EVERY_MS = 2600;

/**
 * Aplicativos de delivery (0.357, pedido do David: "exemplos de pedidos com o ícone de cada
 * integração… divertida e bonita"): os logos dos aplicativos em volta e a fila do Comandou no meio.
 * A cada 2,6 s um aplicativo dá um pulinho e o pedido dele entra no topo da fila; os outros descem um
 * passo (Aceitar → Preparando → Pronto → Saiu) e o mais velho sai por baixo. Cada pedido mora num
 * lugar de altura fixa e só o `--j` muda, então a descida é uma transição de transform. Fora da
 * tela ou com "reduzir movimento", a fila fica parada.
 */
function Apps() {
  const ref = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(QUEUE_STEPS.length - 1);
  useWhileVisible(ref, () => {
    const t = window.setInterval(() => setCount((c) => c + 1), QUEUE_EVERY_MS);
    return () => window.clearInterval(t);
  });
  const order = (i: number): AppOrder => APP_ORDERS[i % APP_ORDERS.length]!;
  const sender = order(count).app;
  // Um a mais do que cabe: o último está saindo (some e desce) antes de ser tirado.
  const slots = Array.from({ length: QUEUE_STEPS.length + 1 }, (_, j) => count - j).filter(
    (i) => i >= 0,
  );
  const total = slots.length ? 120 + count : 0;
  return (
    <div className="st-apps" ref={ref}>
      <ul className="st-apps__logos" aria-label="Aplicativos ligados ao Comandou">
        {DELIVERY_APPS.map((a, k) => (
          <li
            key={a.id}
            data-send={a.id === sender || undefined}
            style={{ '--k': k } as CSSProperties}
            title={a.name}
          >
            <span className="st-apps__logo" key={a.id === sender ? count : 'idle'}>
              <AppLogo channel={a.id} size={52} />
            </span>
            <span className="st-apps__name">{a.name}</span>
          </li>
        ))}
      </ul>
      <div className="st-apps__panel st-reveal" aria-hidden>
        <div className="st-apps__bar">
          <span className="st-apps__bell" key={count}>
            <Bell size={16} strokeWidth={2} />
          </span>
          <strong>Pedidos</strong>
          <span className="st-apps__count">{total} hoje</span>
          <span className="st-live-dot">
            <i /> Ao vivo
          </span>
        </div>
        <ol className="st-apps__queue">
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
                <AppLogo channel={o.app} size={36} />
                <span className="st-apps__who">
                  <strong>
                    #{o.n} <span>· {o.who}</span>
                  </strong>
                  <small>{o.items}</small>
                </span>
                <span className="st-apps__val">
                  <strong>R$ {o.total}</strong>
                  <small>{o.kind}</small>
                </span>
                <span className="st-apps__st" data-tone={step.tone}>
                  {step.label}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
      <ul className="st-apps__list st-reveal">
        {APP_FEATURES.map((f, i) => {
          const Icon = APP_FEATURE_ICONS[i] ?? Check;
          return (
            <li key={f.title} style={{ '--k': i } as CSSProperties}>
              <Icon size={20} strokeWidth={1.7} aria-hidden />
              <div>
                <h3>{f.title}</h3>
                <p>{f.text}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Seções da página no menu de cima e no rodapé. "Preço" é a página /precos (0.357). */
const NAV: [string, string][] = [
  ['#modulos', 'Recursos'],
  ['#aplicativos', 'Aplicativos'],
  ['/precos', 'Preço'],
  ['#perguntas', 'Perguntas'],
];
const SECTIONS = NAV.filter(([h]) => h.startsWith('#'));

/** Preço tem página própria (fora do site em uma página só): troca de endereço de verdade. */
const goPrices = () => window.location.assign('/precos');

/** Botões do menu de cima (0.348, pedido do dono): o JellyRadio do React Bits, com "Início". */
const NAV_JELLY: { value: string; label: string }[] = [
  { value: '#topo', label: 'Início' },
  ...NAV.map(([value, label]) => ({ value, label })),
];

/**
 * O botão escolhido acompanha a seção na tela (a última cujo topo passou de 40% da altura). Depois
 * de um toque, a rolagem suave passa por outras seções: o menu fica no escolhido até ela parar.
 */
function NavJelly() {
  const [at, setAt] = useState('#topo');
  const hold = useRef(0);
  useEffect(() => {
    let idle = 0;
    const read = () => {
      const line = window.innerHeight * 0.4;
      let cur = '#topo';
      for (const [hash] of SECTIONS) {
        const el = document.querySelector(hash);
        if (el && el.getBoundingClientRect().top <= line) cur = hash;
      }
      return cur;
    };
    const on = () => {
      window.clearTimeout(idle);
      if (Date.now() < hold.current) {
        idle = window.setTimeout(() => {
          hold.current = 0;
          setAt(read());
        }, 160);
        return;
      }
      setAt(read());
    };
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => {
      window.clearTimeout(idle);
      window.removeEventListener('scroll', on);
    };
  }, []);
  return (
    <JellyRadio
      className="st-nav__jelly"
      items={NAV_JELLY}
      value={at}
      animateOutside
      ariaLabel="Ir para a seção"
      chipColor="transparent"
      activeColor="var(--cm-gray-900)"
      textColor="var(--cm-text-muted)"
      activeTextColor="var(--cm-on-brand)"
      gap={4}
      swell={0.14}
      barge={4}
      onChange={(to) => {
        if (to === '/precos') return goPrices();
        hold.current = Date.now() + 1500;
        setAt(to);
        scrollToSection(to);
      }}
    />
  );
}

function NavLink({ href, label, onPick }: { href: string; label: string; onPick?: () => void }) {
  return href.startsWith('/') ? (
    <a href={href} onClick={onPick}>
      {label}
    </a>
  ) : (
    <a
      href={href}
      onClick={(e) => {
        e.preventDefault();
        onPick?.();
        scrollToSection(href);
      }}
    >
      {label}
    </a>
  );
}

function Landing() {
  const [config, setConfig] = useState<SiteConfig | null>(null);
  const [plan, setPlan] = useState<PublicPlan | null>(null);
  const [enter, setEnter] = useState(false);
  const [menu, setMenu] = useState(false);
  // Menu solto: depois de rolar um pouco, fica mais compacto e com sombra.
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 24);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  useReveal();
  useSmoothScroll();
  const bar = useReadingBar<HTMLElement>();

  useEffect(() => {
    document.title = 'Comandou · Seu restaurante no ar em minutos';
    document
      .querySelector('meta[name="description"]')
      ?.setAttribute(
        'content',
        'Cardápio online, PDV, salão, cozinha, caixa, delivery, iFood e nota fiscal no mesmo lugar. Crie o seu restaurante em minutos e teste grátis.',
      );
    void loadSiteConfig().then(setConfig);
    fetch('/api/v1/public/plans', { headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { plans: PublicPlan[] } | null) => {
        const list = d?.plans ?? [];
        setPlan(list.find((p) => p.featured) ?? list[0] ?? null);
      })
      .catch(() => undefined);
  }, []);

  const contact = contactHref(config?.salesContact ?? '');
  /**
   * "Testar grátis" (0.357, pedido do David): volta para a barra de criar do topo, com o cursor
   * nela e o contorno acendendo, em vez de abrir a conversa com o campo vazio.
   */
  const toBuilder = () => {
    setMenu(false);
    scrollToSection('#topo');
    askCompose();
  };
  // Só as partes que o Super Admin deixou na assinatura (Super Admin › Preço, quadrados).
  const off = plan ? modulesOffOf(plan) : [];
  // "Ver o sistema": entra na Fumaça de verdade como visitante (sem senha, com travas, 0.357).
  const system = config?.demoSystemUrl ?? null;

  return (
    <div className="st">
      <i className="st-progress" ref={bar} aria-hidden />
      <header className={`st-nav ${scrolled ? 'is-scrolled' : ''} ${menu ? 'is-open' : ''}`}>
        <div className="st-nav__in">
          <a className="st-brand" href="#topo" aria-label="Comandou, início">
            <Mascot size={28} badge />
            <span>Comandou</span>
          </a>
          <nav className="st-nav__links" aria-label="Seções">
            <NavJelly />
          </nav>
          <div className="st-nav__end">
            <Button variant="ghost" className="st-nav__enter" onClick={() => setEnter(true)}>
              Entrar
            </Button>
            {system && (
              <a className="cm-btn cm-btn--secondary st-press st-nav__see" href={system}>
                <Monitor size={16} aria-hidden />
                Ver o sistema
              </a>
            )}
            <CtaButton className="st-nav__cta" onClick={toBuilder}>
              Testar grátis
            </CtaButton>
            <button
              type="button"
              className="st-icon st-nav__menu"
              aria-label={menu ? 'Fechar o menu' : 'Abrir o menu'}
              aria-expanded={menu}
              aria-controls="st-menu"
              onClick={() => setMenu(!menu)}
            >
              {menu ? <X size={20} aria-hidden /> : <Menu size={20} aria-hidden />}
            </button>
          </div>
        </div>
        <nav id="st-menu" className="st-nav__sheet" aria-label="Menu" hidden={!menu}>
          {NAV.map(([href, label]) => (
            <NavLink key={href} href={href} label={label} onPick={() => setMenu(false)} />
          ))}
          {system && <a href={system}>Ver o sistema</a>}
          <button
            type="button"
            onClick={() => {
              setMenu(false);
              setEnter(true);
            }}
          >
            Entrar
          </button>
          <Button size="lg" block className="st-press" onClick={toBuilder}>
            Criar meu restaurante
          </Button>
        </nav>
      </header>

      <main id="topo">
        {/* Topo (0.348, pedido do dono): só a frase de efeito (HeroTitle, 0.348.2: grande, letras
            que sobem, "minutos." com o traço e o ponto ao vivo) e a barra de criar embaixo. */}
        <section className="st-hero">
          <h1 className="st-h1 st-h1--hero">
            <HeroTitle />
          </h1>
          <Builder config={config} />
        </section>

        <section
          className="st-works st-reveal"
          aria-label="Aplicativos que funcionam com o Comandou"
        >
          <p>Recebe os pedidos de</p>
          <ul>
            {DELIVERY_APPS.map((a) => (
              <li key={a.id}>
                <Shuffle text={a.name} mode="sequence" stagger={24} />
              </li>
            ))}
          </ul>
        </section>

        <section className="st-sec" id="modulos">
          <SectionHead
            center
            title="Tudo o que o restaurante usa."
            text="Um preço, um login, um cardápio. Mudou aqui, muda no PDV, no garçom, na loja e no iFood."
          />
          <Modules off={off} />
        </section>

        <section className="st-sec" id="aplicativos" hidden={off.includes('channels')}>
          <SectionHead
            center
            title="Os pedidos dos aplicativos caem aqui."
            text="Ligue a loja do iFood, 99Food, Keeta, Rappi ou aiqfome e pare de pular entre tablets."
          />
          <Apps />
        </section>

        <section className="st-sec" id="perguntas">
          <div className="st-faq-wrap">
            <SectionHead title="Perguntas." text="O que mais perguntam antes de testar." />
            <div className="st-faq st-reveal">
              {SITE_FAQ.map((f) => (
                <details key={f.q}>
                  <summary>
                    {f.q}
                    <i className="st-faq__x" aria-hidden />
                  </summary>
                  <p>{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="st-foot">
        <div className="st-foot__in">
          <div className="st-foot__about">
            <a className="st-brand" href="#topo" aria-label="Comandou, voltar ao início">
              <Mascot size={26} badge />
              <span>Comandou</span>
            </a>
            <p>
              Sistema para restaurante: cardápio online, PDV, salão, cozinha, caixa, entrega e os
              pedidos dos aplicativos no mesmo lugar.
            </p>
          </div>
          <nav className="st-foot__col" aria-label="Produto">
            <h3>Produto</h3>
            <a href="#modulos">Recursos</a>
            <a href="#aplicativos">Aplicativos</a>
            {system && <a href={system}>Ver o sistema</a>}
            <a href="/precos">Preço</a>
          </nav>
          <nav className="st-foot__col" aria-label="Ajuda">
            <h3>Ajuda</h3>
            <a href="#perguntas">Perguntas</a>
            {contact && (
              <a href={contact} target="_blank" rel="noreferrer">
                Falar com a gente
              </a>
            )}
            {config?.demoUrl && <a href={config.demoUrl}>Cardápio da Fumaça no ar</a>}
            <button type="button" onClick={() => setEnter(true)}>
              Entrar no meu restaurante
            </button>
          </nav>
        </div>
        <div className="st-foot__base">
          <small>© {new Date().getFullYear()} Comandou</small>
          <SiteLink to="/privacidade" className="st-foot__legal">
            Política de privacidade
          </SiteLink>
          <small>Feito no Brasil, para quem vive de balcão.</small>
        </div>
      </footer>

      <EnterModal open={enter} onClose={() => setEnter(false)} />
    </div>
  );
}
