/**
 * Cursor com a rodinha enquanto carrega (0.352, pedido do David: "quando a gente estiver
 * carregando algo quero que o seletor do mouse fique com uma rodela carregando").
 *
 * Conta o que a pessoa está esperando: toda gravação, a leitura que começou logo depois de um
 * clique ou tecla, e a tela que está baixando. Atualização automática de fundo (lista que recarrega
 * sozinha, conferências periódicas) não conta: o cursor não pisca do nada. A rodinha só aparece
 * se a espera passar de BUSY_DELAY_MS, para não piscar em resposta rápida. `cursor: progress`
 * mantém a seta (dá para continuar clicando) com a rodinha ao lado.
 */
export const BUSY_DELAY_MS = 250;
/** Leitura que começa até este tempo depois de um toque ou tecla foi a pessoa que pediu. */
export const USER_WINDOW_MS = 1500;

let count = 0;
let timer = 0;
let lastInput = -Infinity;
let listening = false;

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function listen() {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  const mark = () => {
    lastInput = now();
  };
  window.addEventListener('pointerdown', mark, { capture: true, passive: true });
  window.addEventListener('keydown', mark, { capture: true, passive: true });
  window.addEventListener('popstate', mark);
}

function show(on: boolean) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (on) root.setAttribute('data-busy', '');
  else root.removeAttribute('data-busy');
}

/** A pessoa mexeu na tela há pouco (o que começar agora foi pedido por ela). */
export function userAsked(): boolean {
  listen();
  return now() - lastInput < USER_WINDOW_MS;
}

/** Começa uma espera; devolve a função que a termina (pode chamar mais de uma vez). */
export function beginBusy(): () => void {
  if (typeof window === 'undefined') return () => undefined;
  listen();
  count++;
  if (count === 1) {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => show(count > 0), BUSY_DELAY_MS);
  }
  let done = false;
  return () => {
    if (done) return;
    done = true;
    count = Math.max(0, count - 1);
    if (count === 0) {
      window.clearTimeout(timer);
      show(false);
    }
  };
}

/** Acompanha uma promessa com a rodinha. */
export function trackBusy<T>(p: Promise<T>): Promise<T> {
  const end = beginBusy();
  p.then(end, end);
  return p;
}

/** Só para os testes: volta ao começo. */
export function resetBusy() {
  count = 0;
  lastInput = -Infinity;
  if (typeof window !== 'undefined') window.clearTimeout(timer);
  show(false);
}
