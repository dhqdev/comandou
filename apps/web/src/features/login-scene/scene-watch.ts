import { moodOf, Pt, SceneMood } from './scene-motion';

/**
 * Lê a tela de entrada para os personagens 3D: campo com o foco (texto, senha escondida ou à
 * mostra), PIN e código sendo digitados, erro novo, cada tecla e o Entrar. Nada do que se digita
 * é guardado: só mede onde está o cursor do campo (para onde olhar), e a senha vira bolinhas antes.
 */
export interface SceneEvents {
  mood(m: SceneMood): void;
  /** Ponto da tela (pixels da janela) para onde olhar, ou null. */
  look(p: Pt | null): void;
  key(): void;
  cheer(): void;
}

const TEXT_TYPES = new Set(['text', 'email', 'tel', 'number', 'search', 'url', 'password', '']);
/** Erros das telas de entrada (sistema e cardápio). */
export const ERROR_SEL =
  '.cm-alert--danger, .pinpad__dots.is-wrong, .otp.is-wrong, .form-error, [role="alert"]';
/** Senha das telas de entrada (o olho de mostrar fica dentro). */
const PASSWORD_SEL = '.login__password, .auth__input';

/** Campo de digitação com o foco dentro da tela e que tipo ele é. */
export function focusedField(root: HTMLElement): {
  input: HTMLInputElement | null;
  kind: 'text' | 'password' | 'shown' | null;
} {
  const a = document.activeElement as HTMLElement | null;
  if (!a || !root.contains(a)) return { input: null, kind: null };
  const wrap = a.closest(PASSWORD_SEL);
  if (wrap) {
    const input = wrap.querySelector('input');
    // Só é senha o campo que é (ou foi) de senha: o olho troca o type para text.
    if (input && (input.type === 'password' || input.dataset.wasPassword === '1')) {
      input.dataset.wasPassword = '1';
      return { input, kind: input.type === 'password' ? 'password' : 'shown' };
    }
  }
  if (a instanceof HTMLInputElement && TEXT_TYPES.has(a.type)) {
    if (a.type === 'password') a.dataset.wasPassword = '1';
    return {
      input: a,
      kind: a.type === 'password' ? 'password' : a.dataset.wasPassword === '1' ? 'shown' : 'text',
    };
  }
  return { input: null, kind: null };
}

let measure: CanvasRenderingContext2D | null | undefined;

/** Onde está o cursor do campo, na tela (a senha conta como bolinhas). */
export function caretPoint(input: HTMLInputElement): Pt {
  const r = input.getBoundingClientRect();
  const cs = getComputedStyle(input);
  const padL = parseFloat(cs.paddingLeft) || 0;
  const padR = parseFloat(cs.paddingRight) || 0;
  const len = (input.value ?? '').length;
  const text = input.type === 'password' ? '•'.repeat(len) : (input.value ?? '');
  let pos = len;
  try {
    if (input.selectionStart != null) pos = input.selectionStart;
  } catch {
    // e-mail e número não têm seleção: o cursor fica no fim.
  }
  let w = pos * 8;
  try {
    if (measure === undefined) measure = document.createElement('canvas').getContext('2d');
    if (measure) {
      measure.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      w = measure.measureText(text.slice(0, pos)).width;
    }
  } catch {
    measure = null;
  }
  const x = r.left + padL + Math.max(0, Math.min(w - input.scrollLeft, r.width - padL - padR));
  return { x, y: r.top + r.height / 2 };
}

/** Liga a tela `host` aos personagens. Devolve a função que desliga tudo. */
export function watchLoginScreen(host: HTMLElement, ev: SceneEvents): () => void {
  let oopsUntil = 0;
  let mood: SceneMood | null = null;
  let pointer: (Pt & { t: number }) | null = null;
  const timers = new Set<number>();
  const later = (fn: () => void, ms: number) => {
    const t = window.setTimeout(() => {
      timers.delete(t);
      fn();
    }, ms);
    timers.add(t);
  };

  const refreshLook = () => {
    const f = focusedField(host);
    if (f.input && f.kind === 'text') return ev.look(caretPoint(f.input));
    if (pointer && Date.now() - pointer.t < 4000) return ev.look(pointer);
    ev.look(null);
  };

  const evaluate = () => {
    const f = focusedField(host);
    const next = moodOf({
      field: f.kind,
      pin: !!host.querySelector('.pinpad__dot.is-on'),
      oops: oopsUntil > Date.now(),
    });
    if (next !== mood) {
      mood = next;
      ev.mood(next);
    }
    refreshLook();
  };

  let errors = new Set(host.querySelectorAll(ERROR_SEL));
  const observer = new MutationObserver(() => {
    const now = new Set(host.querySelectorAll(ERROR_SEL));
    for (const e of now)
      if (!errors.has(e) && (e.textContent ?? '').trim() !== '' && !e.closest('.cm-toast')) {
        oopsUntil = Date.now() + 1800;
        later(evaluate, 1850);
        break;
      }
    // PIN e código errados não têm texto: entram pela classe.
    for (const e of now)
      if (!errors.has(e) && e.matches('.pinpad__dots.is-wrong, .otp.is-wrong')) {
        oopsUntil = Date.now() + 1800;
        later(evaluate, 1850);
      }
    errors = now;
    evaluate();
  });
  observer.observe(host, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['class', 'type'],
  });

  const onFocus = () => later(evaluate, 0);
  const onInput = () => {
    ev.key();
    refreshLook();
  };
  const onSubmit = () => {
    ev.cheer();
    later(evaluate, 0);
  };
  const onPointer = (e: PointerEvent) => {
    pointer = { x: e.clientX, y: e.clientY, t: Date.now() };
    if (mood === 'idle') refreshLook();
  };
  host.addEventListener('focusin', onFocus);
  host.addEventListener('focusout', onFocus);
  host.addEventListener('input', onInput);
  host.addEventListener('keyup', refreshLook);
  host.addEventListener('click', onFocus);
  host.addEventListener('submit', onSubmit, true);
  window.addEventListener('pointermove', onPointer, { passive: true });
  evaluate();

  return () => {
    observer.disconnect();
    host.removeEventListener('focusin', onFocus);
    host.removeEventListener('focusout', onFocus);
    host.removeEventListener('input', onInput);
    host.removeEventListener('keyup', refreshLook);
    host.removeEventListener('click', onFocus);
    host.removeEventListener('submit', onSubmit, true);
    window.removeEventListener('pointermove', onPointer);
    for (const t of timers) window.clearTimeout(t);
  };
}
