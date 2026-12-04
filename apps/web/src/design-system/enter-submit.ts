/**
 * Enter confirma em todas as telas (0.326). Num campo de uma janela (Modal ou Sheet), Enter aperta
 * o botão principal do rodapé; num cartão de configuração com um único botão principal (Salvar),
 * aperta esse botão; num formulário, envia o formulário.
 *
 * Campo de várias linhas (textarea): no computador, Enter também confirma e Ctrl+Shift+Enter (ou
 * Cmd+Shift+Enter, ou Shift+Enter) pula linha. No celular e no tablet o Enter do teclado da tela
 * continua pulando linha: lá não há Ctrl nem Shift para isso.
 *
 * Quem já trata o Enter (chat que envia, busca que escolhe o primeiro item) chama
 * `preventDefault()` e este atalho fica de fora. Para desligar num pedaço da tela:
 * `data-enter="off"`; para um textarea que sempre pula linha: `data-enter="newline"`.
 */

const TEXT_INPUTS = new Set([
  'text',
  'email',
  'tel',
  'number',
  'password',
  'search',
  'url',
  'date',
  'time',
  'datetime-local',
  'month',
]);

/** Busca e filtro: Enter ali nunca confirma a janela (a venda não fecha ao buscar um produto). */
const SEARCHY = /\b(busca|buscar|pesquis|procur|filtr)/i;
export function isSearchField(el: HTMLInputElement) {
  if (el.type === 'search' || el.getAttribute('role') === 'searchbox') return true;
  if (el.getAttribute('enterkeyhint') === 'search') return true;
  const hint = `${el.getAttribute('aria-label') ?? ''} ${el.placeholder ?? ''} ${el.name ?? ''}`;
  return SEARCHY.test(hint);
}

/** Botões que confirmam, do mais forte para o mais fraco (o último visível vence no rodapé). */
const PRIMARY = 'button.cm-btn--primary, button.cm-btn--danger';

function visible(el: HTMLElement) {
  return el.offsetParent !== null || el.getClientRects().length > 0;
}

function usable(b: HTMLButtonElement) {
  return !b.disabled && b.getAttribute('aria-disabled') !== 'true' && visible(b);
}

/** Computador (mouse e teclado físico): no toque, Enter no textarea pula linha. */
function finePointer() {
  return (
    typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches
  );
}

/** O botão principal do rodapé desta janela (não o de uma janela aberta dentro dela). */
function dialogPrimary(dialog: HTMLDialogElement): HTMLButtonElement | null {
  const footer = Array.from(
    dialog.querySelectorAll<HTMLElement>('.cm-modal__footer, .cm-sheet__footer'),
  ).find((f) => f.closest('dialog') === dialog);
  if (!footer) return null;
  const all = Array.from(footer.querySelectorAll<HTMLButtonElement>(PRIMARY)).filter(usable);
  return all[all.length - 1] ?? null;
}

/** Cartão (Ajustes, Loja online...) com um único botão principal: é ele que o Enter aperta. */
function cardPrimary(from: HTMLElement): HTMLButtonElement | null {
  const card = from.closest<HTMLElement>('.cm-card, [data-enter-scope]');
  if (!card || card.closest('dialog') !== from.closest('dialog')) return null;
  const all = Array.from(card.querySelectorAll<HTMLButtonElement>(PRIMARY)).filter(
    (b) => usable(b) && b.closest('.cm-card, [data-enter-scope]') === card,
  );
  return all.length === 1 ? all[0]! : null;
}

/** Pula uma linha onde está o cursor (o React recebe o input normalmente). */
function insertNewline(el: HTMLTextAreaElement | HTMLElement) {
  if (document.execCommand?.('insertText', false, '\n')) return;
  if (el instanceof HTMLTextAreaElement) {
    const { selectionStart: a, selectionEnd: b } = el;
    el.setRangeText('\n', a, b, 'end');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

export function enterTarget(t: HTMLElement): HTMLButtonElement | HTMLFormElement | null {
  if (t.closest('[data-enter="off"]')) return null;
  const form = t.closest('form');
  if (form) return form;
  const dialog = t.closest('dialog');
  if (dialog) return dialogPrimary(dialog);
  return cardPrimary(t);
}

export function onEnterKey(e: KeyboardEvent) {
  if (e.key !== 'Enter' || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
  const t = e.target as HTMLElement | null;
  if (!t) return;
  const area = t instanceof HTMLTextAreaElement;
  const editable = !area && t.isContentEditable;
  if ((area || editable) && e.shiftKey && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    insertNewline(t);
    return;
  }
  if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
  if (area) {
    if (t.dataset.enter === 'newline' || !finePointer()) return;
  } else if (t instanceof HTMLInputElement) {
    if (!TEXT_INPUTS.has(t.type)) return;
    // Lista aberta (busca com sugestões): o Enter escolhe a sugestão.
    if (t.getAttribute('aria-expanded') === 'true' || t.getAttribute('role') === 'combobox') return;
    if (isSearchField(t)) return;
  } else return;
  const target = enterTarget(t);
  if (!target) return;
  if (target instanceof HTMLFormElement) {
    // Campo de uma linha num formulário com botão de enviar: o navegador já envia.
    if (!area && target.querySelector('button[type="submit"], input[type="submit"]')) return;
    e.preventDefault();
    target.requestSubmit();
    return;
  }
  e.preventDefault();
  target.click();
}

let installed = false;

/** Liga o atalho no app inteiro (uma vez, em main.tsx). */
export function installEnterSubmit() {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  document.addEventListener('keydown', onEnterKey);
}
