import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SceneMood } from './scene-motion';
import { focusedField, watchLoginScreen } from './scene-watch';

function screen() {
  document.body.innerHTML = `
    <div id="host">
      <form>
        <input id="email" type="email" />
        <div class="login__password"><input id="pass" type="password" /><button type="button" id="eye">olho</button></div>
        <div class="pinpad__dots"><span class="pinpad__dot"></span></div>
        <div id="msgs"></div>
        <button type="submit">Entrar</button>
      </form>
    </div>
    <input id="outside" />`;
  return document.getElementById('host')!;
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('focusedField', () => {
  beforeEach(() => {
    // jsdom não desenha: o cursor é medido pela conta simples.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });
  afterEach(() => vi.restoreAllMocks());

  it('diz o tipo do campo e continua chamando de senha quando o olho mostra', () => {
    const host = screen();
    const pass = document.getElementById('pass') as HTMLInputElement;
    document.getElementById('email')!.focus();
    expect(focusedField(host).kind).toBe('text');
    pass.focus();
    expect(focusedField(host).kind).toBe('password');
    pass.type = 'text';
    expect(focusedField(host).kind).toBe('shown');
    // O botão do olho fica dentro da senha: com o foco nele, ainda é a senha à mostra.
    document.getElementById('eye')!.focus();
    expect(focusedField(host).kind).toBe('shown');
  });

  it('ignora o que está fora da tela de entrada', () => {
    const host = screen();
    document.getElementById('outside')!.focus();
    expect(focusedField(host)).toEqual({ input: null, kind: null });
  });
});

describe('watchLoginScreen', () => {
  let moods: SceneMood[];
  let off: () => void;
  const events = { key: vi.fn(), cheer: vi.fn(), look: vi.fn() };

  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    moods = [];
    events.key.mockClear();
    events.cheer.mockClear();
  });
  afterEach(() => {
    off?.();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('olha o e-mail, tampa os olhos na senha e espia com a senha à mostra', async () => {
    const host = screen();
    off = watchLoginScreen(host, { ...events, mood: (m) => moods.push(m) });
    expect(moods).toEqual(['idle']);
    const email = document.getElementById('email') as HTMLInputElement;
    email.focus();
    await flush();
    expect(moods.at(-1)).toBe('watch');
    email.dispatchEvent(new Event('input', { bubbles: true }));
    expect(events.key).toHaveBeenCalledTimes(1);
    const pass = document.getElementById('pass') as HTMLInputElement;
    pass.focus();
    await flush();
    expect(moods.at(-1)).toBe('hide');
    pass.type = 'text';
    await flush();
    expect(moods.at(-1)).toBe('peek');
  });

  it('PIN aceso tampa os olhos e erro novo faz cara de susto por um tempo', async () => {
    vi.useFakeTimers();
    const host = screen();
    off = watchLoginScreen(host, { ...events, mood: (m) => moods.push(m) });
    host.querySelector('.pinpad__dot')!.classList.add('is-on');
    await vi.advanceTimersByTimeAsync(0);
    expect(moods.at(-1)).toBe('hide');
    const alert = document.createElement('div');
    alert.className = 'cm-alert--danger';
    alert.textContent = 'E-mail ou senha não conferem.';
    document.getElementById('msgs')!.append(alert);
    await vi.advanceTimersByTimeAsync(0);
    expect(moods.at(-1)).toBe('oops');
    await vi.advanceTimersByTimeAsync(2000);
    expect(moods.at(-1)).toBe('hide');
  });

  it('aviso flutuante (toast) não conta como erro do login', async () => {
    const host = screen();
    off = watchLoginScreen(host, { ...events, mood: (m) => moods.push(m) });
    const toast = document.createElement('div');
    toast.className = 'cm-toast';
    toast.innerHTML = '<div role="alert">Salvo</div>';
    document.getElementById('msgs')!.append(toast);
    await flush();
    expect(moods).not.toContain('oops');
  });

  it('Entrar comemora, e desligar para de ouvir', async () => {
    const host = screen();
    off = watchLoginScreen(host, { ...events, mood: (m) => moods.push(m) });
    host
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(events.cheer).toHaveBeenCalledTimes(1);
    off();
    host
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(events.cheer).toHaveBeenCalledTimes(1);
  });
});
