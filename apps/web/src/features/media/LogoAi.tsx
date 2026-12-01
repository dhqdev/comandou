import { Sparkles } from 'lucide-react';
import { useState } from 'react';
import { Button, Modal, Spinner, useToast } from '../../design-system';
import { mediaUrl, shrinkImage, uploadImage } from '../../lib/media';
import { logoPolish, useCatalogAi } from './item-ai';

/**
 * "Melhorar com IA" do logo em Loja online › Capa e logo (0.286, pedido do David: "lá na
 * configuração dar para modificar a logo ou atualizar depois se ele quiser"). A IA redesenha o
 * logo atual mais limpo e nítido (mesmo pedido da criação pelo site, melhorar-logo.md); a pessoa
 * vê o antes e o depois e só troca se gostar. Gasta os tokens de IA do restaurante.
 */
export function LogoAi({
  logoId,
  store,
  disabled,
  onUse,
}: {
  logoId: string | null | undefined;
  store: string;
  disabled?: boolean;
  onUse(id: string): Promise<void> | void;
}) {
  const toast = useToast();
  const status = useCatalogAi(!!logoId && !disabled);
  const [open, setOpen] = useState(false);
  const [made, setMade] = useState<{ blob: Blob; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const current = mediaUrl(logoId);
  if (!logoId || !status?.photo) return null;

  const run = async () => {
    setOpen(true);
    setBusy(true);
    setMade(null);
    try {
      const res = await fetch(current!, { credentials: 'same-origin' });
      if (!res.ok) throw new Error('Não deu para abrir o logo atual');
      const raw = await res.blob();
      const { blob } = await shrinkImage(
        new File([raw], 'logo', { type: raw.type || 'image/png' }),
        1024,
      );
      const out = await logoPolish(blob, store);
      setMade({ blob: out, url: URL.createObjectURL(out) });
    } catch (e) {
      toast((e as Error).message, 'danger');
      setOpen(false);
    } finally {
      setBusy(false);
    }
  };
  const close = () => {
    if (made) URL.revokeObjectURL(made.url);
    setMade(null);
    setOpen(false);
  };
  const use = async () => {
    if (!made) return;
    setSaving(true);
    try {
      const m = await uploadImage(
        new File([made.blob], 'logo-ia.jpg', { type: made.blob.type || 'image/jpeg' }),
      );
      await onUse(m.id);
      close();
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        icon={<Sparkles size={15} />}
        disabled={disabled || busy}
        onClick={() => void run()}
      >
        Melhorar com IA
      </Button>
      <Modal
        open={open}
        title="Logo melhorado pela IA"
        onClose={close}
        footer={
          <>
            <Button variant="ghost" onClick={close} disabled={saving}>
              Manter o atual
            </Button>
            <Button onClick={() => void use()} disabled={!made} loading={saving}>
              Usar o novo
            </Button>
          </>
        }
      >
        <div className="os-logo-ai">
          <figure>
            <img src={current!} alt="Logo atual" />
            <figcaption>Atual</figcaption>
          </figure>
          <figure data-new>
            {made ? (
              <img src={made.url} alt="Logo melhorado pela IA" />
            ) : (
              <span className="os-logo-ai__wait">
                <Spinner inline label="" /> Redesenhando…
              </span>
            )}
            <figcaption>
              <Sparkles size={13} aria-hidden /> Com IA
            </figcaption>
          </figure>
        </div>
        <p className="os-logo-ai__hint">
          A IA mantém o nome, o desenho e as cores, só deixa mais limpo e nítido. Não gostou? É só
          manter o atual.
        </p>
      </Modal>
    </>
  );
}
