import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  PanelLeft,
  PanelLeftClose,
  PanelLeftDashed,
  Plus,
  X,
} from 'lucide-react';
import {
  CSSProperties,
  RefObject,
  ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { matchPath, NavLink, useLocation, useNavigate } from 'react-router';
import { useBackCloses } from './back-closes';
import { useDevice } from './devices';
import { useGlider } from './glider';
import { useScreenStack } from './screen-stack';
import { canAnimate, useLiquidDialog } from './liquid';
import { fitRail, trailFit } from './rail-fit';
import { RailSub } from './rail-branches';
import { inViewTransition } from './transition';
import { navFx } from './nav-fx';
import './app-frame.css';
import { haptic } from '../lib/haptics';

/**
 * Moldura padrão de todos os apps do Comandou (restaurante e painel admin):
 *
 * - Computador/tablet: barra lateral e topo formam uma peça só; o conteúdo fica num painel com o
 *   canto arredondado. A barra tem três jeitos (`RailMode`): cada clique no botão do topo dela (ao
 *   lado do nome; fechada, ele aparece no lugar da logo ao encostar o mouse) passa para o próximo,
 *   sem janela, e o ícone dele mostra o jeito atual: aberta (ícone + nome, grupos que abrem embaixo; o conteúdo encolhe junto),
 *   recolhida que abre ao encostar o mouse (por cima do conteúdo, fecha ao sair) e fechada (só os
 *   ícones, o mouse não abre; grupo abre o submenu ao lado).
 * - Celular/PWA: barra de abas embaixo com alvos grandes. A última aba ("Mais") abre uma tela
 *   própria (/mais) com o cartão da conta no topo e as outras telas em grupos de blocos; o
 *   submenu de uma aba sobe de baixo numa folha (Sheet) que fecha arrastando para baixo.
 */

/** Endereço da tela "Mais" do celular (a última aba). */
export const FRAME_MENU_PATH = '/mais';

/** Conta de quem está usando: cartão no topo da tela "Mais" e o grupo "Conta" no fim dela. */
export interface FrameAccount {
  name: string;
  /** Linha embaixo do nome (e-mail). */
  sub?: string;
  initials: string;
  /** Foto do perfil (URL); sem foto ou se não carregar, ficam as iniciais. */
  photo?: string | null;
  /** Papel em destaque no cartão (ex.: Dono). */
  role?: string;
  /** Linha final do cartão (ex.: nome do restaurante). */
  note?: string;
  /** Ações da conta, em blocos. `danger` vira o botão largo do fim da tela (ex.: Sair). */
  actions: { key: string; label: string; icon: ReactNode; onClick: () => void; danger?: boolean }[];
  /** Texto miúdo no pé da tela (ex.: versão do app). */
  footnote?: ReactNode;
  /** Tela da conta: o cartão do topo da tela "Mais" vira link para ela. */
  to?: string;
}
export interface FrameLink {
  to: string;
  label: string;
  icon: ReactNode;
  end?: boolean;
  /** Outro endereço que também acende o link (ex.: o cadastro do item acende "Itens"). */
  also?: string | string[];
  badge?: ReactNode;
  /** Linha curta embaixo do nome no bloco da tela Menu (ex.: "NFC-e e NF-e"). */
  hint?: string;
  /** Situação da área agora, no lugar do `hint` (ex.: "3 a fazer", "Aberto", "2 acabando"). */
  status?: AreaStatus;
}
/** Situação de uma área no bloco da tela Menu, com bolinha de cor quando pede atenção. */
export interface AreaStatus {
  text: string;
  tone?: 'ok' | 'warn' | 'bad';
}
export interface FrameItem {
  key: string;
  label: string;
  /** Rótulo curto embaixo do ícone (o nome completo fica para leitores de tela). */
  short?: string;
  icon: ReactNode;
  /** Link direto. Sem `to`, o item abre o submenu (`children`) ou o painel (`panel`). */
  to?: string;
  end?: boolean;
  /** Outro endereço que também acende o item (ex.: /pdv acende "PDV" quando ele mora em /). */
  also?: string | string[];
  /** Bolinha de aviso no ícone. */
  dot?: boolean;
  /** Número de avisos (ex.: conversas com mensagem nova): na frente do nome no menu largo, no
   * ícone no menu estreito e nas abas. Troca a bolinha. */
  count?: number;
  children?: FrameLink[];
  /** Telas que moram dentro da tela do item (ex.: Assinatura e Ajustes, abertas pela Conta):
   * acendem o item e dão o nome no topo, sem virar submenu. */
  pages?: FrameLink[];
  /** Conteúdo livre do submenu (ex.: conta do usuário). */
  panel?: ReactNode;
  /** Ação simples (ex.: instalar). */
  onClick?: () => void;
  /** Seção do menu largo (ex.: Operação). Um título aparece onde a seção muda; no menu estreito,
   * um fio curto. */
  section?: string;
  /** Menu largo: troca o rótulo por nome + linha miúda (ex.: a conta mostra quem está usando). */
  profile?: { name: string; detail?: string };
  /** Linha curta embaixo do nome no bloco da tela Menu. */
  hint?: string;
  /** Situação da área agora (no lugar do `hint`). */
  status?: AreaStatus;
  /** Grupo de telas (Gestão, Sistema): na tela Menu vira uma seção com as telas em blocos. */
  group?: boolean;
}

/**
 * Jeito da barra lateral no computador: `aberto` (fixa, ícone + nome), `mouse` (só ícones; encostar
 * o mouse abre por cima do conteúdo) ou `fechado` (só ícones, sempre: o mouse não abre).
 */
export type RailMode = 'aberto' | 'mouse' | 'fechado';
const RAIL_MODES: { mode: RailMode; label: string; hint: string; icon: ReactNode }[] = [
  { mode: 'aberto', label: 'Aberto', hint: 'Ícones e nomes sempre à vista', icon: <PanelLeft /> },
  {
    mode: 'mouse',
    label: 'Abre com o mouse',
    hint: 'Só ícones; encostar o mouse abre',
    icon: <PanelLeftDashed />,
  },
  { mode: 'fechado', label: 'Fechado', hint: 'Só ícones, sempre', icon: <PanelLeftClose /> },
];
const MODE_KEY = 'cm-rail-mode';
/** Chave antiga (aberto/recolhido): quem tinha recolhido entra no "abre com o mouse". */
const WIDE_KEY = 'cm-rail-wide';
const badgeText = (n: number) => (n > 99 ? '99+' : String(n));
/** Menu aberto é o padrão; a escolha fica guardada neste navegador. */
function readRailMode(): RailMode {
  try {
    const m = localStorage.getItem(MODE_KEY);
    if (m === 'aberto' || m === 'mouse' || m === 'fechado') return m;
    return localStorage.getItem(WIDE_KEY) === '0' ? 'mouse' : 'aberto';
  } catch {
    return 'aberto';
  }
}

function isOn(pathname: string, to: string, end?: boolean) {
  return !!matchPath({ path: to, end: end ?? to === '/' }, pathname);
}
const alsoList = (also?: string | string[]) => (also ? (Array.isArray(also) ? also : [also]) : []);
const alsoOn = (pathname: string, also?: string | string[]) =>
  alsoList(also).some((a) => isOn(pathname, a, true));
function itemActive(pathname: string, it: FrameItem) {
  if (it.to)
    return (
      isOn(pathname, it.to, it.end) ||
      alsoOn(pathname, it.also) ||
      !!it.pages?.some((p) => linkOn(pathname, p))
    );
  return !!it.children?.some((c) => linkOn(pathname, c));
}
function linkOn(pathname: string, l: FrameLink) {
  return isOn(pathname, l.to, l.end) || alsoOn(pathname, l.also);
}

export function AppFrame({
  brand,
  brandCompact,
  items,
  footer = [],
  top,
  tabs,
  banners,
  children,
  contentKey,
  className = '',
  showWhere = true,
  moreActions = [],
  moreActionsTitle = 'Atalhos',
  linksTitle = 'Telas',
  menuBySection = false,
  account,
  sell,
  trail,
  menuLabel = 'Mais',
  onTabHold,
  menuAreas,
}: {
  /**
   * Vender (redesenho de 30/11): no celular, o botão laranja no meio das abas; no tablet, o botão
   * laranja no alto do trilho. Abre a nova venda por cima de qualquer tela. Sem ele (quem não
   * vende), as abas ficam como antes.
   */
  sell?: { label: string; onClick: () => void };
  /** Tablet: chaves dos itens do trilho de 88 px (o resto mora na tela do Menu). */
  trail?: string[];
  /** Nome da última aba (a tela /mais). */
  menuLabel?: string;
  /** Segurar uma aba que a pessoa pode trocar (as do meio): abre a escolha de outra. */
  onTabHold?: (key: string) => void;
  /** Tela Menu em áreas (app da equipe): "Suas abas" e o Trocar. */
  menuAreas?: { tabs: string; onChangeTabs?: () => void };
  /** Topo da barra lateral (logo). */
  brand: ReactNode;
  /** Logo pequeno do topo no celular. */
  brandCompact?: ReactNode;
  items: FrameItem[];
  /** Itens presos no pé da barra (novidades, conta…). */
  footer?: FrameItem[];
  /** Conteúdo do topo (título, busca, ações). */
  top: ReactNode;
  /** Chaves dos itens que aparecem como abas no celular (até 4; o resto vai em "Mais"). */
  tabs: string[];
  banners?: ReactNode;
  children: ReactNode;
  /** Muda a cada tela, para reiniciar a animação de entrada e voltar ao topo. */
  contentKey?: string;
  className?: string;
  /** No celular, mostra no topo o nome da tela atual (o painel admin já tem título próprio). */
  showWhere?: boolean;
  /** Atalhos no topo da tela "Mais" do celular, logo abaixo da conta (ex.: Conversas da equipe). */
  moreActions?: {
    key: string;
    label: string;
    icon: ReactNode;
    badge?: number;
    onClick: () => void;
  }[];
  /** Título do grupo dos atalhos (`moreActions`) na tela "Mais". */
  moreActionsTitle?: string;
  /** Título do grupo das telas soltas (sem submenu) que não viraram aba, na tela "Mais". */
  linksTitle?: string;
  /** Na tela "Mais", separa as telas soltas pela `section` de cada item (um grupo por seção, na
   * ordem do menu); sem seção, ficam em `linksTitle`. */
  menuBySection?: boolean;
  /** Conta de quem está usando, para o topo da tela "Mais" (no computador segue o `panel`). */
  account?: FrameAccount;
}) {
  const { pathname } = useLocation();
  const [sheet, setSheet] = useState<string | null>(null);
  // Aba tocada no celular: acende na hora. A troca de tela roda numa transição do React
  // (a tela velha fica até a nova montar) e, sem isto, o toque parecia travado.
  const [pressed, setPressed] = useState<string | null>(null);
  useEffect(() => setPressed(null), [pathname]);
  useEffect(() => {
    // Navegação barrada (ex.: confirmação de sair sem salvar): a aba volta a ser a da rota.
    if (!pressed) return;
    const t = window.setTimeout(() => setPressed(null), 2500);
    return () => window.clearTimeout(t);
  }, [pressed]);
  // Computador: menu largo (ícone + nome, grupos que abrem embaixo) ou estreito (só ícones, com o
  // submenu ao lado), em três jeitos (`RailMode`). A escolha fica guardada neste navegador.
  const [mode, setModeState] = useState<RailMode>(readRailMode);
  const wide = mode === 'aberto';
  /** Recolhida que abre ao encostar o mouse (no `fechado`, o mouse não abre). */
  const hoverOpens = mode === 'mouse';
  const modeIdx = Math.max(
    0,
    RAIL_MODES.findIndex((o) => o.mode === mode),
  );
  const modeInfo = RAIL_MODES[modeIdx];
  /** Próximo jeito no clique: aberto → abre com o mouse → fechado → aberto. */
  const nextMode = RAIL_MODES[(modeIdx + 1) % RAIL_MODES.length];
  // O ícone só gira depois de um clique (abrir a tela não anima).
  const [modeSpun, setModeSpun] = useState(false);
  // Recolhido: encostar o mouse abre a barra por cima do conteúdo (sem empurrar a tela) e sair
  // fecha. Pequena espera nas duas pontas para não piscar ao passar o mouse de raspão.
  const [peek, setPeek] = useState(false);
  const hover = useRef(false);
  const peekTimer = useRef<number | undefined>(undefined);
  const schedulePeek = (v: boolean, ms: number) => {
    window.clearTimeout(peekTimer.current);
    peekTimer.current = window.setTimeout(() => setPeek(v), ms);
  };
  useEffect(() => () => window.clearTimeout(peekTimer.current), []);
  // Com a moldura na tela, quem rola é o painel dela (não a página): base.css deixa a página
  // sem elástico e o painel estica sozinho nas pontas.
  useEffect(() => {
    const html = document.documentElement;
    html.classList.add('cm-framed');
    return () => html.classList.remove('cm-framed');
  }, []);
  /** Barra aberta na tela: fixa (`wide`) ou espiando (`peek`). */
  const expanded = wide || peek;
  // Menu largo: o grupo aberto (um por vez). Começa no grupo da tela atual.
  const groupOf = (path: string) =>
    items.find((i) => i.children?.some((c) => linkOn(path, c)))?.key ?? null;
  const [group, setGroup] = useState<string | null>(() => groupOf(pathname));
  // Item do submenu aberto na barra lateral; `closing` mantém o painel na tela durante a saída.
  const [fly, setFly] = useState<{ key: string; closing: boolean } | null>(null);
  const open = fly && !fly.closing ? fly.key : null;
  const setOpen = (key: string | null) =>
    setFly((f) => (key ? { key, closing: false } : f ? { ...f, closing: true } : null));
  const setMode = (m: RailMode) => {
    setOpen(null);
    window.clearTimeout(peekTimer.current);
    setPeek(false);
    setModeState(m);
    setModeSpun(true);
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {
      /* navegador sem armazenamento: vale só nesta aba */
    }
  };
  // `right`: borda da barra no clique. Aberta (ex.: Conta do painel), o submenu sai dela.
  const [anchor, setAnchor] = useState({ top: 0, bottom: 0, right: 0 });
  const railEl = useRef<HTMLElement>(null);
  // Rolagem da barra quando o submenu abriu: o aviso de rolagem chega um quadro depois, então
  // um botão trazido à vista no próprio clique não pode fechar o submenu que acabou de abrir.
  const flyScroll = useRef(0);
  const flyRef = useRef<HTMLDivElement>(null);
  const [flyTop, setFlyTop] = useState<number | null>(null);
  const [flySlide, setFlySlide] = useState(false);
  const rail = { ref: useRef<HTMLDivElement>(null) };
  // Barra fechada (só ícones) com mouse: o nome do item numa etiqueta ao lado, que aparece aos
  // poucos e corre de um item para o outro (nav-fx.css). Fica montada para sumir aos poucos.
  const [tip, setTip] = useState<{
    label: string;
    count?: number;
    y: number;
    x: number;
    on: boolean;
    fresh: boolean;
  } | null>(null);
  const hideTip = () => setTip((t) => (t?.on ? { ...t, on: false } : t));
  const showTip = (target: EventTarget | null) => {
    const el = target instanceof Element ? target.closest<HTMLElement>('.cm-rail__item') : null;
    const it = el && all.find((i) => i.key === el.dataset.tourKey);
    if (!el || !it || it.profile) return hideTip();
    const r = el.getBoundingClientRect();
    const x = (railEl.current?.getBoundingClientRect().right ?? r.right) + 8;
    setTip((t) => ({
      label: it.label,
      count: it.count || undefined,
      y: r.top + r.height / 2,
      x,
      on: true,
      fresh: !t?.on,
    }));
  };
  const tabbar = useGlider<HTMLElement>({
    // A pílula fica só atrás do ícone (redesenho de 30/11), não na aba inteira.
    selector: '.cm-tabbar__item.is-active .cm-tabbar__icon',
  });
  const panel = useRef<HTMLDivElement>(null);
  const all = [...items, ...footer];
  useTableLabels(panel);
  // Celular: a última aba ("Mais") é uma tela, com a conta no topo e as outras telas em blocos.
  const onMenu = pathname === FRAME_MENU_PATH;
  const where = onMenu
    ? { label: menuLabel, icon: <MoreIcon />, order: -1 }
    : currentScreen(pathname, all);
  // Tela desenhada dentro de uma troca com foto (transition.ts): a entrada própria fica de fora.
  const vtFor = useRef({ key: contentKey, vt: false });
  if (vtFor.current.key !== contentKey) vtFor.current = { key: contentKey, vt: inViewTransition() };
  // Celular: tela que não está nas abas de baixo (aberta pelo "Mais") ganha a seta de voltar no topo.
  const navigate = useNavigate();
  const device = useDevice();
  // Trilho do tablet: `trail` vem em ordem de preferência; entram as que cabem na altura da tela
  // e aparecem na ordem do menu do notebook. O resto mora no Menu.
  const [frameH, setFrameH] = useState(() =>
    typeof window === 'undefined' ? 900 : window.innerHeight,
  );
  const hasTrail = !!trail;
  useEffect(() => {
    if (!hasTrail) return;
    const on = () => setFrameH(window.innerHeight);
    on();
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, [hasTrail]);
  const trailPick = trail?.slice(0, trailFit(frameH));
  const trailKeys = trailPick && all.filter((i) => trailPick.includes(i.key)).map((i) => i.key);
  // No tablet, o que fica à vista é o trilho; no celular, as abas de baixo.
  const shown = device === 'tablet' && trailKeys ? trailKeys : tabs;
  const isTabPath = (p: string) =>
    p === FRAME_MENU_PATH || all.some((i) => shown.includes(i.key) && itemActive(p, i));
  const onTabScreen = all.some((i) => shown.includes(i.key) && itemActive(pathname, i));
  const onTab = onMenu || onTabScreen;
  // Posição da aba acesa no menu de baixo (da esquerda para a direita): as telas abertas pelo
  // Menu acendem o Menu, que é a última. Diz para que lado a troca de aba joga a tela.
  const tabSlotOf = (p: string) => {
    const i = tabs.findIndex((k) => {
      const it = all.find((x) => x.key === k);
      return !!it && itemActive(p, it);
    });
    return i >= 0 ? i : tabs.length;
  };
  const goBack = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate(FRAME_MENU_PATH);
  };
  const frameEl = useRef<HTMLDivElement>(null);
  // Telas de dentro entram da direita e voltam pela direita (só no celular); a rolagem de cada
  // tela fica guardada em todos os tamanhos (screen-stack.ts).
  useScreenStack({
    frame: frameEl,
    panel,
    enabled: device === 'phone',
    isInner: (p) => !isTabPath(p),
    tabSlot: (p) => tabSlotOf(p),
    pathname,
    onBack: goBack,
  });
  const [scrolled, setScrolled] = useState(false);

  // Trocou de tela: fecha menus. A rolagem (topo na ida, a guardada na volta) é da pilha de telas
  // (useScreenStack), antes de pintar: com useEffect a tela nova aparecia na altura em que a
  // anterior estava rolada e depois pulava.
  useLayoutEffect(() => {
    setFly(null);
    setFlyTop(null);
    setFlySlide(false);
    setSheet(null);
    const g = groupOf(pathname);
    if (g) setGroup(g);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // Barra lateral: o panda e a conta ficam presos; só os itens do meio rolam (tela baixa).
  // Marca as bordas que ainda têm item escondido, para o CSS esmaecer e mostrar que dá para rolar.
  const itemCount = items.length;
  useEffect(() => {
    const nav = rail.ref.current;
    if (!nav) return;
    const edges = () => {
      const max = nav.scrollHeight - nav.clientHeight;
      nav.toggleAttribute('data-more-up', nav.scrollTop > 1);
      nav.toggleAttribute('data-more-down', nav.scrollTop < max - 1);
    };
    edges();
    nav.addEventListener('scroll', edges, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(edges) : null;
    if (ro) {
      ro.observe(nav);
      for (const c of nav.children) ro.observe(c);
    }
    return () => {
      nav.removeEventListener('scroll', edges);
      ro?.disconnect();
    };
  }, [itemCount]);

  // Grupo aberto que não cabe: aperta as linhas até todos os tópicos caberem (rail-fit.ts). Mede
  // antes de pintar (o grupo ainda está abrindo, a conta usa a altura final) e de novo quando a
  // janela muda de tamanho. Se nem apertando couber, traz o grupo aberto inteiro à vista.
  useLayoutEffect(() => {
    const aside = railEl.current;
    fitRail(aside, expanded);
    const onResize = () => fitRail(railEl.current, expanded);
    window.addEventListener('resize', onResize);
    const nav = rail.ref.current;
    const settle = (e: TransitionEvent) => {
      if (e.propertyName !== 'grid-template-rows' || !nav) return;
      fitRail(railEl.current, expanded);
      const opened = nav.querySelector<HTMLElement>('.cm-rail__group[data-open]');
      if (opened && nav.scrollHeight > nav.clientHeight + 1)
        opened.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };
    nav?.addEventListener('transitionend', settle);
    return () => {
      window.removeEventListener('resize', onResize);
      nav?.removeEventListener('transitionend', settle);
    };
  }, [group, expanded, itemCount]);

  // Tela atual escondida na parte que rola (ex.: abriu direto em Auditoria): traz o item à vista.
  const railShown = useRef(false);
  useLayoutEffect(() => {
    const nav = rail.ref.current;
    const el = nav?.querySelector<HTMLElement>('.cm-rail__item.is-active');
    if (!nav || !el) return;
    const pad = 12;
    const elTop = el.offsetTop;
    const elBottom = elTop + el.offsetHeight;
    let to: number | null = null;
    if (elTop < nav.scrollTop) to = Math.max(0, elTop - pad);
    else if (elBottom > nav.scrollTop + nav.clientHeight) to = elBottom - nav.clientHeight + pad;
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (to !== null)
      nav.scrollTo({ top: to, behavior: railShown.current && !calm ? 'smooth' : 'auto' });
    railShown.current = true;
  }, [pathname]);

  // Barra espiando com o foco ou o toque indo para fora dela (Tab, Esc de uma janela, clique no
  // conteúdo): recolhe. O mouse em cima segura aberta.
  useEffect(() => {
    if (!peek || wide) return;
    const away = (e: Event) => {
      const t = e.target as Node | null;
      if (
        hover.current ||
        railEl.current?.contains(t) ||
        (t as HTMLElement)?.closest?.('.cm-flyout')
      )
        return;
      schedulePeek(false, 0);
    };
    document.addEventListener('focusin', away);
    document.addEventListener('pointerdown', away);
    return () => {
      document.removeEventListener('focusin', away);
      document.removeEventListener('pointerdown', away);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peek, wide]);

  // Submenu ao lado fechou com o mouse já fora da barra: a barra que espiava recolhe.
  useEffect(() => {
    if (!open && peek && !hover.current) schedulePeek(false, 160);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null);
    // Clique em outro item da barra troca o painel (o clique cuida disso); fora dela, fecha.
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (!t.closest('.cm-flyout') && !t.closest('[data-rail-key]')) setOpen(null);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  const railItem = (it: FrameItem) => {
    const active = itemActive(pathname, it) || open === it.key;
    // Fechada, o nome nunca aparece na barra: sai na etiqueta ao lado (`.cm-railtip`).
    const body = (
      <>
        <span className="cm-rail__icon">
          {it.icon}
          {it.count ? (
            <span className="cm-rail__badge" aria-hidden>
              {badgeText(it.count)}
            </span>
          ) : (
            it.dot && <span className="cm-rail__dot" aria-hidden />
          )}
        </span>
        {/* Rótulo sempre no lugar: recolher só o esconde (some aos poucos), sem pular a linha. */}
        {it.profile ? (
          <span className="cm-rail__label cm-rail__profile">
            <span className="cm-rail__profile-name">{it.profile.name}</span>
            {it.profile.detail && (
              <span className="cm-rail__profile-detail">{it.profile.detail}</span>
            )}
          </span>
        ) : it.short ? (
          <>
            <span className="cm-rail__label cm-rail__label--full">{it.label}</span>
            {/* Barra estreita do iPad: o nome curto cabe inteiro, sem reticências (0.326.1). */}
            <span className="cm-rail__label cm-rail__label--short" aria-hidden>
              {it.short}
            </span>
          </>
        ) : (
          <span className="cm-rail__label">{it.label}</span>
        )}
        {!!it.count && (
          <span className="cm-rail__count" aria-hidden>
            {badgeText(it.count)}
          </span>
        )}
        {!!it.count && <span className="cm-sr-only">, {it.count} novas</span>}
      </>
    );
    if (it.to)
      return (
        <NavLink
          key={it.key}
          to={it.to}
          end={it.end ?? it.to === '/'}
          aria-label={it.label}
          data-tour-key={it.key}
          className={`cm-rail__item ${active ? 'is-active' : ''}`}
        >
          {body}
        </NavLink>
      );
    if (it.children) {
      // Grupo: com a barra aberta, os subitens descem logo abaixo (abrindo e fechando aos poucos).
      // Recolhida, o mesmo botão abre o submenu ao lado; com mouse, abre a barra direto no grupo.
      const show = expanded && group === it.key;
      const children = it.children;
      return (
        <div key={it.key} className="cm-rail__group" data-open={show || undefined}>
          <button
            type="button"
            data-rail-key={expanded ? undefined : it.key}
            data-tour-key={it.key}
            className={`cm-rail__item ${active && !show ? 'is-active' : ''}`}
            aria-expanded={expanded ? show : open === it.key}
            aria-haspopup={expanded ? undefined : 'menu'}
            onClick={(e) => {
              if (expanded) return setGroup(show ? null : it.key);
              // Abre com o mouse: o clique abre a barra já no grupo. Fechada (ou sem mouse): o
              // submenu sai ao lado, com a barra parada.
              if (hoverOpens && window.matchMedia?.('(hover: hover)').matches) {
                window.clearTimeout(peekTimer.current);
                setGroup(it.key);
                return setPeek(true);
              }
              const r = e.currentTarget.getBoundingClientRect();
              setAnchor({
                top: r.top,
                bottom: r.bottom,
                right: railEl.current?.getBoundingClientRect().right ?? 0,
              });
              flyScroll.current = rail.ref.current?.scrollTop ?? 0;
              setOpen(open === it.key ? null : it.key);
            }}
          >
            {body}
            <ChevronDown className="cm-rail__chev" size={16} aria-hidden />
          </button>
          <div className="cm-rail__subwrap" data-show={show || undefined} inert={!show}>
            <div className="cm-rail__subclip">
              <RailSub
                label={it.label}
                show={show}
                active={children.findIndex((c) => linkOn(pathname, c))}
              >
                {children.map((c) => (
                  <NavLink
                    key={c.to}
                    to={c.to}
                    end={c.end ?? c.to === '/'}
                    className={`cm-rail__subitem ${linkOn(pathname, c) ? 'is-active' : ''}`}
                  >
                    <span>{c.label}</span>
                    {c.badge}
                  </NavLink>
                ))}
              </RailSub>
            </div>
          </div>
        </div>
      );
    }
    const hasMenu = !!(it.children || it.panel);
    return (
      <button
        key={it.key}
        type="button"
        data-rail-key={it.key}
        data-tour-key={it.key}
        aria-label={it.profile ? it.label : undefined}
        className={`cm-rail__item ${active ? 'is-active' : ''}`}
        aria-expanded={hasMenu ? open === it.key : undefined}
        aria-haspopup={hasMenu ? 'menu' : undefined}
        onClick={(e) => {
          if (!hasMenu) return it.onClick?.();
          const r = e.currentTarget.getBoundingClientRect();
          setAnchor({
            top: r.top,
            bottom: r.bottom,
            right: railEl.current?.getBoundingClientRect().right ?? 0,
          });
          flyScroll.current = rail.ref.current?.scrollTop ?? 0;
          setOpen(open === it.key ? null : it.key);
        }}
      >
        {body}
        {it.profile && <ChevronsUpDown className="cm-rail__chev" size={15} aria-hidden />}
      </button>
    );
  };

  const flyItem = fly ? all.find((i) => i.key === fly.key) : undefined;

  // Painel ao lado do botão: começa na altura dele; se não couber embaixo (ex.: Conta, no pé
  // da barra), termina na altura do botão, subindo a partir dele.
  useLayoutEffect(() => {
    const el = flyRef.current;
    if (!el || !fly || fly.closing) return;
    const h = el.offsetHeight;
    const max = window.innerHeight - h - 12;
    const top = anchor.top - 8 <= max ? anchor.top - 8 : anchor.bottom + 8 - h;
    setFlyTop(Math.max(12, Math.min(top, max)));
    // Só depois de aparecer no lugar certo o painel passa a deslizar entre os botões.
    const raf = requestAnimationFrame(() => setFlySlide(true));
    return () => cancelAnimationFrame(raf);
  }, [fly, anchor]);
  const sheetItem = sheet ? all.find((i) => i.key === sheet) : null;

  return (
    <div
      ref={frameEl}
      className={`cm-frame ${className}`}
      data-inner={!onTab || undefined}
      data-trail={trail ? '' : undefined}
      data-rail={expanded ? 'wide' : 'narrow'}
      data-rail-mode={mode}
      data-pinned={wide || undefined}
      data-peek={(peek && !wide) || undefined}
    >
      <aside
        className="cm-rail"
        aria-label="Navegação principal"
        ref={railEl}
        onPointerEnter={(e) => {
          if (e.pointerType !== 'mouse') return;
          hover.current = true;
          if (hoverOpens) schedulePeek(true, peek ? 0 : 90);
        }}
        onPointerOver={(e) => {
          navFx.onPointerOver(e);
          if (e.pointerType === 'mouse' && mode === 'fechado' && !expanded && !open)
            showTip(e.target);
        }}
        onPointerDown={(e) => {
          navFx.onPointerDown(e);
          hideTip();
        }}
        onPointerLeave={(e) => {
          if (e.pointerType !== 'mouse') return;
          hover.current = false;
          hideTip();
          // Com o submenu ao lado aberto, a barra espera ele fechar.
          if (!wide && !open) schedulePeek(false, 160);
        }}
      >
        <div className="cm-rail__brand">
          {brand}
          {/* Jeito do menu: cada clique passa para o próximo, sem janela (pedido do David); só o
              ícone gira no lugar e passa a mostrar o jeito novo. */}
          <button
            type="button"
            className="cm-rail__toggle"
            aria-label={`Menu lateral: ${modeInfo.label}. Clique para: ${nextMode.label}`}
            title={`Menu lateral: ${modeInfo.label} (${modeInfo.hint}). Clique para: ${nextMode.label}`}
            onClick={() => setMode(nextMode.mode)}
          >
            <span key={mode} className="cm-rail__toggle-ic" data-spin={modeSpun || undefined}>
              {modeInfo.icon}
            </span>
          </button>
        </div>
        <nav
          className="cm-rail__nav cm-glide"
          ref={rail.ref}
          // Submenu aberto fica preso à altura do botão: rolando os itens, ele fecha.
          onScroll={(e) => {
            hideTip();
            if (open && Math.abs(e.currentTarget.scrollTop - flyScroll.current) > 2) setOpen(null);
          }}
        >
          {items.map((it, i) => {
            const prev = items[i - 1]?.section;
            const head = it.section && it.section !== prev;
            if (!head) return railItem(it);
            return [
              <div
                key={`s-${it.section}`}
                className="cm-rail__section"
                data-first={i === 0 || undefined}
                aria-hidden
              >
                <span>{it.section}</span>
              </div>,
              railItem(it),
            ];
          })}
        </nav>
        {footer.length > 0 && <div className="cm-rail__foot">{footer.map(railItem)}</div>}
      </aside>

      {trailKeys && (
        <TabletTrail
          brand={brandCompact ?? brand}
          items={trailKeys
            .map((k) => all.find((i) => i.key === k))
            .filter((i): i is FrameItem => !!i)}
          pathname={pathname}
          onMenu={onMenu || (!onTabScreen && device === 'tablet')}
          menuLabel={menuLabel}
          sell={sell}
        />
      )}

      {tip && (
        <div
          className="cm-railtip"
          aria-hidden
          data-on={(tip.on && mode === 'fechado' && !expanded && !open) || undefined}
          data-fresh={tip.fresh || undefined}
          style={{ '--tip-y': `${tip.y}px`, '--tip-x': `${tip.x}px` } as CSSProperties}
        >
          <span key={tip.label} className="cm-railtip__text">
            {tip.label}
          </span>
          {tip.count && <span className="cm-railtip__count">{badgeText(tip.count)}</span>}
        </div>
      )}

      {flyItem && (
        <div
          ref={flyRef}
          className="cm-flyout"
          role="menu"
          aria-label={flyItem.label}
          data-closing={fly?.closing || undefined}
          data-placed={flySlide || undefined}
          style={
            {
              '--fly-top': `${flyTop ?? anchor.top - 8}px`,
              '--fly-left': anchor.right ? `${anchor.right + 6}px` : undefined,
            } as CSSProperties
          }
          onAnimationEnd={(e) => {
            if (e.animationName === 'cm-fly-out') {
              setFly((f) => (f?.closing ? null : f));
              setFlyTop(null);
              setFlySlide(false);
            }
          }}
        >
          <div className="cm-flyout__body" key={flyItem.key}>
            <div className="cm-flyout__title">{flyItem.label}</div>
            {flyItem.children && <FlyLinks links={flyItem.children} />}
            {flyItem.panel}
          </div>
        </div>
      )}

      <header className="cm-frame__top" data-scrolled={scrolled || undefined}>
        {!onTab && (
          <button type="button" className="cm-frame__back" aria-label="Voltar" onClick={goBack}>
            <ChevronLeft size={24} aria-hidden />
          </button>
        )}
        {brandCompact && (
          <div className="cm-frame__compact" data-back={!onTab || undefined}>
            {brandCompact}
          </div>
        )}
        {showWhere && where && (
          <div className="cm-frame__where" aria-hidden>
            {where.icon}
            <span key={where.label}>{where.label}</span>
          </div>
        )}
        {top}
      </header>

      <div
        className="cm-frame__panel"
        ref={panel}
        onScroll={(e) => {
          const s = e.currentTarget.scrollTop > 4;
          if (s !== scrolled) setScrolled(s);
        }}
      >
        {banners}
        <main
          className="cm-frame__content cm-enter"
          key={contentKey}
          data-vt={vtFor.current.vt || undefined}
        >
          {onMenu ? (
            <FrameMenu
              items={items.filter((i) => !shown.includes(i.key))}
              footer={footer.filter((i) => !shown.includes(i.key))}
              title={menuLabel}
              areas={menuAreas}
              // "Suas abas · Trocar" é das abas do celular; o trilho do tablet não se troca.
              tabsCard={device !== 'tablet'}
              account={account}
              actions={moreActions}
              actionsTitle={moreActionsTitle}
              linksTitle={linksTitle}
              bySection={menuBySection}
            />
          ) : (
            children
          )}
        </main>
      </div>

      <nav
        className="cm-tabbar cm-glide"
        aria-label="Navegação"
        ref={tabbar.ref}
        data-sell={sell ? '' : undefined}
        {...navFx}
      >
        {tabs
          .map((k) => all.find((i) => i.key === k))
          .filter((i): i is FrameItem => !!i)
          .flatMap((it, idx) => {
            const active = pressed
              ? pressed === it.key
              : itemActive(pathname, it) || sheet === it.key;
            const label = it.short ?? it.label;
            const inner = (
              <>
                <span className="cm-tabbar__icon">
                  {it.icon}
                  {it.count ? (
                    <span className="cm-rail__badge" aria-hidden>
                      {badgeText(it.count)}
                    </span>
                  ) : (
                    it.dot && <span className="cm-rail__dot" aria-hidden />
                  )}
                </span>
                <span className="cm-tabbar__label">{label}</span>
                {!!it.count && <span className="cm-sr-only">, {it.count}</span>}
              </>
            );
            // As abas do meio são da pessoa: segurar abre a escolha de outra (a primeira, Hoje, fica).
            const hold = onTabHold && idx > 0 ? holdHandlers(() => onTabHold(it.key)) : {};
            const node = it.to ? (
              <NavLink
                key={it.key}
                to={it.to}
                end={it.end ?? it.to === '/'}
                aria-label={label}
                data-tour-key={it.key}
                className={`cm-tabbar__item ${active ? 'is-active' : ''}`}
                onClick={(e) => {
                  if (!e.defaultPrevented && !itemActive(pathname, it)) setPressed(it.key);
                }}
                {...hold}
              >
                {inner}
              </NavLink>
            ) : (
              <button
                key={it.key}
                type="button"
                data-tour-key={it.key}
                // Abre a folha: o ícone não se desenha (disputava quadros com a folha subindo).
                data-nofx={it.children || it.panel ? '' : undefined}
                className={`cm-tabbar__item ${active ? 'is-active' : ''}`}
                onClick={() => (it.children || it.panel ? setSheet(it.key) : it.onClick?.())}
                {...hold}
              >
                {inner}
              </button>
            );
            // Vender fica no meio: depois da segunda aba.
            if (sell && idx === 1)
              return [
                node,
                <button
                  key="vender"
                  type="button"
                  data-tour-key="vender"
                  className="cm-tabbar__item cm-tabbar__sell"
                  onClick={sell.onClick}
                >
                  <span className="cm-tabbar__sell-btn" aria-hidden>
                    <Plus size={24} strokeWidth={2.4} />
                  </span>
                  <span className="cm-tabbar__label">{sell.label}</span>
                </button>,
              ];
            return [node];
          })}
        <NavLink
          to={FRAME_MENU_PATH}
          data-tour-key="more"
          className={`cm-tabbar__item ${(pressed ? pressed === 'more' : onMenu || (!sheet && !onTabScreen)) ? 'is-active' : ''}`}
          onClick={() => {
            if (!onMenu) setPressed('more');
            // Já na tela "Mais": tocar de novo volta ao topo, como nas abas do iPhone.
            if (onMenu) panel.current?.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        >
          <span className="cm-tabbar__icon">
            <MoreIcon lines={menuLabel !== 'Mais'} />
          </span>
          <span className="cm-tabbar__label">{menuLabel}</span>
        </NavLink>
        {tabbar.glider}
      </nav>

      {/* Aba com submenu (ex.: Cardápio virou aba): os subitens sobem numa folha. */}
      <Sheet open={!!sheetItem} title={sheetItem?.label ?? ''} onClose={() => setSheet(null)}>
        {sheetItem?.children && <TileGrid links={sheetItem.children} />}
        {sheetItem?.panel}
      </Sheet>
    </div>
  );
}

/** Foto da pessoa, ou as iniciais se não tem foto ou se ela não carregar (sem internet). */
function AvatarFace({ initials, photo }: { initials: string; photo?: string | null }) {
  const [broken, setBroken] = useState<string | null>(null);
  if (photo && broken !== photo)
    return <img src={photo} alt="" draggable={false} onError={() => setBroken(photo)} />;
  return <>{initials}</>;
}

/** Foto (ou iniciais) da pessoa num círculo, no lugar do ícone do item da conta na barra lateral. */
export function FrameAvatar({ name, photo }: { name?: string | null; photo?: string | null }) {
  const initials =
    (name ?? '')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((p) => p[0])
      .slice(0, 2)
      .join('')
      .toUpperCase() || '?';
  return (
    <span className="cm-rail__avatar" data-photo={photo ? '' : undefined} aria-hidden>
      <AvatarFace initials={initials} photo={photo} />
    </span>
  );
}

/** Tela atual (o link mais específico que bate com o endereço), para o topo do celular. */
function currentScreen(pathname: string, all: FrameItem[]) {
  let best: { label: string; icon: ReactNode; len: number; order: number } | null = null;
  let order = 0;
  const consider = (to: string, end: boolean | undefined, label: string, icon: ReactNode) => {
    order++;
    if (isOn(pathname, to, end) && (!best || to.length > best.len))
      best = { label, icon, len: to.length, order };
  };
  for (const it of all) {
    if (it.to) consider(it.to, it.end, it.short ?? it.label, it.icon);
    if (it.to) for (const a of alsoList(it.also)) consider(a, true, it.short ?? it.label, it.icon);
    for (const c of [...(it.children ?? []), ...(it.pages ?? [])]) {
      consider(c.to, c.end, c.label, c.icon);
      for (const a of alsoList(c.also)) consider(a, true, c.label, c.icon);
    }
  }
  return best as { label: string; icon: ReactNode; order: number } | null;
}

/**
 * Copia o texto do cabeçalho de cada coluna para `data-label` das células, para a tabela
 * virar cartões "rótulo: valor" no celular (CSS em components.css). Vale para todas as telas.
 */
function useTableLabels(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let raf = 0;
    const label = () => {
      for (const table of el.querySelectorAll<HTMLTableElement>('table.cm-table')) {
        const heads = [...table.querySelectorAll('thead th')].map(
          (th) => th.textContent?.trim() ?? '',
        );
        for (const row of table.querySelectorAll<HTMLTableRowElement>('tbody tr')) {
          let i = 0;
          let badges = false;
          for (const td of row.cells) {
            const text = heads[i] ?? '';
            if (heads.length && td.dataset.label !== text) td.dataset.label = text;
            // célula sem rótulo que é só um selo: no celular fica na mesma linha dos outros selos
            const badge =
              i > 0 &&
              !text &&
              td.childElementCount === 1 &&
              !!td.firstElementChild?.classList.contains('cm-badge');
            if (td.classList.contains('cm-td--badge') !== badge)
              td.classList.toggle('cm-td--badge', badge);
            badges ||= badge;
            i += td.colSpan || 1;
          }
          if (row.classList.contains('cm-tr--badges') !== badges)
            row.classList.toggle('cm-tr--badges', badges);
        }
      }
    };
    const mo = new MutationObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(label);
    });
    mo.observe(el, { childList: true, subtree: true });
    label();
    return () => {
      mo.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [root]);
}

function FlyLinks({ links }: { links: FrameLink[] }) {
  const { pathname } = useLocation();
  const g = useGlider<HTMLDivElement>({ selector: '.cm-flyout__link.active' });
  return (
    <div className="cm-flyout__links cm-glide" ref={g.ref}>
      {links.map((l, i) => (
        <NavLink
          key={l.to}
          to={l.to}
          end={l.end ?? l.to === '/'}
          className={({ isActive }) =>
            `cm-flyout__link ${isActive || linkOn(pathname, l) ? 'active' : ''}`
          }
          style={{ '--i': i } as CSSProperties}
          role="menuitem"
        >
          {l.icon}
          <span>{l.label}</span>
          {l.badge}
        </NavLink>
      ))}
      {g.glider}
    </div>
  );
}

type TileLink = FrameLink & { dot?: boolean; hint?: string; status?: AreaStatus };
type TileAction = {
  key: string;
  label: string;
  icon: ReactNode;
  /** Contador no canto do bloco (ex.: mensagens não lidas). */
  badge?: number;
  onClick: () => void;
};

/** Blocos com ícone em cima e o nome embaixo, três por linha (tela "Mais" e folhas de submenu). */
function TileGrid({ links, actions = [] }: { links: TileLink[]; actions?: TileAction[] }) {
  const { pathname } = useLocation();
  if (!links.length && !actions.length) return null;
  return (
    <div className="cm-tiles">
      {links.map((l) => (
        <NavLink
          key={l.to}
          to={l.to}
          end={l.end ?? l.to === '/'}
          className={({ isActive }) => `cm-tile ${isActive || linkOn(pathname, l) ? 'active' : ''}`}
        >
          <span className="cm-tile__icon">
            {l.icon}
            {l.dot && <span className="cm-tile__dot" aria-hidden />}
          </span>
          <span className="cm-tile__label">
            {l.label}
            {l.status ? (
              <small className="cm-tile__hint" data-tone={l.status.tone}>
                {l.status.tone && <i className="cm-tile__state" aria-hidden />}
                {l.status.text}
              </small>
            ) : (
              l.hint && <small className="cm-tile__hint">{l.hint}</small>
            )}
          </span>
          {/* Leitor de tela ouve "Novidades, novo": o nome da tela vem primeiro. */}
          {l.dot && <span className="cm-sr-only">, novo</span>}
          {l.badge && <span className="cm-tile__badge">{l.badge}</span>}
        </NavLink>
      ))}
      {actions.map((a) => (
        <button key={a.key} type="button" className="cm-tile" onClick={a.onClick}>
          <span className="cm-tile__icon">{a.icon}</span>
          <span className="cm-tile__label">{a.label}</span>
          {!!a.badge && (
            <span className="cm-tile__count" aria-label={`${a.badge} não lidas`}>
              {a.badge > 99 ? '99+' : a.badge}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

/**
 * Tela "Mais" do celular (como o "Conta" dos apps do iPhone): cartão de quem está usando no
 * topo, atalhos, as telas que não viraram aba em grupos de blocos e, no fim, a conta e o Sair.
 */
function FrameMenu({
  items,
  footer,
  account,
  actions,
  actionsTitle,
  linksTitle,
  bySection,
  title = 'Mais',
  areas,
  tabsCard = true,
}: {
  /** Mostra o "Suas abas · Trocar" (só no celular). */
  tabsCard?: boolean;
  /**
   * Tela Menu do app da equipe (redesenho de 30/11): uma área por bloco, com a situação dentro;
   * as subtelas (Itens, Famílias…) moram dentro da área. Mostra também "Suas abas · Trocar".
   */
  areas?: { tabs: string; onChangeTabs?: () => void };
  title?: string;
  items: FrameItem[];
  footer: FrameItem[];
  account?: FrameAccount;
  actions: TileAction[];
  actionsTitle: string;
  linksTitle: string;
  bySection?: boolean;
}) {
  const links = (list: FrameItem[]): TileLink[] =>
    list
      .filter((i) => i.to)
      .map((i) => ({
        to: i.to!,
        label: i.label,
        icon: i.icon,
        end: i.end,
        also: i.also,
        dot: i.dot || !!i.count,
        hint: i.hint,
        status: i.status,
      }));
  const plain = (list: FrameItem[]): TileAction[] =>
    list
      .filter((i) => !i.to && !i.children && !i.panel && i.onClick)
      .map((i) => ({ key: i.key, label: i.label, icon: i.icon, onClick: i.onClick! }));
  // Com o cartão da conta, os itens do pé da barra (ex.: Novidades) vão para o grupo "Conta".
  const loose = account ? items : [...items, ...footer];
  type Section = {
    key: string;
    title: string;
    links?: TileLink[];
    actions?: TileAction[];
    panel?: ReactNode;
  };
  const sections = (
    [
      { key: 'atalhos', title: actionsTitle, actions },
      ...(bySection
        ? [...new Set(loose.map((i) => i.section ?? linksTitle))].map((title) => {
            const part = loose.filter((i) => (i.section ?? linksTitle) === title);
            return { key: `telas-${title}`, title, links: links(part), actions: plain(part) };
          })
        : [{ key: 'telas', title: linksTitle, links: links(loose), actions: plain(loose) }]),
      ...[...items, ...footer]
        .filter((g) => g.children?.length)
        .map((g) => ({ key: g.key, title: g.label, links: g.children })),
      // Sem o cartão, o painel livre do item (ex.: conta) aparece como veio.
      ...(account
        ? [
            {
              key: 'conta',
              title: 'Conta',
              links: links(footer),
              actions: [...plain(footer), ...account.actions.filter((a) => !a.danger)],
            },
          ]
        : [...items, ...footer]
            .filter((p) => p.panel)
            .map((p) => ({ key: p.key, title: p.label, panel: p.panel }))),
    ] as Section[]
  ).filter((x) => x.links?.length || x.actions?.length || x.panel);
  // Menu do app da equipe: as áreas em blocos (sem as subtelas), agrupadas pelo assunto.
  const areaSections: Section[] | null = areas
    ? (
        [
          { key: 'op', title: 'Operação', links: links(items.filter((i) => i.to && !i.group)) },
          {
            key: 'retaguarda',
            title: 'Cardápio e estoque',
            links: items
              .filter((i) => !i.to && !i.group && i.children?.length)
              .map((i) => ({
                to: i.children![0]!.to,
                label: i.label,
                icon: i.icon,
                also: i.children!.map((c) => c.to),
                hint: i.hint,
                status: i.status,
              })),
          },
          ...items
            .filter((g) => g.group && g.children?.length)
            .map((g) => ({ key: g.key, title: g.label, links: g.children })),
          { key: 'atalhos', title: actionsTitle, actions },
          {
            key: 'conta',
            title: 'Conta',
            links: links(footer),
            actions: [...plain(footer), ...(account?.actions.filter((a) => !a.danger) ?? [])],
          },
        ] as Section[]
      ).filter((x) => x.links?.length || x.actions?.length)
    : null;
  const danger = account?.actions.filter((a) => a.danger) ?? [];
  let i = 0;
  return (
    <div className="cm-menu">
      <h1 className="cm-sr-only">{title}</h1>
      {/* Tablet deitado (0.338.4): a conta numa coluna à esquerda e as áreas à direita. Nas
          outras telas as duas partes são `display: contents` e nada muda. */}
      <div className="cm-menu__side">
        {account && (
          <section className="cm-menu__card" style={{ '--i': i++ } as CSSProperties}>
            {/* Com a tela da conta, o cartão inteiro abre a conta (alvo grande para o dedo). */}
            {account.to && (
              <NavLink
                to={account.to}
                className="cm-menu__card-link"
                aria-label={`Abrir a conta de ${account.name}`}
              />
            )}
            <div className="cm-menu__who">
              <div className="cm-menu__avatar" aria-hidden>
                <AvatarFace initials={account.initials} photo={account.photo} />
              </div>
              <div className="cm-menu__id">
                <div className="cm-menu__name">{account.name}</div>
                {areas ? (
                  <div className="cm-menu__sub">
                    {[account.role, account.note].filter(Boolean).join(' · ')}
                  </div>
                ) : (
                  account.sub && <div className="cm-menu__sub">{account.sub}</div>
                )}
              </div>
              {account.to && <ChevronRight className="cm-menu__card-chev" size={22} aria-hidden />}
            </div>
            {!areas && (account.role || account.note) && (
              <div className="cm-menu__plan">
                {account.role && <div className="cm-menu__role">{account.role}</div>}
                {account.note && <div className="cm-menu__note">{account.note}</div>}
              </div>
            )}
          </section>
        )}
        {areas && tabsCard && areas.tabs && (
          <section className="cm-menu__tabs" style={{ '--i': i++ } as CSSProperties}>
            <span>
              Suas abas: <b>{areas.tabs}</b>
            </span>
            {areas.onChangeTabs && (
              <button type="button" className="cm-btn cm-btn--ghost" onClick={areas.onChangeTabs}>
                Trocar
              </button>
            )}
          </section>
        )}
        {danger.length > 0 && (
          <div className="cm-menu__end" style={{ '--i': i++ } as CSSProperties}>
            {danger.map((a) => (
              <button key={a.key} type="button" className="cm-menu__danger" onClick={a.onClick}>
                {a.icon}
                {a.label}
              </button>
            ))}
          </div>
        )}
        {account?.footnote && <p className="cm-menu__foot">{account.footnote}</p>}
      </div>
      <div className="cm-menu__main">
        {(areaSections ?? sections).map((sec) => (
          <section
            key={sec.key}
            className="cm-menu__group"
            aria-labelledby={`cm-menu-${sec.key}`}
            style={{ '--i': i++ } as CSSProperties}
          >
            <h2 className="cm-menu__title" id={`cm-menu-${sec.key}`}>
              {sec.title}
            </h2>
            <TileGrid links={sec.links ?? []} actions={sec.actions} />
            {sec.panel}
          </section>
        ))}
      </div>
    </div>
  );
}

/**
 * Segurar uma aba (~0,5 s) chama `fn` e engole o toque que viria depois (a aba não abre). Um toque
 * por vez, então o estado é um só para todas as abas.
 */
const hold = { t: 0, fired: false };
function holdHandlers(fn: () => void) {
  const stop = () => window.clearTimeout(hold.t);
  return {
    onPointerDown: () => {
      hold.fired = false;
      stop();
      hold.t = window.setTimeout(() => {
        hold.fired = true;
        haptic('heavy');
        fn();
      }, 480);
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onContextMenu: (e: { preventDefault(): void }) => e.preventDefault(),
    onClickCapture: (e: { preventDefault(): void; stopPropagation(): void }) => {
      if (!hold.fired) return;
      hold.fired = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };
}

/**
 * Trilho do tablet (redesenho de 30/11): 88 px, logo, Vender (60 × 48, laranja), as telas do dia a
 * dia com ícone e nome (item de 76 × 62, ícone num fundo de 52 × 30 que fica tingido quando ativo)
 * e o Menu no pé. O fundo tingido corre até a tela nova (mola rápida, 280 ms).
 */
function TabletTrail({
  brand,
  items,
  pathname,
  onMenu,
  menuLabel,
  sell,
}: {
  brand: ReactNode;
  items: FrameItem[];
  pathname: string;
  onMenu: boolean;
  menuLabel: string;
  sell?: { label: string; onClick: () => void };
}) {
  const g = useGlider<HTMLElement>({ selector: '.cm-trail__item.is-active .cm-trail__ic' });
  const item = (it: FrameItem) => {
    const to = it.to ?? it.children?.[0]?.to;
    if (!to) return null;
    const active = itemActive(pathname, it);
    const label = it.short ?? it.label;
    return (
      <NavLink
        key={it.key}
        to={to}
        end={it.end ?? to === '/'}
        aria-label={label}
        data-tour-key={it.key}
        className={`cm-trail__item ${active ? 'is-active' : ''}`}
      >
        <span className="cm-trail__ic">
          {it.icon}
          {it.count ? (
            <span className="cm-rail__badge" aria-hidden>
              {badgeText(it.count)}
            </span>
          ) : (
            it.dot && <span className="cm-rail__dot" aria-hidden />
          )}
        </span>
        <span className="cm-trail__label">{label}</span>
        {!!it.count && <span className="cm-sr-only">, {it.count}</span>}
      </NavLink>
    );
  };
  return (
    <nav className="cm-trail cm-glide" aria-label="Navegação" ref={g.ref} {...navFx}>
      <div className="cm-trail__brand">{brand}</div>
      {sell && (
        <button
          type="button"
          className="cm-trail__sell"
          aria-label={sell.label}
          title={sell.label}
          data-tour-key="vender"
          onClick={sell.onClick}
        >
          <Plus size={26} strokeWidth={2.4} aria-hidden />
        </button>
      )}
      {items.map(item)}
      <span className="cm-trail__sp" />
      <NavLink
        to={FRAME_MENU_PATH}
        aria-label={menuLabel}
        data-tour-key="more"
        className={`cm-trail__item ${onMenu ? 'is-active' : ''}`}
      >
        <span className="cm-trail__ic">
          <MoreIcon lines />
        </span>
        <span className="cm-trail__label">{menuLabel}</span>
      </NavLink>
      {g.glider}
    </nav>
  );
}

function MoreIcon({ lines }: { lines?: boolean }) {
  // Menu (redesenho de 30/11): três traços, como no desenho das abas.
  if (lines)
    return (
      <svg
        className="cm-ic-menu"
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        aria-hidden
      >
        <path d="M4 6h16M4 12h16M4 18h16" />
      </svg>
    );
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <rect x="3.5" y="3.5" width="7" height="7" rx="2" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="2" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="2" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="2" />
    </svg>
  );
}

/**
 * Folha que sobe de baixo (celular). Fecha no X, tocando fora, com Esc ou arrastando para
 * baixo (sheet-drag.ts, o mesmo de todas as janelas). No computador vira um modal centralizado.
 */
export function Sheet({
  open,
  title,
  subtitle,
  size,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: ReactNode;
  /** Linha cinza embaixo do título (ex.: "Delivery · há 5 min"). */
  subtitle?: ReactNode;
  /** Altura no celular: `sm` até ~390 px, `lg` até ~720 px; sem valor, a do conteúdo. */
  size?: 'sm' | 'lg';
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // Nasce de quem foi clicado (no celular sobe de baixo) e volta ao fechar (liquid.ts).
  const { shown } = useLiquidDialog(ref, open);
  // Voltar do Android fecha a folha (só no celular).
  useBackCloses(open, onClose);
  useLayoutEffect(() => {
    // Foco na folha (não no X): no iPhone o X ficava com o anel de foco aceso.
    if (open) ref.current?.focus();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="cm-sheet"
      data-size={size}
      tabIndex={-1}
      aria-labelledby={titleId}
      onCancel={(e) => {
        if (e.target !== e.currentTarget || !canAnimate(e.currentTarget)) return;
        e.preventDefault();
        onClose();
      }}
      onClose={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* Arrastar para baixo (pela alça ou pela lista já no topo) fecha: sheet-drag.ts. */}
      <div className="cm-sheet__head">
        <span className="cm-sheet__handle" aria-hidden />
        {subtitle ? (
          <div className="cm-sheet__titles">
            <h2 id={titleId}>{title}</h2>
            <p className="cm-sheet__sub">{subtitle}</p>
          </div>
        ) : (
          <h2 id={titleId}>{title}</h2>
        )}
        <button type="button" className="cm-sheet__close" aria-label="Fechar" onClick={onClose}>
          <X size={18} />
        </button>
      </div>
      <div className="cm-sheet__body">{shown ? children : null}</div>
      {footer && <div className="cm-sheet__footer">{footer}</div>}
    </dialog>
  );
}
