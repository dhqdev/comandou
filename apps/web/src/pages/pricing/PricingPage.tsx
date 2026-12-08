import {
  ArrowRight,
  Check,
  Infinity as InfinityIcon,
  Monitor,
  Plus,
  WalletCards,
} from 'lucide-react';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react';
import { Mascot } from '../../design-system';
import { brl } from '../../lib/money';
import { RollIn } from '../../site/fx';
import { COMPOSE_HASH, loadSiteConfig } from '../../site/host';
import { calmMotion } from '../../site/motion';
import PixelCard from '../../site/PixelCard';
import { Shuffle } from '../../site/Shuffle';
import {
  contactHref,
  PRICING_FAQ,
  type PublicPlan,
  singlePlan,
  singlePlanList,
} from './pricing-data';
import './pricing.css';

interface PublicPlans {
  plans: PublicPlan[];
  salesContact: string;
}

/** www.<domínio>: página de vendas. No endereço do restaurante, o botão leva à Assinatura. */
const isSalesHost = () => {
  const h = window.location.hostname;
  return h.startsWith('www.') || h.split('.').length <= 2;
};

/** Seções do site (a landing) no menu de cima: a página de preço é a única fora dela. */
const SITE_NAV: [string, string][] = [
  ['/#modulos', 'Recursos'],
  ['/#telas', 'Telas'],
  ['/#aplicativos', 'Aplicativos'],
];

/**
 * `data-in` quando o elemento aparece na tela (uma vez): a lista entra item a item e os números
 * acendem. Com "reduzir movimento" (ou sem IntersectionObserver), já começa aparecido.
 */
function useSeen<T extends HTMLElement>(
  ref: RefObject<T | null>,
  ready: boolean,
  threshold = 0.25,
) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (calmMotion() || !('IntersectionObserver' in window)) {
      el.dataset.in = '';
      return;
    }
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e?.isIntersecting) return;
        el.dataset.in = '';
        io.disconnect();
      },
      { threshold },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, ready, threshold]);
}

/**
 * Página pública de preços (/precos), sem login. O Comandou tem um valor único: o preço vem do
 * Super Admin → Preço (plano "comandou") e não muda com o número de pessoas, produtos ou pedidos.
 * Desde a 0.357 é a página do botão "Preço" do site (a landing não tem mais a seção de preço):
 * vitrine escura, com o cartão de pixels do React Bits, o preço que rola ao aparecer e o
 * "Testar grátis" que volta ao campo do topo do site (`/#comecar`).
 */
