import { COMMUNITY_LIMITS } from '@comandou/shared';
import { ImagePlus, Loader2, Play, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Modal, useToast } from '../../design-system';
import { api } from '../../lib/api';
import { uploadImage, uploadVideo } from '../../lib/media';
import type { MenuCategory } from '../../lib/types';
import { Switch } from '../ui/admin-fields';

/** Foto ou vídeo escolhido para o post (sobe na hora, antes de publicar). */
interface Media {
  key: string;
  preview: string;
  video: boolean;
  imageId?: string;
  videoId?: string;
  width?: number;
  height?: number;
  busy: boolean;
}

/** Capa do vídeo: um quadro do começo, tirada no próprio navegador. */
function videoCover(file: File): Promise<{ file: File; w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.src = url;
    const fail = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Este vídeo não abriu aqui. Envie em MP4.'));
    };
    const timer = window.setTimeout(fail, 15_000);
    v.onerror = () => {
      window.clearTimeout(timer);
      fail();
    };
    v.onloadedmetadata = () => {
      v.currentTime = Math.min(0.15, (v.duration || 1) / 2);
    };
    v.onseeked = () => {
      window.clearTimeout(timer);
      const scale = Math.min(1, 1080 / Math.max(v.videoWidth, v.videoHeight));
      const w = Math.max(1, Math.round(v.videoWidth * scale));
      const h = Math.max(1, Math.round(v.videoHeight * scale));
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d');
      if (!g) return fail();
      g.drawImage(v, 0, 0, w, h);
      c.toBlob(
        (b) => {
          URL.revokeObjectURL(url);
          if (!b) return fail();
          resolve({ file: new File([b], 'capa.jpg', { type: 'image/jpeg' }), w, h });
        },
        'image/jpeg',
        0.85,
      );
    };
  });
}

/**
 * Publicar como a loja (0.306, pedido do David: "lá no admin do restaurante vai ter a parte aonde
 * ele vai postar"). O post entra no feed do Início do cardápio com a logo e o nome da loja: fotos
 * ou um vídeo, a legenda, os itens do cardápio marcados (o cliente toca e pede) e, se quiser, já
 * destacado no topo do feed.
 */
