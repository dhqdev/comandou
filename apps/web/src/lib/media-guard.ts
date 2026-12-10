/**
 * Microfone, câmera e som desligam sozinhos quando a pessoa sai do app (0.386, pedido do David:
 * "quando eu sair do app quero que ele desligue automaticamente o áudio ou o microfone").
 *
 * Vale para tudo que liga o microfone ou a câmera (nota de voz das conversas, som gravado do
 * aviso, leitor de QR Code) e para o que estiver tocando com som (nota de voz, vídeo): no app
 * instalado (PWA), no celular e no computador. "Sair" é a tela ficar escondida (voltar para o
 * início, trocar de app ou de aba, bloquear o celular) ou a página fechar.
 *
 * - `getUserMedia` passa por aqui (`installMediaGuard`, no `main.tsx`): toda trilha aberta fica
 *   anotada e é parada ao sair, mesmo que a tela que abriu esqueça. Microfone aberto enquanto o
 *   app já estava escondido (o aviso de permissão aberto quando a pessoa saiu) é fechado na hora.
 * - Quem precisa saber (a gravação que joga o áudio fora, o leitor de QR que religa a câmera ao
 *   voltar) usa `onAppHidden`.
 * - O modo "gravar" do iPhone (`audioSession` em play-and-record) volta ao automático, senão o
 *   iOS segue mostrando o microfone ligado.
 *
 * Nada é religado sozinho ao voltar: a pessoa toca de novo para gravar ou ouvir.
 */

type Listener = () => void;

const streams = new Set<MediaStream>();
const listeners = new Set<Listener>();
let installed = false;

/** Avisa quando o app sai da tela (antes de parar microfone e câmera). Devolve o desligar. */
export function onAppHidden(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function isAppHidden(): boolean {
  return typeof document !== 'undefined' && document.visibilityState === 'hidden';
}

/** Trilhas abertas agora (os testes e a tela de diagnóstico olham). */
export function openStreams(): number {
  return [...streams].filter((s) => s.getTracks().some((t) => t.readyState === 'live')).length;
}

function stopStream(s: MediaStream) {
  for (const t of s.getTracks()) {
    try {
      t.stop();
    } catch {
      /* já parada */
    }
  }
  streams.delete(s);
}

function track(s: MediaStream) {
  streams.add(s);
  // Trilha que a própria tela parou: sai da lista sozinha.
  for (const t of s.getTracks())
    t.addEventListener('ended', () => {
      if (s.getTracks().every((x) => x.readyState === 'ended')) streams.delete(s);
    });
}

/** Desliga tudo: avisa as telas, para microfone e câmera e pausa o que toca com som. */
export function releaseMedia(): void {
  for (const fn of [...listeners]) {
    try {
      fn();
    } catch {
      /* uma tela com erro não impede as outras */
    }
  }
  for (const s of [...streams]) stopStream(s);
  if (typeof document !== 'undefined')
    document.querySelectorAll<HTMLMediaElement>('audio, video').forEach((el) => {
      if (!el.paused && !el.muted) el.pause();
    });
  try {
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session?.type === 'play-and-record') session.type = 'auto';
  } catch {
    /* sem audioSession */
  }
}

export function installMediaGuard(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
  if (md?.getUserMedia) {
    const original = md.getUserMedia.bind(md);
    md.getUserMedia = async (constraints?: MediaStreamConstraints) => {
      const s = await original(constraints);
      if (isAppHidden()) {
        stopStream(s);
        throw new DOMException('O app saiu da tela antes de ligar', 'AbortError');
      }
      track(s);
      return s;
    };
  }
  document.addEventListener('visibilitychange', () => {
    if (isAppHidden()) releaseMedia();
  });
  window.addEventListener('pagehide', releaseMedia);
  // Chrome do Android congela a aba em segundo plano sem sempre avisar antes.
  document.addEventListener('freeze', releaseMedia);
}
