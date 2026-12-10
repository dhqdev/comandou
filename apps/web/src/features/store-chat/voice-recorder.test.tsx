import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

/** Gravação falsa: o hook só conversa com o `startRecording` (o microfone fica de fora). */
const fake = vi.hoisted(() => ({
  cancel: vi.fn(),
  stop: vi.fn(async () => ({ blob: new Blob(['OggS']), seconds: 4 }) as unknown),
}));
vi.mock('./voice-note', async (orig) => ({
  ...(await orig<typeof import('./voice-note')>()),
  startRecording: vi.fn(async () => ({
    startedAt: Date.now(),
    level: () => 0.5,
    cancel: fake.cancel,
    stop: fake.stop,
  })),
}));

import { useVoiceRecorder } from './ChatKit';

function setup(disabled = false) {
  const onNote = vi.fn();
  const onError = vi.fn();
  const onStart = vi.fn();
  const h = renderHook(() => useVoiceRecorder({ disabled, onNote, onError, onStart }));
  return { h, onNote, onError, onStart };
}

afterEach(() => {
  fake.cancel.mockClear();
  fake.stop.mockClear();
});

describe('useVoiceRecorder (chat da equipe e ChatPane, 0.387)', () => {
  it('grava e manda o áudio pelo onNote', async () => {
    const { h, onNote, onStart } = setup();
    await act(() => h.result.current.start());
    expect(h.result.current.rec).not.toBeNull();
    expect(onStart).toHaveBeenCalled();
    await act(() => h.result.current.stop(true));
    expect(h.result.current.rec).toBeNull();
    expect(onNote).toHaveBeenCalledWith(expect.objectContaining({ seconds: 4 }));
  });

  it('apagar joga fora sem mandar', async () => {
    const { h, onNote } = setup();
    await act(() => h.result.current.start());
    await act(() => h.result.current.stop(false));
    expect(fake.cancel).toHaveBeenCalled();
    expect(onNote).not.toHaveBeenCalled();
  });

  it('sair do app gravando solta o microfone e avisa (nada é enviado)', async () => {
    const { h, onNote, onError } = setup();
    await act(() => h.result.current.start());
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(fake.cancel).toHaveBeenCalled();
    expect(h.result.current.rec).toBeNull();
    expect(onError).toHaveBeenCalledWith(expect.stringMatching(/sair do app/));
    expect(onNote).not.toHaveBeenCalled();
  });

  it('desligado não começa; sair da conversa gravando solta o microfone', async () => {
    const off = setup(true);
    await act(() => off.h.result.current.start());
    expect(off.h.result.current.rec).toBeNull();
    const on = setup();
    await act(() => on.h.result.current.start());
    on.h.unmount();
    expect(fake.cancel).toHaveBeenCalled();
  });

  it('áudio curto demais avisa em vez de mandar', async () => {
    fake.stop.mockResolvedValueOnce(null);
    const { h, onNote, onError } = setup();
    await act(() => h.result.current.start());
    await act(() => h.result.current.stop(true));
    expect(onNote).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(expect.stringMatching(/curto/));
  });
});