export function StorePostModal({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose(): void;
  onDone(): void;
}) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [media, setMedia] = useState<Media[]>([]);
  const [caption, setCaption] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [pin, setPin] = useState(false);
  const [menu, setMenu] = useState<MenuCategory[] | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || menu) return;
    api<MenuCategory[]>('/menu?channel=delivery').then(setMenu, () => setMenu([]));
  }, [open, menu]);
  useEffect(() => {
    if (open) return;
    // Fechou: limpa para o próximo post.
    setMedia([]);
    setCaption('');
    setPicked([]);
    setPin(false);
    setQ('');
  }, [open]);

  const products = useMemo(() => (menu ?? []).flatMap((c) => c.products), [menu]);
  const found = q.trim()
    ? products.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8)
    : [];

  async function add(files: FileList | null) {
    if (!files?.length) return;
    const room = COMMUNITY_LIMITS.media - media.length;
    for (const file of [...files].slice(0, room)) {
      const key = `${file.name}-${file.size}-${Math.random()}`;
      const video = file.type.startsWith('video/');
      setMedia((m) => [...m, { key, preview: URL.createObjectURL(file), video, busy: true }]);
      try {
        if (video) {
          const cover = await videoCover(file);
          const [img, vid] = await Promise.all([uploadImage(cover.file), uploadVideo(file)]);
          setMedia((m) =>
            m.map((x) =>
              x.key === key
                ? {
                    ...x,
                    busy: false,
                    imageId: img.id,
                    videoId: vid.id,
                    width: cover.w,
                    height: cover.h,
                  }
                : x,
            ),
          );
        } else {
          const img = await uploadImage(file);
          setMedia((m) =>
            m.map((x) => (x.key === key ? { ...x, busy: false, imageId: img.id } : x)),
          );
        }
      } catch (e) {
        toast((e as Error).message, 'danger');
        setMedia((m) => m.filter((x) => x.key !== key));
      }
    }
    if (input.current) input.current.value = '';
  }

  const ready = media.length > 0 && media.every((m) => !m.busy && m.imageId);
  async function publish() {
    if (!ready) return;
    setBusy(true);
    try {
      await api('/community/posts', {
        method: 'POST',
        json: {
          caption: caption.trim() || null,
          productIds: picked,
          pin,
          media: media.map((m) => ({
            imageId: m.imageId!,
            videoId: m.videoId ?? null,
            ...(m.width ? { width: m.width, height: m.height } : {}),
          })),
        },
      });
      toast('Post publicado no Início do cardápio', 'success');
      onDone();
      onClose();
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      size="lg"
      title="Publicar como a loja"
      onClose={() => !busy && onClose()}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button onClick={() => void publish()} loading={busy} disabled={!ready}>
            Publicar no cardápio
          </Button>
        </>
      }
    >
      <div className="cya-new">
        <p className="cm-hint">
          O post aparece no Início do cardápio com a logo e o nome da loja, junto dos posts dos
          clientes. Use para mostrar um prato novo, a promoção do dia ou os bastidores.
        </p>
        <div className="cya-new__media">
          {media.map((m) => (
            <span key={m.key} className="cya-new__thumb" data-busy={m.busy || undefined}>
              {m.video ? (
                <video src={m.preview} muted playsInline />
              ) : (
                <img src={m.preview} alt="" />
              )}
              {m.video && (
                <span className="cya-new__video" aria-label="Vídeo">
                  <Play size={12} fill="currentColor" />
                </span>
              )}
              {m.busy ? (
                <span className="cya-new__busy" aria-label="Enviando">
                  <Loader2 size={20} className="cya-new__spin" />
                </span>
              ) : (
                <button
                  type="button"
                  className="cya-new__remove"
                  aria-label="Tirar do post"
                  onClick={() => setMedia((x) => x.filter((y) => y.key !== m.key))}
                >
                  <X size={14} />
                </button>
              )}
            </span>
          ))}
          {media.length < COMMUNITY_LIMITS.media && (
            <button type="button" className="cya-new__add" onClick={() => input.current?.click()}>
              <ImagePlus size={22} aria-hidden />
              <span>{media.length ? 'Mais' : 'Foto ou vídeo'}</span>
            </button>
          )}
          <input
            ref={input}
            type="file"
            accept="image/*,video/mp4,video/quicktime,video/webm"
            multiple
            hidden
            onChange={(e) => void add(e.target.files)}
          />
        </div>

        <label className="cm-field">
          <span className="cm-field__label">Legenda</span>
          <textarea
            className="cm-input"
            rows={3}
            maxLength={COMMUNITY_LIMITS.caption}
            placeholder="Ex.: Chegou o burger de costela! Só esta semana."
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
          />
        </label>

        <div className="cm-field">
          <span className="cm-field__label">Itens do cardápio no post (opcional)</span>
          {picked.length > 0 && (
            <div className="cya-new__picked">
              {picked.map((id) => (
                <span key={id} className="cya-new__chip">
                  {products.find((p) => p.id === id)?.name ?? 'Item'}
                  <button
                    type="button"
                    aria-label="Tirar o item"
                    onClick={() => setPicked((x) => x.filter((y) => y !== id))}
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}
          {picked.length < COMMUNITY_LIMITS.items && (
            <label className="cya-new__search">
              <Search size={16} aria-hidden />
              <input
                className="cm-input"
                placeholder="Buscar item para marcar"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </label>
          )}
          {found.length > 0 && (
            <ul className="cya-new__found">
              {found.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    disabled={picked.includes(p.id)}
                    onClick={() => {
                      setPicked((x) => [...x, p.id]);
                      setQ('');
                    }}
                  >
                    {p.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <Switch
          label="Destacar no topo do feed"
          hint="Fica antes dos outros posts (até 3 destaques)."
          checked={pin}
          onChange={setPin}
        />
      </div>
    </Modal>
  );
}
