import { Clapperboard, Loader2, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { useToast } from '../../design-system';
import { uploadVideo } from '../../lib/media';
import './image-picker.css';

/**
 * Vídeo curto do banner (0.289): toca sem som, em laço, no lugar da imagem. MP4, MOV ou WebM até
 * 20 MB; a imagem do banner vira a capa enquanto o vídeo carrega.
 */
export function VideoPicker({
  value,
  onChange,
  poster,
  ratio = '16 / 7',
  disabled,
}: {
  /** Endereço do vídeo escolhido (ou null). */
  value: string | null;
  onChange(v: { id: string; url: string } | null): void;
  poster?: string | null;
  ratio?: string;
  disabled?: boolean;
}) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    try {
      onChange(await uploadVideo(file));
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  return (
    <div className="imgpick" style={{ width: '100%' }}>
      <button
        type="button"
        className="imgpick__btn"
        style={{ aspectRatio: ratio }}
        disabled={disabled || busy}
        aria-label={value ? 'Trocar o vídeo do banner' : 'Enviar o vídeo do banner'}
        title={value ? 'Trocar o vídeo' : 'Enviar um vídeo (MP4 ou MOV, até 20 MB)'}
        onClick={() => input.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void pick(e.dataTransfer.files[0]);
        }}
      >
        {value ? (
          <video
            src={value}
            poster={poster ?? undefined}
            muted
            loop
            autoPlay
            playsInline
            preload="metadata"
            aria-hidden
          />
        ) : (
          <Clapperboard size={18} />
        )}
        {busy && (
          <span className="imgpick__busy">
            <Loader2 size={18} className="imgpick__spin" />
          </span>
        )}
      </button>
      {value && !disabled && !busy && (
        <button
          type="button"
          className="imgpick__remove"
          aria-label="Tirar o vídeo"
          title="Tirar o vídeo"
          onClick={() => onChange(null)}
        >
          <Trash2 size={12} />
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept="video/mp4,video/quicktime,video/webm"
        hidden
        onChange={(e) => void pick(e.target.files?.[0])}
      />
    </div>
  );
}
