import { RefObject, useEffect, useRef, useState } from 'react';
import { BRAND_CACHED_EVENT, cachedBranding, type LoginSceneLook } from '../../design-system';
import type { LoginStage } from './mascots3d';
import type { SceneMode } from './scene-motion';
import { watchLoginScreen } from './scene-watch';
import './login-scene.css';

/**
 * Cena das telas de entrada (0.372): foto de fundo do restaurante (ou a padrão do Comandou) e os
 * personagens 3D por cima, que olham o que se digita, tampam os olhos na senha e pulam no Entrar.
 * Usada pelo login do sistema (`AuthShell`) e pelo login do cardápio (`AccountScreens`).
 */

/** Fundo padrão: cena de restaurante desfocada, feita em `apps/web/tools/login-scene` (cena.html + pos.py). */
export const DEFAULT_SCENE = {
  wide: '/login/cena-larga.webp',
  tall: '/login/cena-alta.webp',
} as const;

const NO_LOOK: LoginSceneLook = {
  wideUrl: null,
  tallUrl: null,
  mascots: true,
  title: null,
  text: null,
  menuTitle: null,
  menuText: null,
};

/** Como o restaurante quer a tela de entrada (guardado com a identidade da loja). */
export function useLoginLook(): LoginSceneLook {
  const read = () => ({ ...NO_LOOK, ...(cachedBranding()?.loginScene ?? {}) });
  const [look, setLook] = useState(read);
  useEffect(() => {
    const sync = () => setLook(read());
    window.addEventListener(BRAND_CACHED_EVENT, sync);
    return () => window.removeEventListener(BRAND_CACHED_EVENT, sync);
  }, []);
  return look;
}

/** Foto de fundo, deitada no computador e em pé no celular, com o escurecido por cima. */
export function SceneBackdrop({ look, className }: { look: LoginSceneLook; className?: string }) {
  const wide = look.wideUrl ?? (look.tallUrl ? null : DEFAULT_SCENE.wide);
  const tall = look.tallUrl ?? (look.wideUrl ? null : DEFAULT_SCENE.tall);
  const [loaded, setLoaded] = useState(false);
  return (
    <div className={`lscene-bg ${className ?? ''}`} aria-hidden data-loaded={loaded || undefined}>
      <picture>
        {tall && wide && <source media="(max-aspect-ratio: 4/5)" srcSet={tall} />}
        <img
          src={(wide ?? tall)!}
          alt=""
          decoding="async"
          // A foto é o fundo inteiro da primeira tela: vem antes do resto.
          fetchPriority="high"
          onLoad={() => setLoaded(true)}
        />
      </picture>
    </div>
  );
}

const canWebGl = () => {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
};

/**
 * Palco 3D por cima da tela `root`, recortado no cartão `card` (o que fica atrás do cartão não
 * aparece; as mãos do Touco, na frente, seguram a borda). `side`: computador, com os personagens
 * num balcão ao lado. O three.js só baixa aqui, depois da primeira tela.
 */
export function SceneStage({
  root,
  card,
  mode,
  ceiling,
  on = true,
}: {
  root: RefObject<HTMLElement | null>;
  /** O cartão (ou como achá-lo: no cardápio ele troca a cada passo do login). */
  card: RefObject<HTMLElement | null> | (() => HTMLElement | null);
  mode: SceneMode;
  /** O que fica em cima do cartão (a frase): o Touco encolhe para não cobri-lo. */
  ceiling?: () => Element | null | undefined;
  on?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const cardRef = useRef(card);
  cardRef.current = card;
  const ceilingRef = useRef(ceiling);
  ceilingRef.current = ceiling;
  const remeasure = useRef<() => void>(() => undefined);

  useEffect(() => remeasure.current(), [mode]);

  useEffect(() => {
    const host = root.current;
    const cv = canvas.current;
    if (!on || !host || !cv || !canWebGl()) return;
    let dead = false;
    let stage: LoginStage | null = null;
    let off = () => undefined as void;
    const reduced = !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    void import('./mascots3d').then(({ LoginStage: Stage }) => {
      if (dead) return;
      try {
        stage = new Stage(cv, reduced);
      } catch {
        return; // sem WebGL de verdade: fica só a foto
      }
      const s = stage;
      let hostBox = host.getBoundingClientRect();
      let seen: HTMLElement | null = null;
      let last = '';
      const ro = new ResizeObserver(() => measure());
      const measure = () => {
        const c0 = cardRef.current;
        const box = typeof c0 === 'function' ? c0() : c0.current;
        hostBox = host.getBoundingClientRect();
        if (!box || hostBox.width < 10 || hostBox.height < 10) return;
        if (box !== seen) {
          if (seen) ro.unobserve(seen);
          ro.observe(box);
          seen = box;
        }
        const c = box.getBoundingClientRect();
        const top = ceilingRef.current?.();
        const topBox = top && top.getClientRects().length ? top.getBoundingClientRect() : null;
        const input = {
          w: hostBox.width,
          h: hostBox.height,
          card: { x: c.left - hostBox.left, y: c.top - hostBox.top, w: c.width, h: c.height },
          radius: parseFloat(getComputedStyle(box).borderTopLeftRadius) || 24,
          mode: modeRef.current,
          ceiling: topBox && topBox.bottom <= c.top ? Math.round(topBox.bottom - hostBox.top) : 0,
        };
        // A cada mudança na tela mede de novo, mas só refaz o palco se algo mudou de fato.
        const key = JSON.stringify(input);
        if (key === last) return;
        last = key;
        s.resize(input);
      };
      remeasure.current = measure;
      measure();
      ro.observe(host);
      let pending = 0;
      const mo = new MutationObserver(() => {
        if (pending) return;
        pending = window.requestAnimationFrame(() => {
          pending = 0;
          measure();
        });
      });
      mo.observe(host, { childList: true, subtree: true });
      // A frase e o cartão entram deslizando: mede de novo quando param.
      host.addEventListener('animationend', measure);
      const unwatch = watchLoginScreen(host, {
        mood: (m) => s.mood(m),
        look: (p) => {
          hostBox = host.getBoundingClientRect();
          s.look(p ? { x: p.x - hostBox.left, y: p.y - hostBox.top } : null);
        },
        key: () => s.key(),
        cheer: () => s.cheer(),
      });
      const onVis = () => s.pause(document.hidden);
      document.addEventListener('visibilitychange', onVis);
      const io = new IntersectionObserver(([e]) => s.pause(!e?.isIntersecting || document.hidden));
      io.observe(cv);
      window.requestAnimationFrame(() => !dead && setReady(true));
      off = () => {
        ro.disconnect();
        mo.disconnect();
        host.removeEventListener('animationend', measure);
        if (pending) window.cancelAnimationFrame(pending);
        io.disconnect();
        unwatch();
        document.removeEventListener('visibilitychange', onVis);
        s.dispose();
      };
    });
    return () => {
      dead = true;
      remeasure.current = () => undefined;
      off();
    };
  }, [on, root]);

  if (!on) return null;
  return <canvas ref={canvas} className="lscene" data-ready={ready || undefined} aria-hidden />;
}
