import { ArrowRight, Menu, Monitor, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { applyTheme, Button, Mascot, Modal, type ButtonProps } from '../design-system';
import { lazyPage } from '../lib/lazy-page';
import { contactHref, type PublicPlan } from '../pages/pricing/pricing-data';
import { modulesOffOf } from '@comandou/shared';
import { askCompose, Builder } from './Builder';
import { handOff } from './create/handoff';
import { PrivacyPage } from './PrivacyPage';
import { goTo, HeroTitle, SiteLink, useSitePath } from './fx';
import { loadSiteConfig, type SiteConfig } from './host';
import { scrollToSection, useReadingBar, useSmoothScroll } from './motion';
import JellyRadio from './JellyRadio';
import {
  AppsQueue,
  Bento,
  Devices,
  Facts,
  Faq,
  FinalCta,
  Head,
  HeroBadge,
  HeroTicks,
  LogoLoop,
  MobileCta,
  Showcase,
  Social,
  Wordmark,
} from './LandingParts';
import '@fontsource/instrument-serif/latin-400-italic.css';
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
 * Site público do Comandou (comandou.com): a landing (refeita na 0.367, peças em LandingParts.tsx),
 * a conversa de criar (/criar), a lanchonete de demonstração (/demo) e a política de privacidade.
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
            placeholder="seurestaurante"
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

/** Seções da página no menu de cima e no rodapé. "Preço" é a página /precos (0.357). */
const NAV: [string, string][] = [
  ['#modulos', 'Recursos'],
  ['#telas', 'Telas'],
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

/**
 * A landing (0.367, refeita a pedido do David a partir do mockup aprovado no canvas): menu em
 * pílula, topo com o selo, a frase, a barra de criar e a vitrine (notebook com o PDV e dois
 * celulares), faixa dos aplicativos, fatos, recursos em bento, telas, a fila dos aplicativos, o
 * cardápio social, perguntas, a chamada final laranja e o rodapé com a marca grande. O preço fica
 * só na página /precos (pedido do David), que lê o valor da API.
 */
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
  /** Chamada final: com o link escrito, vai direto para a conversa de criar; vazio, para a barra. */
  const sendFinal = (text: string) => {
    if (!text || (config && !config.signup)) return toBuilder();
    handOff({ text, files: [] });
    goTo('/criar');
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
            <CtaButton className="st-nav__cta st-shine" onClick={toBuilder}>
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
          <div className="st-nav__sheet-row">
            <button
              type="button"
              className="cm-btn cm-btn--secondary cm-btn--lg"
              onClick={() => {
                setMenu(false);
                setEnter(true);
              }}
            >
              Entrar
            </button>
            {system && (
              <a className="cm-btn cm-btn--secondary cm-btn--lg" href={system}>
                Ver o sistema
              </a>
            )}
          </div>
          <Button size="lg" block className="st-press" onClick={toBuilder}>
            Criar meu restaurante
          </Button>
        </nav>
      </header>

      <main id="topo">
        {/* Topo: selo, a frase (HeroTitle), a frase de apoio, a barra de criar e a vitrine. */}
        <section className="st-hero">
          <span className="st-hero__dots" aria-hidden />
          {config?.ai && <HeroBadge onPick={toBuilder} />}
          <h1 className="st-h1 st-h1--hero">
            <HeroTitle />
          </h1>
          <p className="st-hero__sub">
            Cardápio online, PDV, salão, cozinha, caixa e os pedidos do iFood num lugar só. Mande o
            cardápio do jeito que ele estiver e confira tudo antes de abrir.
          </p>
          <Builder config={config} />
          <HeroTicks />
          <Showcase off={off} />
        </section>

        {!off.includes('channels') && <LogoLoop />}
        <Facts off={off} />

        <section className="st-sec" id="modulos" aria-labelledby="modulos-titulo">
          <Head
            id="modulos-titulo"
            title="Tudo o que o restaurante usa,"
            accent="num lugar só."
            text="Um preço, um login, um cardápio. Mudou aqui, muda no PDV, no garçom, na loja e no iFood."
          />
          <Bento off={off} />
        </section>

        <section className="st-sec" id="telas" aria-labelledby="telas-titulo">
          <Head
            id="telas-titulo"
            center
            title="Feito para cada tela"
            accent="do seu balcão."
            text="Instala como app no computador, no tablet e no celular. Cada um com o jeito certo de usar."
          />
          <Devices />
        </section>

        {!off.includes('channels') && (
          <section className="st-sec" id="aplicativos" aria-labelledby="aplicativos-titulo">
            <AppsQueue />
          </section>
        )}

        {!off.includes('store') && (
          <section className="st-sec" aria-label="Cardápio social">
            <Social />
          </section>
        )}

        <section className="st-sec" id="perguntas" aria-labelledby="perguntas-titulo">
          <div className="st-faq2">
            <div className="st-h st-reveal">
              <h2 id="perguntas-titulo">Perguntas</h2>
              <p>O que mais perguntam antes de testar.</p>
            </div>
            <Faq />
          </div>
        </section>

        <section className="st-sec" aria-label="Comece agora">
          <FinalCta onSend={sendFinal} />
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
            <a href="#telas">Telas</a>
            {!off.includes('channels') && <a href="#aplicativos">Aplicativos</a>}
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
          <nav className="st-foot__col" aria-label="Legal">
            <h3>Legal</h3>
            <SiteLink to="/privacidade">Política de privacidade</SiteLink>
          </nav>
        </div>
        <div className="st-foot__base">
          <small>© {new Date().getFullYear()} Comandou</small>
          <small>Feito no Brasil, para quem vive de balcão.</small>
        </div>
        <Wordmark />
      </footer>

      <MobileCta system={system} onStart={toBuilder} />
      <EnterModal open={enter} onClose={() => setEnter(false)} />
    </div>
  );
}