export function PricingPage() {
  const [data, setData] = useState<PublicPlans | null>(null);
  const [error, setError] = useState(false);
  const [system, setSystem] = useState<string | null>(null);
  const sales = isSalesHost();
  useEffect(() => {
    document.title = 'Preço · Comandou';
    fetch('/api/v1/public/plans', { headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: PublicPlans) => setData(d))
      .catch(() => setError(true));
    if (sales) void loadSiteConfig().then((c) => setSystem(c?.demoSystemUrl ?? null));
  }, [sales]);
  const plan = useMemo(() => singlePlan(data?.plans ?? []), [data]);
  const contact = contactHref(data?.salesContact ?? '');
  const trial = plan?.trialDays ?? 0;
  const list = plan ? singlePlanList(plan) : [];
  const free = plan ? Number(plan.priceMonthly) === 0 : false;

  // No site: o teste começa pelo campo do topo da landing. No restaurante: a Assinatura.
  const start = sales
    ? { href: `/${COMPOSE_HASH}`, label: trial ? `Testar ${trial} dias grátis` : 'Testar grátis' }
    : { href: '/plano', label: 'Ver minha assinatura' };

  const facts = useRef<HTMLDivElement>(null);
  const items = useRef<HTMLUListElement>(null);
  useSeen(facts, true);
  useSeen(items, !!plan, 0.15);

  return (
    <div className="pr-page">
      <div className="pr-glow" aria-hidden />
      <nav className="pr-nav" aria-label="Navegação">
        <a className="pr-brand" href={sales ? '/' : '#topo'}>
          <Mascot size={30} />
          <span>Comandou</span>
        </a>
        <div className="pr-nav__links">
          {sales &&
            SITE_NAV.map(([href, label]) => (
              <a key={href} href={href}>
                {label}
              </a>
            ))}
          <a href="#preco" aria-current="page">
            Preço
          </a>
          <a href="#perguntas">Perguntas</a>
        </div>
        <div className="pr-nav__cta">
          {system && (
            <a className="pr-btn pr-btn--ghost pr-nav__see" href={system}>
              <Monitor size={16} aria-hidden />
              Ver o sistema
            </a>
          )}
          <a className="pr-btn pr-btn--light" href={start.href}>
            {sales ? 'Testar grátis' : start.label}
          </a>
        </div>
      </nav>

      <header className="pr-hero" id="topo">
        <p className="pr-kicker">
          <i aria-hidden />
          Valor único, sem surpresa
        </p>
        <h1>
          <Shuffle text="Um preço só." />
          <span className="pr-hero__accent">Tudo dentro.</span>
        </h1>
        <p className="pr-hero__text">
          O mesmo valor para qualquer restaurante: não importa quantas pessoas usam, quantos
          produtos ou quantos pedidos.
        </p>
      </header>

      <main className="pr-main">
        <section id="preco" aria-label="Preço">
          {error && <p className="pr-empty">Não deu para carregar o preço. Tente de novo.</p>}
          {!data && !error && <div className="pr-skeleton" aria-busy="true" />}
          {data && !plan && (
            <p className="pr-empty">O preço ainda está sendo preparado. Volte em breve.</p>
          )}
          {plan && (
            <PixelCard
              className="pr-card"
              colors={['var(--cm-brand-300)', 'var(--cm-brand-500)', 'var(--cm-brand-700)']}
              glowColor="var(--cm-brand-400)"
              gap={6}
              pixelSize={2}
              speed={35}
              revealDuration={800}
              spotlight={0.55}
              glow={0.6}
              opacity={0.5}
              fade={0.8}
              radius={28}
              noFocus
            >
              <div className="pr-card__main">
                <span className="pr-card__name">{plan.name}</span>
                <div className="pr-price">
                  {free ? (
                    <strong>Grátis</strong>
                  ) : (
                    <>
                      <strong>
                        <RollIn text={brl(plan.priceMonthly).replace(/,00$/, '')} />
                      </strong>
                      <span>/mês</span>
                    </>
                  )}
                </div>
                <p className="pr-tagline">
                  Valor único. Não muda com o número de pessoas, produtos ou pedidos.
                </p>
                {trial > 0 && (
                  <p className="pr-trial">
                    <i aria-hidden />
                    {trial} dias grátis para testar, sem cartão
                  </p>
                )}
                <div className="pr-card__cta">
                  <a className="pr-btn pr-btn--brand pr-btn--go" href={start.href}>
                    {start.label}
                    <ArrowRight size={18} aria-hidden />
                  </a>
                  {contact && sales && (
                    <a
                      className="pr-btn pr-btn--ghost"
                      href={contact}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Falar com a gente
                    </a>
                  )}
                </div>
              </div>
              <div className="pr-card__side">
                <p>Tudo isso incluso</p>
                <ul className="pr-list" ref={items}>
                  {list.map((b, i) => (
                    <li key={b} style={{ '--i': i } as CSSProperties}>
                      <span className="pr-list__ok" aria-hidden>
                        <Check size={14} strokeWidth={3} />
                      </span>
                      {b}
                    </li>
                  ))}
                </ul>
              </div>
            </PixelCard>
          )}
        </section>

        <div className="pr-facts" ref={facts}>
          <Fact
            move="loop"
            icon={<InfinityIcon size={26} aria-hidden />}
            title="Sem limite"
            text="Equipe, produtos e pedidos à vontade, no mesmo valor."
          />
          <Fact
            move="swap"
            icon={<WalletCards size={24} aria-hidden />}
            title="Pague como quiser"
            text="Pix, boleto ou cartão, que sai sozinho no vencimento."
          />
          <Fact
            move="tick"
            icon={<Check size={24} strokeWidth={2.6} aria-hidden />}
            title="Nada é apagado"
            text="Atrasou, o sistema fica só leitura. Pagou, libera na hora."
          />
        </div>

        <section id="perguntas" aria-label="Perguntas frequentes" className="pr-section">
          <h2>Perguntas.</h2>
          <div className="pr-faq">
            {PRICING_FAQ.map((f) => (
              <details key={f.q}>
                <summary>
                  {f.q}
                  <Plus size={18} aria-hidden />
                </summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>
      <footer className="pr-foot">
        <span>Comandou · sistema para restaurantes</span>
        <span className="pr-foot__links">
          {sales && <a href="/">Início</a>}
          {contact && (
            <a href={contact} target="_blank" rel="noreferrer">
              Falar com a gente
            </a>
          )}
        </span>
      </footer>
    </div>
  );
}

/** Um dos três "sem surpresa" embaixo do cartão: cada ícone com o seu movimento (`data-move`). */
function Fact({
  move,
  icon,
  title,
  text,
}: {
  move: 'loop' | 'swap' | 'tick';
  icon: ReactNode;
  title: string;
  text: string;
}) {
  return (
    <div className="pr-fact" data-move={move}>
      <span className="pr-fact__ic">{icon}</span>
      <strong>{title}</strong>
      <span>{text}</span>
    </div>
  );
}
