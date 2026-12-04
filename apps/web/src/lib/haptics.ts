/**
 * Vibração no toque (0.319, pedido do David: "quero que tenha sensitive touch quando tocar nos
 * ícones e tudo mais... crie diferentes tipos de vibração, para cada ocasião").
 *
 * - Android (Chrome): `navigator.vibrate` com um desenho próprio para cada ocasião.
 * - iPhone: o Safari não tem `navigator.vibrate`. Desde o iOS 18, tocar num interruptor
 *   (`<input type="checkbox" switch>`) dá o "tique" do sistema, e o clique num <label> dele feito
 *   por código, dentro de um toque da pessoa, também. Cada ocasião vira uma sequência de tiques
 *   (um, dois ou três, com intervalos diferentes). iPhone mais antigo: não faz nada.
 *
 * `installHaptics()` liga o tique leve em todo botão, link, aba e caixinha tocados no celular;
 * quem tem uma ocasião própria (curtir, adicionar, enviar, erro) chama `haptic(tipo)` no próprio
 * toque e o tique geral daquele toque não repete.
 */

export type HapticKind =
  /** toque comum em botão, ícone, aba */
  | 'tap'
  /** escolher uma opção (aba, chip, rádio, interruptor) */
  | 'select'
  /** curtir (coração) */
  | 'like'
  /** item foi para a sacola */
  | 'add'
  /** comentário, mensagem ou pedido enviado */
  | 'send'
  /** deu certo (pedido feito, pago, salvo) */
  | 'success'
  /** atenção (apagar, limite, falta escolher) */
  | 'warning'
  /** deu errado */
  | 'error'
  /** toque forte (abrir algo grande, puxar para recarregar) */
  | 'heavy';

/** Desenho de cada ocasião no Android: vibra, pausa, vibra (ms). */
export const ANDROID_PATTERN: Record<HapticKind, number | number[]> = {
  tap: 8,
  select: 5,
  like: [8, 45, 14],
  add: [12, 55, 20],
  send: 14,
  success: [14, 70, 22],
  warning: [24, 90, 24],
  error: [30, 60, 30, 60, 40],
  heavy: 32,
};

/** Desenho no iPhone: quando cada tique acontece (ms desde o toque). */
export const IOS_TICKS: Record<HapticKind, number[]> = {
  tap: [0],
  select: [0],
  like: [0, 90],
  add: [0, 110],
  send: [0],
  success: [0, 120],
  warning: [0, 160],
  error: [0, 90, 180],
  heavy: [0, 40],
};

let lastAt = 0;
let probe: HTMLLabelElement | null = null;

function coarse() {
  return typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
}

function canVibrate() {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

/** O interruptor escondido do iPhone (fica fora da árvore de acessibilidade). */
function iosTick() {
  if (!probe) {
    const label = document.createElement('label');
    label.setAttribute('aria-hidden', 'true');
    label.dataset.haptic = '';
    label.style.display = 'none';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.tabIndex = -1;
    label.appendChild(input);
    document.head.appendChild(label);
    probe = label;
  }
  probe.click();
}

/** Vibra com o desenho da ocasião. Sem suporte (computador, iPhone antigo): não faz nada. */
export function haptic(kind: HapticKind = 'tap') {
  if (typeof window === 'undefined') return;
  lastAt = performance.now();
  try {
    if (canVibrate()) {
      navigator.vibrate(ANDROID_PATTERN[kind]);
      return;
    }
    if (!coarse()) return;
    for (const at of IOS_TICKS[kind]) {
      if (at === 0) iosTick();
      else window.setTimeout(iosTick, at);
    }
  } catch {
    /* sem vibração */
  }
}

/** O que recebe o tique geral no toque. */
const TAPPABLE =
  'button, a[href], [role="button"], [role="tab"], [role="switch"], [role="menuitem"], [role="option"], summary, input[type="checkbox"], input[type="radio"], label';
const SELECT =
  '[role="tab"], [role="switch"], [role="option"], input[type="checkbox"], input[type="radio"], label';

/** Liga o tique leve em todo toque de botão no celular. Devolve a função que desliga (testes). */
export function installHaptics(): () => void {
  if (typeof document === 'undefined') return () => {};
  const onClick = (e: MouseEvent) => {
    if (!coarse()) return;
    const t = e.target as Element | null;
    // O próprio clique do interruptor escondido (iPhone) volta para cá: ignora.
    if (!t || t.closest?.('[data-haptic]')) return;
    // Uma ocasião própria já vibrou neste toque (ou o <label> já vibrou e o clique chegou de novo
    // no campo dele).
    if (performance.now() - lastAt < 80) return;
    const el = t.closest?.(TAPPABLE);
    if (!el || (el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true')
      return;
    haptic(el.matches(SELECT) ? 'select' : 'tap');
  };
  document.addEventListener('click', onClick);
  return () => document.removeEventListener('click', onClick);
}
