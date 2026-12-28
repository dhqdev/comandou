import {
  DEFAULT_WEIGHT_RULES,
  formatGrams,
  kgToGrams,
  stepGrams,
  type WeightRules,
} from '@comandou/shared';
import { ChevronLeft, Heart, Minus, Plus, Trash2 } from 'lucide-react';
import { ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { type MediaWidth, mediaSizes, mediaSrcSet, sizedMedia } from '../../lib/media-size';
import { initials } from './store';
import { useStore } from './context';
import { menuPathOf } from './social-home';

/**
 * Fotos que já apareceram nesta visita: voltam na hora, sem o fade de novo. Antes, cada volta ao
 * cardápio montava as fotos em "carregando" e todas piscavam (sumiam e voltavam) de uma vez.
 */
const shown = new Set<string>();
/** Marca a foto que está na tela: só nela o brilho de "carregando" roda (public.css). */
const watcher =
  typeof IntersectionObserver === 'undefined'
    ? null
    : new IntersectionObserver(
        (entries) => {
          for (const e of entries) e.target.toggleAttribute('data-onscreen', e.isIntersecting);
        },
        // Encostada na borda (a próxima foto da galeria) não conta como na tela.
        { threshold: 0.01 },
      );
/** Fotos (de `fit="whole"`) que são bem mais largas ou altas que o quadro: lembradas na visita. */
const offShape = new Map<string, boolean>();

/**
 * A foto foge muito do formato do quadro (lanche deitado num quadro em pé 4:5)? Mais de 1,3× já
 * cortava metade do prato no celular: aí ela aparece inteira, com o fundo desfocado dela mesma.
 */
export function photoOffShape(imgW: number, imgH: number, boxW: number, boxH: number): boolean {
  if (!imgW || !imgH || !boxW || !boxH) return false;
  const r = imgW / imgH / (boxW / boxH);
  return r > 1.3 || r < 1 / 1.3;
}

/**
 * Foto com proporção fixa, carregamento preguiçoso, fade-in e plano B com iniciais. Pede a
 * miniatura de 640 px (`w`): cartões, listas e logos não baixam a original de até 1600 px. Só a
 * foto grande (galeria do produto, capa) passa `w="full"`.
 */
export function Photo({
  src: original,
  alt,
  ratio = '1 / 1',
  className = '',
  eager,
  w = 640,
  glyph,
  fit = 'cover',
  sizes,
}: {
  src: string | null;
  alt: string;
  ratio?: string;
  className?: string;
  eager?: boolean;
  w?: MediaWidth | 'full';
  /** Sem foto: o desenho da comida (food-glyph.ts) no lugar das iniciais. */
  glyph?: string | null;
  /**
   * `whole`: foto muito mais larga ou alta que o quadro aparece inteira sobre o fundo desfocado
   * dela (feed e galeria do produto), em vez do zoom que cortava a comida. `cover` (padrão)
   * preenche o quadro.
   */
  fit?: 'cover' | 'whole';
  /** Quanto a foto ocupa na tela (`sizes` do `srcset`); sem ele, um palpite pelo `w`. */
  sizes?: string;
}) {
  const src = w === 'full' ? original : sizedMedia(original, w);
  // Foto grande cuja miniatura já apareceu (o cartão que abriu o produto): a miniatura fica por
  // baixo enquanto a original chega, em vez do quadro vazio.
  const thumb = w === 'full' || w === 1080 ? sizedMedia(original, 640) : null;
  const preview = thumb && thumb !== src && shown.has(thumb) ? thumb : null;
  const [state, setState] = useState<'loading' | 'ok' | 'error'>(
    !src ? 'error' : shown.has(src) ? 'ok' : 'loading',
  );
  // Já estava pronta antes de aparecer (cache): entra sem a transição.
  const [instant, setInstant] = useState(!!src && shown.has(src));
  const img = useRef<HTMLImageElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [whole, setWhole] = useState(() => fit === 'whole' && !!src && !!offShape.get(src));
  // Foto grande (1080 ou a original): no tablet e no computador de tela 2× entra a original também.
  const srcSet = mediaSrcSet(original, w === 'full' || w === 1080);
  const measure = (el: HTMLImageElement | null) => {
    if (fit !== 'whole' || !el || !src || !box.current) return;
    const off = photoOffShape(
      el.naturalWidth,
      el.naturalHeight,
      box.current.clientWidth,
      box.current.clientHeight,
    );
    offShape.set(src, off);
    setWhole(off);
  };
  const first = useRef(true);
  useLayoutEffect(() => {
    // Troca de foto: volta a carregar. Na montagem, a foto pode já ter vindo do cache.
    if (!first.current) {
      setState(!src ? 'error' : shown.has(src) ? 'ok' : 'loading');
      setInstant(!!src && shown.has(src));
      setWhole(fit === 'whole' && !!src && !!offShape.get(src));
    }
    first.current = false;
    if (src && img.current?.complete && img.current.naturalWidth) {
      shown.add(src);
      setState('ok');
      setInstant(true);
      measure(img.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);
  useEffect(() => {
    const el = box.current;
    if (!watcher || !el || state !== 'loading') return;
    watcher.observe(el);
    return () => {
      watcher.unobserve(el);
      el.removeAttribute('data-onscreen');
    };
  }, [state]);
  return (
    <div
      ref={box}
      className={`ph ${className}`}
      style={{ aspectRatio: ratio }}
      data-state={state}
      data-instant={instant || undefined}
      data-fit={whole ? 'whole' : undefined}
    >
      {whole && state === 'ok' && (
        <img
          className="ph__bg"
          src={sizedMedia(original, 320) ?? undefined}
          alt=""
          aria-hidden
          draggable={false}
        />
      )}
      {preview && state === 'loading' && (
        <img className="ph__preview" src={preview} alt="" aria-hidden draggable={false} />
      )}
      {src && state !== 'error' && (
        <img
          ref={img}
          src={src}
          srcSet={srcSet}
          sizes={
            srcSet
              ? sizes
                ? eager
                  ? sizes
                  : `auto, ${sizes}`
                : mediaSizes(w, !eager)
              : undefined
          }
          alt={alt}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          // A primeira foto da tela chega antes das outras.
          {...(eager ? { fetchPriority: 'high' as const } : {})}
          draggable={false}
          onLoad={(e) => {
            shown.add(src);
            setState('ok');
            measure(e.currentTarget);
          }}
          onError={() => setState('error')}
        />
      )}
      {state === 'error' && (
        <span className="ph__fallback" data-glyph={glyph ? '' : undefined} aria-hidden>
          {glyph || initials(alt)}
        </span>
      )}
    </div>
  );
}

export function Stepper({
  value,
  onChange,
  min = 1,
  size = 'md',
  grams,
  rules = DEFAULT_WEIGHT_RULES,
}: {
  value: number;
  onChange(n: number): void;
  min?: number;
  size?: 'sm' | 'md';
  /** Item vendido por peso: `value` é o peso em kg e os botões seguem `rules`. */
  grams?: boolean;
  /** Regra de peso do item (tamanhos, faixa e passo); sem ela, 100 g a 5 kg de 50 em 50 g. */
  rules?: WeightRules;
}) {
  if (grams) {
    const g = kgToGrams(value);
    const down = stepGrams(g, -1, rules);
    const up = stepGrams(g, 1, rules);
    // Na sacola (min 0) o − no menor peso tira o item.
    const canRemove = min === 0 && down === null;
    return (
      <div className={`stepper stepper--${size} stepper--weight`}>
        <button
          type="button"
          aria-label={canRemove ? 'Tirar da sacola' : 'Menos peso'}
          onClick={() => (down !== null ? onChange(down / 1000) : canRemove && onChange(0))}
          disabled={!canRemove && down === null}
        >
          {canRemove ? <Trash2 size={15} /> : <Minus size={15} />}
        </button>
        <span aria-live="polite" key={g} className="stepper__n">
          {formatGrams(g)}
        </span>
        <button
          type="button"
          aria-label="Mais peso"
          disabled={up === null}
          onClick={() => up !== null && onChange(up / 1000)}
        >
          <Plus size={15} />
        </button>
      </div>
    );
  }
  return (
    <div className={`stepper stepper--${size}`}>
      <button
        type="button"
        aria-label="Diminuir"
        onClick={() => onChange(Math.max(min - 1, value - 1))}
        disabled={value <= min - 1}
      >
        {value <= 1 && min === 0 ? <Trash2 size={15} /> : <Minus size={15} />}
      </button>
      <span aria-live="polite" key={value} className="stepper__n">
        {value}
      </span>
      <button type="button" aria-label="Aumentar" onClick={() => onChange(Math.min(50, value + 1))}>
        <Plus size={15} />
      </button>
    </div>
  );
}

/** Interruptor (liga/desliga) com o input nativo por baixo: teclado e leitor de tela funcionam. */
export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange(v: boolean): void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <span className="sfswitch">
      <input
        type="checkbox"
        role="switch"
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="sfswitch__track" aria-hidden />
    </span>
  );
}

export function Field({
  label,
  children,
  wide,
  hint,
  className,
}: {
  label: string;
  children: ReactNode;
  wide?: boolean;
  hint?: ReactNode;
  /** Classe extra (posição do campo na grade do notebook). */
  className?: string;
}) {
  return (
    <label className={['f', wide && 'f--wide', className].filter(Boolean).join(' ')}>
      <span>{label}</span>
      {children}
      {hint && <small className="f__hint">{hint}</small>}
    </label>
  );
}

/** Coração de favorito com "pulo" ao marcar. */
export function HeartButton({
  on,
  onToggle,
  className = '',
}: {
  on: boolean;
  onToggle(): void;
  className?: string;
}) {
  const { rules } = useStore();
  // Quantas vezes a pessoa tocou: o coração só pula no toque (antes pulava toda vez que a lista
  // aparecia, em todos os favoritos de uma vez).
  const [taps, setTaps] = useState(0);
  // Cardápio da mesa não tem favoritos (store-rules.ts).
  if (!rules.favorites) return null;
  return (
    <button
      type="button"
      className={`heart ${className}`}
      data-on={on || undefined}
      data-pop={(on && taps > 0) || undefined}
      aria-pressed={on}
      aria-label={on ? 'Tirar dos favoritos' : 'Favoritar'}
      onClick={(e) => {
        e.stopPropagation();
        setTaps((n) => n + 1);
        onToggle();
      }}
    >
      <Heart key={taps} size={18} />
    </button>
  );
}

/** Topo das telas internas: voltar + título. */
export function ScreenHeader({
  title,
  back = '/pedir',
  actions,
}: {
  title: ReactNode;
  back?: string;
  actions?: ReactNode;
}) {
  const navigate = useNavigate();
  return (
    <header className="screen-head">
      <button
        type="button"
        className="iconbtn"
        aria-label="Voltar"
        onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate(back))}
      >
        <ChevronLeft size={20} />
      </button>
      <h1>{title}</h1>
      <div className="screen-head__actions">{actions}</div>
    </header>
  );
}

/** Link para o cardápio: `/pedir` ou, com o Início novo ligado, `/pedir/cardapio` (0.289). */
export function MenuLink({ className, children }: { className?: string; children: ReactNode }) {
  const { menu } = useStore();
  return (
    <Link className={className} to={menuPathOf(menu)}>
      {children}
    </Link>
  );
}
