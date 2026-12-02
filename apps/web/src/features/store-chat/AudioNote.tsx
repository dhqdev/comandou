import { Mic, Pause, Play } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

/** 0:07, 1:32. */
export function clock(s: number) {
  const t = Math.max(0, Math.floor(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

/** Onda fixa de cada áudio (sai do endereço: o mesmo áudio desenha sempre a mesma onda). */
function bars(seed: string, n = 32) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    h = Math.imul(h ^ (h >>> 15), 2246822507) ^ i;
    const r = ((h >>> 0) % 1000) / 1000;
    // Mais alta no meio, como uma fala: nunca some (mínimo 18%).
    const shape = 0.55 + 0.45 * Math.sin((Math.PI * (i + 0.5)) / n);
    out.push(Math.max(0.18, Math.min(1, r * shape + 0.12)));
  }
  return out;
}

/**
 * Onda de verdade do áudio (0.305, pedido do David): o arquivo é aberto no navegador e cada
 * barra é o volume daquele pedaço, como no WhatsApp. Guardada por endereço; enquanto abre, ou se
 * o navegador não abrir o formato, fica a onda fixa de `bars`.
 */
const peaksCache = new Map<string, Promise<number[] | null>>();
let decoding = 0;
const waiting: (() => void)[] = [];

async function decodePeaks(url: string, n: number): Promise<number[] | null> {
  // Dois de cada vez: abrir muitos áudios juntos trava o celular.
  if (decoding >= 2) await new Promise<void>((r) => waiting.push(r));
  decoding++;
  try {
    const Ctx =
      window.OfflineAudioContext ??
      (window as Window & { webkitOfflineAudioContext?: typeof OfflineAudioContext })
        .webkitOfflineAudioContext;
    if (!Ctx) return null;
    const res = await fetch(url, { credentials: 'same-origin' });
    if (!res.ok) return null;
    const data = await res.arrayBuffer();
    // 8 kHz basta para a onda e ocupa pouca memória mesmo num áudio longo.
    const ctx = new Ctx(1, 1, 8000);
    const audio = await new Promise<AudioBuffer>((ok, fail) => {
      const p = ctx.decodeAudioData(data, ok, fail) as Promise<AudioBuffer> | undefined;
      p?.then(ok, fail);
    });
    return peaksOf(audio.getChannelData(0), n);
  } catch {
    return null;
  } finally {
    decoding--;
    waiting.shift()?.();
  }
}

/** Volume (RMS) de cada um dos `n` pedaços, de 0,12 a 1, o mais alto vira 1. */
export function peaksOf(samples: Float32Array, n: number): number[] | null {
  if (!samples.length) return null;
  const size = Math.max(1, Math.floor(samples.length / n));
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    let sum = 0;
    const end = Math.min(samples.length, (i + 1) * size);
    for (let j = i * size; j < end; j++) sum += samples[j]! * samples[j]!;
    out.push(Math.sqrt(sum / Math.max(1, end - i * size)));
  }
  const max = Math.max(...out);
  if (!(max > 0)) return null;
  return out.map((v) => Math.max(0.12, Math.min(1, v / max)));
}

/** Onda do áudio: a fixa na hora e a de verdade quando a nota aparece na tela. */
function useWave(url: string, el: { current: HTMLElement | null }) {
  const fallback = useMemo(() => bars(url), [url]);
  const [real, setReal] = useState<number[] | null>(null);
  useEffect(() => {
    setReal(null);
    const node = el.current;
    let live = true;
    const load = () => {
      let p = peaksCache.get(url);
      if (!p) {
        p = decodePeaks(url, fallback.length);
        peaksCache.set(url, p);
      }
      void p.then((w) => live && w && setReal(w));
    };
    if (!node || typeof IntersectionObserver === 'undefined') {
      load();
      return () => {
        live = false;
      };
    }
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      load();
    });
    io.observe(node);
    return () => {
      live = false;
      io.disconnect();
    };
  }, [url, el, fallback.length]);
  return real ?? fallback;
}

const SPEEDS = [1, 1.5, 2] as const;
/** Só um áudio toca por vez em toda a tela (como no WhatsApp). */
let playing: HTMLAudioElement | null = null;

