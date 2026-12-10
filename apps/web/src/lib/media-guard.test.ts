import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installMediaGuard, onAppHidden, openStreams } from './media-guard';

/** Trilha falsa: o jsdom não tem microfone. */
function fakeStream() {
  const tracks = [0, 1].map(() => {
    const t = Object.assign(new EventTarget(), {
      readyState: 'live' as 'live' | 'ended',
      stop: vi.fn(() => {
        t.readyState = 'ended';
      }),
    });
    return t;
  });
  return { getTracks: () => tracks, tracks } as unknown as MediaStream & {
    tracks: { stop: ReturnType<typeof vi.fn>; readyState: string }[];
  };
}

let next = fakeStream();
const original = vi.fn(async () => next);

function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => (hidden ? 'hidden' : 'visible'),
  });
}

beforeAll(() => {
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: original },
  });
  installMediaGuard();
});

afterEach(() => setHidden(false));

describe('media-guard', () => {
  it('desliga o microfone e avisa as telas ao sair do app', async () => {
    next = fakeStream();
    const s = (await navigator.mediaDevices.getUserMedia({ audio: true })) as ReturnType<
      typeof fakeStream
    >;
    expect(openStreams()).toBe(1);
    const told = vi.fn();
    const off = onAppHidden(told);
    setHidden(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(told).toHaveBeenCalledOnce();
    for (const t of s.tracks) expect(t.stop).toHaveBeenCalled();
    expect(openStreams()).toBe(0);
    off();
  });

  it('pausa o que toca com som, mas não o vídeo mudo', () => {
    const audio = document.createElement('audio');
    const video = document.createElement('video');
    video.muted = true;
    document.body.append(audio, video);
    for (const el of [audio, video]) {
      Object.defineProperty(el, 'paused', { configurable: true, value: false });
      el.pause = vi.fn();
    }
    window.dispatchEvent(new Event('pagehide'));
    expect(audio.pause).toHaveBeenCalled();
    expect(video.pause).not.toHaveBeenCalled();
    audio.remove();
    video.remove();
  });

  it('fecha o microfone que abriu com o app já escondido', async () => {
    next = fakeStream();
    const s = next as ReturnType<typeof fakeStream>;
    setHidden(true);
    await expect(navigator.mediaDevices.getUserMedia({ audio: true })).rejects.toThrow();
    for (const t of s.tracks) expect(t.stop).toHaveBeenCalled();
    expect(openStreams()).toBe(0);
  });

  it('o modo de gravação do iPhone volta ao automático', () => {
    const session = { type: 'play-and-record' };
    Object.defineProperty(navigator, 'audioSession', { configurable: true, value: session });
    setHidden(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(session.type).toBe('auto');
    // O modo dos avisos (playback) fica como está.
    session.type = 'playback';
    document.dispatchEvent(new Event('visibilitychange'));
    expect(session.type).toBe('playback');
  });
});
