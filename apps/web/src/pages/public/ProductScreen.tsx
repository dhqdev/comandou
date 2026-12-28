import {
  fromCents,
  multiplyCents,
  optionsTotalCents,
  startGrams,
  startOptionIds,
  toCents,
  weightRules,
  noticeText,
} from '@comandou/shared';
import { sizedMedia } from '../../lib/media-size';
import { CalendarClock, Check, ChevronDown, ChevronLeft, Minus, Plus, Share2 } from 'lucide-react';
import { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { track } from './pixel';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { brl } from '../../lib/money';
import type { MenuGroup } from '../../lib/types';
import { SearchArt } from './art';
import { useStore } from './context';
import { closeTarget, photoFrame, photoRest, reducedMotion, takeMorph } from './morph';
import { ProductGallery } from './ProductGallery';
import { ProductReviews, RatingChip } from './ProductReviews';
import { lazyPage } from '../../lib/lazy-page';

// Fotos e opinião dos clientes (comunidade, 0.301): arquivo à parte, chega logo depois do item.
const ProductCommunity = lazyPage(
  () => import('./community/ProductCommunity'),
  (m) => m.ProductCommunity,
);
import { itemPrice, optionNamesOf } from './store';
import { HeartButton, Stepper } from './ui';
import { WeightPicker } from './WeightPicker';

/** Curva de mola do sistema (tokens.css), lida na hora; reserva se o CSS não tiver carregado. */
const springEase = (name: string, fallback: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

/** Grupo de escolha única e curto vira "pílulas" (Pequeno · Médio · Grande), se não tiver foto. */
const asChips = (g: MenuGroup) =>
  g.maxSelect === 1 &&
  g.options.length <= 4 &&
  g.options.every((o) => o.name.length <= 16 && !o.imageUrl && !o.description);

/**
 * Linha embaixo do nome do grupo: quantas opções a pessoa pode (ou precisa) escolher, como
 * "Escolha de 1 até 3 opções". Grupo que deixa repetir avisa ("pode repetir").
 */
export function groupRule(g: Pick<MenuGroup, 'minSelect' | 'maxSelect' | 'allowRepeat'>) {
  const { minSelect: min, maxSelect: max } = g;
  const n = (k: number) => `${k} ${k === 1 ? 'opção' : 'opções'}`;
  const repeat = g.allowRepeat && max > 1 ? ' · pode repetir' : '';
  if (max === 1) return 'Escolha 1 opção';
  if (min > 0 && min === max) return `Escolha ${n(min)}${repeat}`;
  if (min > 0) return `Escolha de ${min} até ${n(max)}${repeat}`;
  return `Escolha até ${n(max)}${repeat}`;
}

/** Tela do produto: foto grande, personalização (tamanhos, adicionais) e barra de adicionar. */
export function ProductScreen() {
  const { id = '' } = useParams();
  const { product, addToCart, favs, toggleFav, menu, cart, setCart } = useStore();
  const navigate = useNavigate();
  const p = product(id);
  const seen = !!p;
  useEffect(() => {
    if (seen) track('view_item', { productId: id });
  }, [id, seen]);
  const hero = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLElement>(null);
  // Vindo da sacola para escolher de novo (a loja mudou as opções): o item dela é trocado.
  const fixKey = (useLocation().state as { fixLine?: string } | null)?.fixLine;
  const [fixing] = useState(() => cart.find((l) => l.key === fixKey && l.productId === id));
  const [sel, setSel] = useState<Record<string, string[]>>(() => {
    const groups = p?.optionGroups ?? [];
    const start = startOptionIds(groups);
    if (fixing)
      for (const g of groups) {
        const kept = fixing.optionIds.filter((o) => g.options.some((x) => x.id === o));
        if (kept.length && kept.length <= g.maxSelect) start[g.id] = kept;
      }
    return start;
  });
  // Item por peso: a quantidade é o peso em kg, pela regra do item (primeiro tamanho ou 500 g).
  const rules = weightRules(p?.weightRules);
  const [qty, setQty] = useState(
    () => fixing?.quantity ?? (p?.soldByWeight ? startGrams(rules) / 1000 : 1),
  );
  // Peso digitado fora da regra: não deixa adicionar até corrigir.
  const [weightOk, setWeightOk] = useState(true);
  const [notes, setNotes] = useState(fixing?.notes ?? '');
  const [shake, setShake] = useState(false);
  // Cabeçalho compacto (fechar + nome): aparece quando o nome do item sai da tela.
  const head = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const el = head.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      ([e]) => setCompact(!!e && !e.isIntersecting && e.boundingClientRect.top < 80),
      { rootMargin: '-64px 0px 0px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);

  // A foto abre a partir da foto do cartão (morph.ts): cresce com o mesmo enquadramento e os
  // cantos vão de arredondados a retos, com a mola do sistema; a folha com o nome sobe depois
  // (CSS). Sem cartão de origem (link direto), a foto entra com um leve zoom.
  useLayoutEffect(() => {
    const from = takeMorph(id);
    const el = hero.current;
    if (!el || reducedMotion() || !el.animate) return;
    // A tela do produto começa no topo. O cardápio só volta a página para cima depois deste
    // efeito; medir antes disso deixava a foto no lugar errado (piscava e não animava).
    if (window.scrollY) window.scrollTo({ top: 0, behavior: 'instant' });
    const easing = springEase('--cm-spring-smooth', 'cubic-bezier(.32,.72,0,1)');
    const to = el.getBoundingClientRect();
    const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
    if (from && to.width && to.height) {
      el.animate([photoFrame(from.photo, to, from.radius), photoRest(radius)], {
        duration: 320,
        easing,
      });
    } else {
      el.animate(
        [
          { opacity: 0, transform: 'scale(1.04)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 260, easing },
      );
    }
  }, [id]);

  // Fechar: a folha desce e a foto volta para a foto do cartão de onde abriu; só então o
  // cardápio reaparece, com o cartão no lugar. Sem cartão (link direto), a tela desce e some.
  const leaving = useRef(false);
  const back = () =>
    window.history.state?.idx > 0 ? navigate(-1) : navigate('/pedir', { replace: true });
  const close = (toCard = true) => {
    const el = page.current;
    if (!el?.animate || reducedMotion() || leaving.current) return back();
    leaving.current = true;
    let gone = false;
    const once = () => {
      if (gone) return;
      gone = true;
      back();
    };
    const target = toCard ? closeTarget(id) : null;
    const photo = hero.current;
    const now = photo?.getBoundingClientRect();
    if (target && photo?.animate && now?.width && now.height) {
      const ease = 'cubic-bezier(.4,0,.2,1)';
      const radius = parseFloat(getComputedStyle(photo).borderTopLeftRadius) || 0;
      // Folha, barra de cima e botões saem antes, para sobrar só a foto voltando.
      for (const part of el.querySelectorAll<HTMLElement>(
        '.pdp__panel, .pdp__bar, .pdp__topbar, .addbar',
      ))
        part.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(32px)' }], {
          duration: 150,
          easing: 'cubic-bezier(.4,0,1,1)',
          fill: 'forwards',
        });
      photo.animate([photoRest(radius), photoFrame(target.photo, now, target.radius)], {
        duration: 260,
        easing: ease,
        fill: 'forwards',
      }).onfinish = once;
      // Aba escondida no meio (a animação para): volta mesmo assim.
      window.setTimeout(once, 600);
      return;
    }
    el.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(24px)' }], {
      duration: 160,
      easing: 'cubic-bezier(.4,0,1,1)',
      fill: 'forwards',
    }).onfinish = once;
  };

  // Puxar para baixo no topo fecha a tela, como uma folha (só no toque, sem atrapalhar a rolagem).
  const backRef = useRef(back);
  backRef.current = back;
  useEffect(() => {
    const el = page.current;
    if (!el || reducedMotion()) return;
    let y0 = 0;
    let x0 = 0;
    let dy = 0;
    let mode: 'idle' | 'drag' | 'off' = 'off';
    const start = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t || e.touches.length > 1 || window.scrollY > 0) return void (mode = 'off');
      if ((e.target as HTMLElement).closest('textarea, input[type="text"]'))
        return void (mode = 'off');
      y0 = t.clientY;
      x0 = t.clientX;
      dy = 0;
      mode = 'idle';
    };
    const move = (e: TouchEvent) => {
      const t = e.touches[0];
      if (mode === 'off' || !t) return;
      const ddy = t.clientY - y0;
      if (mode === 'idle') {
        if (Math.abs(t.clientX - x0) > Math.abs(ddy) || ddy <= 4) {
          if (Math.abs(t.clientX - x0) > 6 || ddy < -4) mode = 'off';
          return;
        }
        mode = 'drag';
        el.style.transition = 'none';
      }
      dy = Math.max(0, ddy);
      e.preventDefault();
      el.style.transform = `translateY(${dy * 0.55}px)`;
      el.style.opacity = String(1 - Math.min(dy / 900, 0.25));
    };
    const end = () => {
      if (mode !== 'drag') return void (mode = 'off');
      mode = 'off';
      if (dy > 110) {
        el.style.transition = 'transform .16s cubic-bezier(.4,0,1,1), opacity .16s';
        el.style.transform = 'translateY(40vh)';
        el.style.opacity = '0';
        leaving.current = true;
        window.setTimeout(() => backRef.current(), 150);
      } else {
        el.style.transition = `transform var(--cm-spring-snappy-dur) var(--cm-spring-snappy), opacity .2s`;
        el.style.transform = '';
        el.style.opacity = '';
      }
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
    };
  }, [seen]);

  if (!p)
    return (
      <div className="sf-wrap sf-page empty-state">
        <SearchArt live className="empty-state__art" />
        <strong>Produto não encontrado</strong>
        <p>Ele pode ter saído do cardápio.</p>
        <Link className="cta cta--inline" to="/pedir">
          Ver o cardápio
        </Link>
      </div>
    );

  const price = itemPrice(p);
  const options = p.optionGroups.flatMap((g) => g.options);
  const ids = Object.values(sel).flat();
  const unit = toCents(p.price) + optionsTotalCents(p.optionGroups, ids);
  const missing = p.optionGroups.filter((g) => (sel[g.id]?.length ?? 0) < g.minSelect);
  const closed = !menu.store.isOpen;

  function toggle(gid: string, oid: string, single: boolean, max: number) {
    setSel((s) => {
      const cur = s[gid] ?? [];
      if (single)
        return {
          ...s,
          [gid]:
            cur.includes(oid) && !p!.optionGroups.find((g) => g.id === gid)!.minSelect ? [] : [oid],
        };
      if (cur.includes(oid)) return { ...s, [gid]: cur.filter((x) => x !== oid) };
      if (cur.length >= max) return s;
      return { ...s, [gid]: [...cur, oid] };
    });
  }
  /** Grupo que deixa repetir: + põe mais uma vez a opção, − tira uma (o máximo conta todas). */
  function bump(gid: string, oid: string, delta: 1 | -1, max: number) {
    setSel((s) => {
      const cur = s[gid] ?? [];
      if (delta > 0) return cur.length >= max ? s : { ...s, [gid]: [...cur, oid] };
      const i = cur.lastIndexOf(oid);
      return i < 0 ? s : { ...s, [gid]: [...cur.slice(0, i), ...cur.slice(i + 1)] };
    });
  }

  function add() {
    if (missing.length) {
      setShake(true);
      window.setTimeout(() => setShake(false), 500);
      document
        .getElementById(`g-${missing[0]!.id}`)
        ?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
      return;
    }
    if (fixing) setCart((c) => c.filter((l) => l.key !== fixing.key));
    addToCart(
      {
        key: `${p!.id}:${[...ids].sort().join(',')}:${notes.trim()}`,
        productId: p!.id,
        name: p!.name,
        imageUrl: p!.imageUrl,
        unit: fromCents(unit),
        optionIds: ids,
        optionNames: optionNamesOf(ids, options),
        quantity: qty,
        weight: p!.soldByWeight || undefined,
        notes: notes.trim(),
      },
      hero.current,
      true,
    );
    // A foto já voa para a sacola: a tela só some (sem voltar para o cartão).
    close(false);
  }

  async function share() {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: p!.name, url });
      else await navigator.clipboard.writeText(url);
    } catch {
      /* cancelado */
    }
  }

  return (
    <article ref={page} className="pdp">
      <header className="pdp__bar" data-show={compact || undefined} aria-hidden={!compact}>
        <button
          type="button"
          className="iconbtn pdp__bar-close"
          aria-label="Fechar"
          tabIndex={compact ? 0 : -1}
          onClick={() => close()}
        >
          <ChevronDown size={22} />
        </button>
        <strong className="pdp__bar-name">{p.name}</strong>
        <span className="pdp__bar-space" aria-hidden />
      </header>

      <div className="pdp__media">
        <div ref={hero} className="pdp__hero">
          <ProductGallery photos={[p.imageUrl, ...(p.photos ?? [])]} alt={p.name} />
        </div>
        <div className="pdp__topbar">
          <button
            type="button"
            className="iconbtn iconbtn--glass"
            aria-label="Fechar"
            onClick={() => close()}
          >
            <ChevronDown size={22} className="pdp__ic-sheet" />
            <ChevronLeft size={22} className="pdp__ic-page" />
          </button>
          <span className="pdp__topbar-space" />
          <button
            type="button"
            className="iconbtn iconbtn--glass"
            aria-label="Compartilhar"
            onClick={share}
          >
            <Share2 size={18} />
          </button>
          <HeartButton
            className="iconbtn iconbtn--glass"
            on={favs.includes(p.id)}
            onToggle={() => toggleFav(p.id)}
          />
        </div>
      </div>

      <div className="pdp__panel">
        <span className="pdp__grip" aria-hidden />
        {p.badge && <span className="badge-chip">{p.badge}</span>}
        <div ref={head} className="pdp__head">
          <h1>{p.name}</h1>
          <strong>
            {price.from && <small className="pdp__from">a partir de</small>}
            {price.text}
            {p.soldByWeight && <small className="pdp__per">/kg</small>}
          </strong>
        </div>
        {p.rating && p.rating.count > 0 && p.rating.average != null && (
          <RatingChip average={p.rating.average} count={p.rating.count} />
        )}
        {p.description && <p className="pdp__desc">{p.description}</p>}
        {/* Encomenda (0.325): o item pede antecedência; o dia e a hora vêm na finalização. */}
        {!!p.minNoticeHours && menu.store.scheduling && (
          <p className="pdp__weight pdp__notice">
            <CalendarClock size={16} aria-hidden />
            Por encomenda: peça com {noticeText(p.minNoticeHours)} de antecedência. Você escolhe o
            dia e a hora ao finalizar.
          </p>
        )}
        {p.soldByWeight && (
          <WeightPicker
            rules={rules}
            grams={Math.round(qty * 1000)}
            onChange={(g, ok) => {
              setQty(g / 1000);
              setWeightOk(ok);
            }}
          />
        )}

        {p.optionGroups.map((g) => {
          const single = g.maxSelect === 1;
          const chosen = sel[g.id]?.length ?? 0;
          // Com foto em alguma opção, cada uma vira um cartão com a foto à esquerda.
          const hasImg = g.options.some((o) => !!o.imageUrl);
          const repeat = !single && !!g.allowRepeat;
          const required = g.minSelect > 0;
          const done = required && chosen >= g.minSelect;
          const late = shake && chosen < g.minSelect;
          return (
            <section
              key={g.id}
              id={`g-${g.id}`}
              role="group"
              aria-labelledby={`gl-${g.id}`}
              className="og"
              data-shake={late || undefined}
              data-missing={(required && !done) || undefined}
            >
              <div className="og__head">
                <span className="og__title">
                  <span className="og__name-g" id={`gl-${g.id}`}>
                    {g.name}
                  </span>
                  <span className="og__rule">{groupRule(g)}</span>
                </span>
                {required ? (
                  <span className={`og__tag ${done ? 'is-done' : 'is-req'}`}>
                    {done ? (
                      <>
                        <Check size={12} strokeWidth={3} /> Pronto
                      </>
                    ) : (
                      'Obrigatório'
                    )}
                  </span>
                ) : !single && chosen > 0 ? (
                  <span className="og__tag is-count" key={chosen}>
                    {chosen}/{g.maxSelect}
                  </span>
                ) : (
                  <span className="og__tag is-opt">Opcional</span>
                )}
              </div>
              {asChips(g) ? (
                <div className="og__chips" role="radiogroup" aria-label={g.name}>
                  {g.options.map((o) => {
                    const on = sel[g.id]?.includes(o.id) ?? false;
                    const out = !!o.stockOut && !on;
                    return (
                      <button
                        key={o.id}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        className="og__chip"
                        disabled={out}
                        onClick={() => toggle(g.id, o.id, true, 1)}
                      >
                        {o.name}
                        {out ? (
                          <small>Esgotado</small>
                        ) : (
                          toCents(o.priceDelta) > 0 && <small>+ {brl(o.priceDelta)}</small>
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="og__list" data-cards={hasImg || undefined}>
                  {g.options.map((o) => {
                    const count = (sel[g.id] ?? []).filter((x) => x === o.id).length;
                    const on = count > 0;
                    // Sem estoque pela ficha técnica: fica apagada (como a cheia) e não escolhe.
                    const out = !!o.stockOut && !on;
                    const full = (!single && !on && chosen >= g.maxSelect) || out;
                    const img = o.imageUrl ? (
                      <img
                        className="og__img"
                        src={sizedMedia(o.imageUrl, 320)}
                        alt=""
                        loading="lazy"
                      />
                    ) : (
                      hasImg && <span className="og__img og__img--none" aria-hidden />
                    );
                    const text = (
                      <span className="og__text">
                        <span className="og__name">{o.name}</span>
                        {o.description && <span className="og__desc">{o.description}</span>}
                        {out ? (
                          <span className="og__price">Esgotado</span>
                        ) : (
                          toCents(o.priceDelta) > 0 && (
                            <span className="og__price">+ {brl(o.priceDelta)}</span>
                          )
                        )}
                      </span>
                    );
                    // Pode repetir (3 bolas do mesmo sabor): contador com + e −.
                    if (repeat)
                      return (
                        <div
                          key={o.id}
                          className="og__row og__row--qty"
                          data-on={on || undefined}
                          data-full={full || undefined}
                        >
                          {img}
                          {text}
                          <span className="og__qty" role="group" aria-label={o.name}>
                            <button
                              type="button"
                              className="og__qbtn"
                              aria-label={`Mais ${o.name}`}
                              disabled={chosen >= g.maxSelect || out}
                              onClick={() => bump(g.id, o.id, 1, g.maxSelect)}
                            >
                              <Plus size={18} />
                            </button>
                            <span className="og__qn" aria-live="polite" key={count}>
                              {count}
                            </span>
                            <button
                              type="button"
                              className="og__qbtn"
                              aria-label={`Menos ${o.name}`}
                              disabled={!count}
                              onClick={() => bump(g.id, o.id, -1, g.maxSelect)}
                            >
                              <Minus size={18} />
                            </button>
                          </span>
                        </div>
                      );
                    return (
                      <label
                        key={o.id}
                        className="og__row"
                        data-on={on || undefined}
                        data-full={full || undefined}
                      >
                        {img}
                        {text}
                        {single ? (
                          <>
                            <input
                              type="radio"
                              name={g.id}
                              checked={on}
                              disabled={out}
                              onChange={() => toggle(g.id, o.id, true, 1)}
                            />
                            <span className="og__radio" aria-hidden />
                          </>
                        ) : (
                          <>
                            <input
                              type="checkbox"
                              checked={on}
                              disabled={full}
                              onChange={() => toggle(g.id, o.id, false, g.maxSelect)}
                            />
                            <span className="og__add" aria-hidden>
                              {on ? <Check size={16} strokeWidth={3} /> : <Plus size={18} />}
                            </span>
                          </>
                        )}
                      </label>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}

        <label className="pdp__notes">
          <span>Alguma observação?</span>
          <textarea
            rows={2}
            maxLength={200}
            placeholder="Ex.: sem cebola, ponto da carne…"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>

        {menu.community?.showOnItem && (
          <Suspense fallback={null}>
            <ProductCommunity productId={p.id} name={p.name} />
          </Suspense>
        )}
        <ProductReviews productId={p.id} />
      </div>

      <div className="addbar">
        <div className="addbar__inner">
          {p.soldByWeight ? (
            // Com tamanhos prontos, o peso é escolhido em cima (WeightPicker).
            !rules.sizes.length && <Stepper grams rules={rules} value={qty} onChange={setQty} />
          ) : (
            <Stepper value={qty} onChange={(n) => setQty(Math.max(1, n))} />
          )}
          <button
            className="cta addbar__cta"
            disabled={p.soldOut || !weightOk}
            data-pending={missing.length > 0 || undefined}
            onClick={add}
          >
            {p.soldOut ? (
              'Esgotado'
            ) : missing.length ? (
              `Escolha ${missing[0]!.name.toLowerCase()}`
            ) : (
              <>
                <span>{closed ? 'Adicionar (loja fechada)' : 'Adicionar'}</span>
                <span className="addbar__price" key={unit * qty}>
                  {brl(fromCents(multiplyCents(unit, qty)))}
                </span>
              </>
            )}
          </button>
        </div>
      </div>
    </article>
  );
}
