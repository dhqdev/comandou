import Lenis from 'lenis';
import { useEffect, useRef, type RefObject } from 'react';

/**
 * Rolagem do site público: suave no computador (Lenis, só com mouse ou trackpad; no toque fica a
 * rolagem nativa do aparelho) e cenas ligadas à rolagem. Cada cena só escreve variáveis CSS
 * (`--p` de 0 a 1) e o CSS move tudo com transform e opacity. Um único laço por quadro, e só
 * quando a página rola ou muda de tamanho. Com "reduzir movimento" nada disso liga.
 */

export const calmMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n);

interface Scene {
  els: HTMLElement[];
  apply: (rects: DOMRect[], vh: number) => void;
}

const scenes = new Set<Scene>();
let queued = 0;
let lenis: Lenis | null = null;

function run() {
  queued = 0;
  const vh = window.innerHeight;
  const list = [...scenes];
  // Primeiro mede tudo e depois escreve: medir no meio das escritas força o navegador a refazer a
  // página várias vezes no mesmo quadro.
  const rects = list.map((s) => s.els.map((el) => el.getBoundingClientRect()));
  list.forEach((s, i) => s.apply(rects[i]!, vh));
}

function schedule() {
  if (!queued) queued = requestAnimationFrame(run);
}

/** Registra uma cena: `apply` recebe a posição dos elementos na tela a cada quadro de rolagem. */
function useScene(
  getEls: () => (HTMLElement | null | undefined)[],
  apply: Scene['apply'],
  deps: unknown[] = [],
) {
  useEffect(() => {
    if (calmMotion()) return;
    const els = getEls().filter((x): x is HTMLElement => !!x);
    if (!els.length) return;
    const scene: Scene = { els, apply };
    scenes.add(scene);
    schedule();
    return () => {
      scenes.delete(scene);
    };
  }, deps);
}

/**
 * Progresso de um elemento pela tela, em `--p` no próprio elemento.
 * - `enter`: 0 quando o topo aparece embaixo, 1 quando chega a `until` da altura da tela.
 * - `pin`: seção alta com conteúdo preso (sticky): 0 no início, 1 quando o fim chega embaixo.
 * - `leave`: 0 com o elemento no lugar, 1 quando ele saiu inteiro por cima.
 * - `reveal`: 0 quando o topo aparece embaixo, 1 quando o elemento inteiro já está na tela.
 */
export function useScrollProgress<T extends HTMLElement>(
  mode: 'enter' | 'pin' | 'leave' | 'reveal',
  until = 0.35,
): RefObject<T | null> {
  const ref = useRef<T>(null);
  useScene(
    () => [ref.current],
    ([r], vh) => {
      if (!r) return;
      const p =
        mode === 'enter'
          ? (vh - r.top) / (vh * (1 - until))
          : mode === 'pin'
            ? -r.top / Math.max(1, r.height - vh)
            : mode === 'reveal'
              ? (vh - r.top) / Math.max(1, r.height)
              : -r.top / Math.max(1, r.height);
      ref.current?.style.setProperty('--p', clamp01(p).toFixed(4));
    },
  );
  return ref;
}

/** Barra de leitura no topo: `--p` de 0 a 1 em toda a página (funciona em qualquer navegador). */
export function useReadingBar<T extends HTMLElement>(): RefObject<T | null> {
  const ref = useRef<T>(null);
  useScene(
    () => [document.documentElement],
    ([r], vh) => {
      if (!r) return;
      ref.current?.style.setProperty(
        '--p',
        clamp01(-r.top / Math.max(1, r.height - vh)).toFixed(4),
      );
    },
  );
  return ref;
}

/** Liga a rolagem suave (computador) e o laço das cenas. Use uma vez, na raiz do site. */
export function useSmoothScroll() {
  useEffect(() => {
    if (calmMotion()) return;
    const onScroll = () => schedule();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    // Só com mouse ou trackpad: no celular a rolagem nativa já é a melhor.
    if (window.matchMedia('(pointer: fine)').matches) {
      lenis = new Lenis({
        autoRaf: true,
        lerp: 0.11,
        wheelMultiplier: 0.95,
        // Links do menu (#preco etc.): o Lenis desconta scroll-margin e scroll-padding juntos;
        // somamos de volta um deles para a seção parar logo abaixo do menu.
        anchors: { offset: 72 },
        allowNestedScroll: true,
        // Janela aberta (<dialog>) ou campo de texto: a rolagem é deles, não da página.
        prevent: (node) =>
          !!document.querySelector('dialog[open]') ||
          !!node.closest?.('textarea, [data-lenis-prevent]'),
      });
    }
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      lenis?.destroy();
      lenis = null;
    };
  }, []);
}

/**
 * Rola até uma seção do site (`#preco`) pelo mesmo caminho dos links do menu: com o Lenis ligado,
 * pela rolagem suave dele (mesma folga do menu); sem ele, pela do navegador.
 */
export function scrollToSection(hash: string) {
  const el = document.querySelector<HTMLElement>(hash);
  if (!el && hash !== '#topo') return;
  if (lenis) {
    lenis.scrollTo(hash === '#topo' ? 0 : el!, { offset: hash === '#topo' ? 0 : 72 });
    return;
  }
  const behavior = calmMotion() ? 'auto' : 'smooth';
  if (hash === '#topo') window.scrollTo({ top: 0, behavior });
  else el!.scrollIntoView({ behavior, block: 'start' });
}
