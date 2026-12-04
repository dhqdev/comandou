import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { onEnterKey } from './enter-submit';

/** jsdom não desenha: todo elemento conta como visível. */
beforeAll(() => {
  HTMLElement.prototype.getClientRects = () => [{}] as unknown as DOMRectList;
});
afterEach(() => {
  document.body.innerHTML = '';
});

function press(el: HTMLElement, init: KeyboardEventInit = {}) {
  const e = new KeyboardEvent('keydown', {
    key: 'Enter',
    bubbles: true,
    cancelable: true,
    ...init,
  });
  Object.defineProperty(e, 'target', { value: el });
  onEnterKey(e);
  return e;
}

function dialog(body: string) {
  document.body.innerHTML = `<dialog open>
    <div class="cm-modal__body">${body}</div>
    <div class="cm-modal__footer">
      <button class="cm-btn cm-btn--secondary" id="cancel">Cancelar</button>
      <button class="cm-btn cm-btn--primary" id="ok">Salvar</button>
    </div>
  </dialog>`;
  const ok = document.getElementById('ok') as HTMLButtonElement;
  const cancel = document.getElementById('cancel') as HTMLButtonElement;
  const okSpy = vi.fn();
  const cancelSpy = vi.fn();
  ok.addEventListener('click', okSpy);
  cancel.addEventListener('click', cancelSpy);
  return { ok, okSpy, cancelSpy };
}

describe('Enter confirma (0.326)', () => {
  it('Enter num campo da janela aperta o botão principal do rodapé', () => {
    const { okSpy, cancelSpy } = dialog('<input type="text" id="f" />');
    const e = press(document.getElementById('f')!);
    expect(okSpy).toHaveBeenCalledOnce();
    expect(cancelSpy).not.toHaveBeenCalled();
    expect(e.defaultPrevented).toBe(true);
  });

  it('botão principal desligado: nada acontece', () => {
    const { ok, okSpy } = dialog('<input type="text" id="f" />');
    ok.disabled = true;
    press(document.getElementById('f')!);
    expect(okSpy).not.toHaveBeenCalled();
  });

  it('quem já tratou o Enter (preventDefault) fica com ele', () => {
    const { okSpy } = dialog('<input type="text" id="f" />');
    const el = document.getElementById('f')!;
    const e = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    Object.defineProperty(e, 'target', { value: el });
    e.preventDefault();
    onEnterKey(e);
    expect(okSpy).not.toHaveBeenCalled();
  });

  it('data-enter="off", checkbox e Shift+Enter não confirmam', () => {
    const { okSpy } = dialog(
      '<div data-enter="off"><input type="text" id="a" /></div><input type="checkbox" id="b" /><input type="text" id="c" />',
    );
    press(document.getElementById('a')!);
    press(document.getElementById('b')!);
    press(document.getElementById('c')!, { shiftKey: true });
    expect(okSpy).not.toHaveBeenCalled();
  });

  it('campo de busca na janela não confirma (Nova venda)', () => {
    const { okSpy } = dialog(
      '<input id="a" placeholder="Pesquisar" /><input id="b" type="search" /><input id="c" aria-label="Buscar produto" />',
    );
    for (const id of ['a', 'b', 'c']) press(document.getElementById(id)!);
    expect(okSpy).not.toHaveBeenCalled();
  });

  it('Ctrl+Shift+Enter no textarea pula linha', () => {
    dialog('<textarea id="t"></textarea>');
    const t = document.getElementById('t') as HTMLTextAreaElement;
    t.value = 'oi';
    t.setSelectionRange(2, 2);
    const e = press(t, { ctrlKey: true, shiftKey: true });
    expect(e.defaultPrevented).toBe(true);
    expect(t.value).toBe('oi\n');
  });

  it('cartão com um único Salvar: Enter aperta ele', () => {
    document.body.innerHTML = `<section class="cm-card"><input id="f" type="text" />
      <button class="cm-btn cm-btn--primary" id="s">Salvar</button></section>`;
    const spy = vi.fn();
    document.getElementById('s')!.addEventListener('click', spy);
    press(document.getElementById('f')!);
    expect(spy).toHaveBeenCalledOnce();
  });

  it('cartão com dois botões principais: não adivinha', () => {
    document.body.innerHTML = `<section class="cm-card"><input id="f" type="text" />
      <button class="cm-btn cm-btn--primary" id="a">A</button>
      <button class="cm-btn cm-btn--primary" id="b">B</button></section>`;
    const spy = vi.fn();
    document.getElementById('a')!.addEventListener('click', spy);
    document.getElementById('b')!.addEventListener('click', spy);
    press(document.getElementById('f')!);
    expect(spy).not.toHaveBeenCalled();
  });
});
