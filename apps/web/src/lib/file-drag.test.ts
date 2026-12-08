// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DRAG_IDLE_MS, watchFileDrag } from './file-drag';

function fire(
  target: EventTarget,
  type: string,
  opts: { files?: boolean; related?: Node | null; at?: [number, number] } = {},
) {
  const e = new Event(type, { bubbles: true, cancelable: true });
  const types = opts.files === false ? ['text/plain'] : ['Files'];
  Object.defineProperty(e, 'dataTransfer', {
    value: { types, files: [], dropEffect: 'none', getData: () => '' },
  });
  Object.defineProperty(e, 'relatedTarget', { value: opts.related ?? null });
  const [x, y] = opts.at ?? [100, 100];
  Object.defineProperty(e, 'clientX', { value: x });
  Object.defineProperty(e, 'clientY', { value: y });
  target.dispatchEvent(e);
  return e;
}

function setup() {
  document.body.innerHTML =
    '<div id="out"></div><div id="area"><p id="a">a</p><p id="b">b</p></div>';
  const area = document.getElementById('area')!;
  const seen: boolean[] = [];
  const drops: Event[] = [];
  const stop = watchFileDrag(area, {
    onChange: (v) => seen.push(v),
    onDrop: (e) => drops.push(e),
  });
  const now = () => seen.at(-1) ?? false;
  return {
    area,
    a: area.querySelector('#a')!,
    b: area.querySelector('#b')!,
    out: document.getElementById('out')!,
    now,
    drops,
    stop,
  };
}

describe('aviso de soltar arquivo nunca fica preso (0.364.1)', () => {
  afterEach(() => vi.useRealTimers());

  it('passar de um filho para outro não apaga; sair da área apaga', () => {
    const t = setup();
    fire(t.a, 'dragenter');
    fire(t.b, 'dragenter');
    fire(t.a, 'dragleave');
    expect(t.now()).toBe(true);
    fire(t.b, 'dragleave');
    expect(t.now()).toBe(false);
    t.stop();
  });

  it('soltar na área apaga e entrega o arquivo', () => {
    const t = setup();
    fire(t.a, 'dragenter');
    fire(t.a, 'dragover');
    const e = fire(t.a, 'drop');
    expect(t.now()).toBe(false);
    expect(t.drops).toHaveLength(1);
    expect(e.defaultPrevented).toBe(true);
    t.stop();
  });

  it('soltar fora da área ou terminar o arrasto também apaga', () => {
    const t = setup();
    fire(t.a, 'dragenter');
    fire(t.out, 'drop');
    expect(t.now()).toBe(false);
    expect(t.drops).toHaveLength(0);
    fire(t.a, 'dragenter');
    fire(t.out, 'dragend');
    expect(t.now()).toBe(false);
    t.stop();
  });

  it('sem dragover por um tempo (arrasto cancelado sem aviso), apaga sozinho', () => {
    vi.useFakeTimers();
    const t = setup();
    fire(t.a, 'dragenter');
    fire(t.a, 'dragover');
    vi.advanceTimersByTime(DRAG_IDLE_MS - 100);
    fire(t.a, 'dragover');
    vi.advanceTimersByTime(DRAG_IDLE_MS - 100);
    expect(t.now()).toBe(true);
    vi.advanceTimersByTime(200);
    expect(t.now()).toBe(false);
    t.stop();
  });

  it('arquivo saindo pela borda da janela apaga', () => {
    const t = setup();
    fire(t.a, 'dragenter');
    fire(t.a, 'dragenter');
    fire(t.b, 'dragleave', { related: null });
    expect(t.now()).toBe(true);
    fire(t.a, 'dragleave', { related: null, at: [0, 0] });
    expect(t.now()).toBe(false);
    t.stop();
  });

  it('texto arrastado de dentro da página não acende', () => {
    const t = setup();
    fire(t.a, 'dragenter', { files: false });
    fire(t.a, 'dragover', { files: false });
    expect(t.now()).toBe(false);
    t.stop();
  });

  it('desligar com o aviso aceso apaga', () => {
    const t = setup();
    fire(t.a, 'dragenter');
    t.stop();
    expect(t.now()).toBe(false);
  });
});