/**
 * Áudio na conversa, no jeito do WhatsApp: tocar/pausar, a onda que enche conforme toca (tocar
 * ou arrastar nela pula para o ponto), o tempo e, do lado, a foto de quem falou (ou um
 * microfone), que vira o botão de velocidade (1×, 1,5×, 2×) enquanto o áudio toca.
 */
export function AudioNote({
  url,
  seconds,
  mine,
  face,
}: {
  url: string;
  seconds?: number | null;
  mine?: boolean;
  face?: ReactNode;
}) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [on, setOn] = useState(false);
  const [at, setAt] = useState(0);
  const [duration, setDuration] = useState(seconds ?? 0);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [failed, setFailed] = useState(false);
  const waveEl = useRef<HTMLDivElement>(null);
  const wave = useWave(url, waveEl);

  useEffect(() => {
    // Saiu do app: o áudio para (no iPhone ele seguia tocando em segundo plano).
    const onVis = () => document.visibilityState === 'hidden' && audio.current?.pause();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      audio.current?.pause();
      if (playing === audio.current) playing = null;
    };
  }, []);

  function el() {
    if (audio.current) return audio.current;
    const a = new Audio(url);
    a.preload = 'auto';
    a.onloadedmetadata = () =>
      Number.isFinite(a.duration) && a.duration > 0 && setDuration(a.duration);
    a.ontimeupdate = () => setAt(a.currentTime);
    a.onplay = () => setOn(true);
    a.onpause = () => setOn(false);
    a.onended = () => {
      setOn(false);
      setAt(0);
    };
    a.onerror = () => {
      setFailed(true);
      setOn(false);
    };
    audio.current = a;
    return a;
  }

  function toggle() {
    const a = el();
    if (on) return a.pause();
    if (playing && playing !== a) playing.pause();
    playing = a;
    a.playbackRate = speed;
    void a.play().catch(() => setFailed(true));
  }

  function seek(fraction: number) {
    const a = el();
    const d = duration || a.duration || 0;
    if (!d) return;
    a.currentTime = Math.max(0, Math.min(d - 0.05, fraction * d));
    setAt(a.currentTime);
  }

  function nextSpeed() {
    const s = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!;
    setSpeed(s);
    if (audio.current) audio.current.playbackRate = s;
  }

  const progress = duration ? Math.min(1, at / duration) : 0;
  if (failed)
    return (
      <a className="scx-audio scx-audio--off" href={url} target="_blank" rel="noreferrer">
        <Mic size={16} aria-hidden /> Áudio {seconds ? clock(seconds) : ''} · abrir
      </a>
    );
  return (
    <div className="scx-audio" data-mine={mine || undefined} data-on={on || undefined}>
      <button
        type="button"
        className="scx-audio__play"
        onClick={toggle}
        aria-label={on ? 'Pausar áudio' : 'Ouvir áudio'}
      >
        {on ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
      </button>
      <div
        ref={waveEl}
        className="scx-audio__wave"
        role="slider"
        tabIndex={0}
        aria-label="Posição do áudio"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(at)}
        onPointerDown={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          seek((e.clientX - r.left) / r.width);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') seek(progress + 0.1);
          if (e.key === 'ArrowLeft') seek(progress - 0.1);
        }}
      >
        {wave.map((h, i) => (
          <span
            key={i}
            style={{ height: `${Math.round(h * 100)}%` }}
            data-done={(i + 0.5) / wave.length <= progress || undefined}
          />
        ))}
        <i className="scx-audio__knob" style={{ left: `${progress * 100}%` }} aria-hidden />
      </div>
      <span className="scx-audio__time">{clock(on || at ? at : duration)}</span>
      {on || at > 0 ? (
        <button
          type="button"
          className="scx-audio__speed"
          onClick={nextSpeed}
          aria-label={`Velocidade ${speed}×`}
          title="Velocidade"
        >
          {String(speed).replace('.', ',')}×
        </button>
      ) : (
        <span className="scx-audio__face" aria-hidden>
          {face ? (
            <>
              {face}
              <span className="scx-audio__badge">
                <Mic size={11} strokeWidth={2.6} />
              </span>
            </>
          ) : (
            <span className="scx-audio__mic-face">
              <Mic size={18} />
            </span>
          )}
        </span>
      )}
    </div>
  );
}
