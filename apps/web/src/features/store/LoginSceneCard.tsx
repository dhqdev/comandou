import { Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button, Card, Modal, Spinner, TextField, useToast } from '../../design-system';
import { ApiError } from '../../lib/api';
import { mediaUrl, uploadImage } from '../../lib/media';
import type { StoreSettings } from '../../lib/types';
import { DEFAULT_SCENE } from '../login-scene/LoginScene';
import { useCatalogAi } from '../media/item-ai';
import { ImagePicker } from '../media/ImagePicker';
import './login-scene-card.css';

type Shape = 'larga' | 'alta';

/** Fundo da tela de entrada criado pela IA (volta a foto, sem gravar). */
async function sceneAi(shape: Shape, style: string): Promise<Blob> {
  let res: Response;
  try {
    res = await fetch('/api/v1/catalog-ai/login-scene', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Comandou-Request': '1',
        Accept: 'image/*',
      },
      body: JSON.stringify({
        shape,
        ...(style.trim() ? { style: style.trim().slice(0, 200) } : {}),
      }),
    });
  } catch {
    throw new ApiError(0, 'Sem conexão com o servidor');
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => undefined)) as { message?: string } | undefined;
    throw new ApiError(res.status, body?.message ?? `Erro ${res.status}`, body);
  }
  return res.blob();
}

type Patch = Partial<StoreSettings>;

/**
 * Loja online › Aparência › Tela de entrada (0.372, pedido do David: "o fundo e tudo mais, cada
 * restaurante terá o seu"). Foto deitada (computador) e em pé (celular), enviada ou criada pela
 * IA, os personagens 3D e as frases do login do sistema e do cardápio.
 */
export function LoginSceneCard({
  settings: s,
  canManage,
  busy,
  save,
}: {
  settings: StoreSettings;
  canManage: boolean;
  busy: boolean;
  save(patch: Patch, ok?: string): Promise<void>;
}) {
  const [form, setForm] = useState({
    loginTitle: s.loginTitle ?? '',
    loginText: s.loginText ?? '',
    menuLoginTitle: s.menuLoginTitle ?? '',
    menuLoginText: s.menuLoginText ?? '',
  });
  useEffect(() => {
    setForm({
      loginTitle: s.loginTitle ?? '',
      loginText: s.loginText ?? '',
      menuLoginTitle: s.menuLoginTitle ?? '',
      menuLoginText: s.menuLoginText ?? '',
    });
  }, [s.loginTitle, s.loginText, s.menuLoginTitle, s.menuLoginText]);
  const off = !canManage || busy;
  const wide = mediaUrl(s.loginBgImageId) ?? DEFAULT_SCENE.wide;
  return (
    <Card title="Tela de entrada">
      <p className="cm-hint lsc-intro">
        O fundo do login do sistema (equipe) e do login do cardápio (cliente). Sem foto, vale a cena
        padrão do Comandou. Os personagens 3D ficam por cima e reagem ao que a pessoa digita.
      </p>
      <div className="lsc-preview" style={{ backgroundImage: `url("${wide}")` }} aria-hidden>
        <span className="lsc-preview__title">
          {form.loginTitle.trim() || 'Seu restaurante'}
          {!form.loginTitle.trim() && <em>num lugar só</em>}
        </span>
        <span className="lsc-preview__card" />
      </div>
      <div className="lsc-photos">
        <div className="lsc-photo">
          <span className="cm-label">Computador (deitada)</span>
          <ImagePicker
            label="Fundo para computador"
            ratio="16 / 9"
            width="100%"
            value={s.loginBgImageId}
            disabled={off}
            onChange={(id) =>
              save({ loginBgImageId: id }, id ? 'Fundo do computador salvo' : 'Fundo removido')
            }
          />
        </div>
        <div className="lsc-photo lsc-photo--tall">
          <span className="cm-label">Celular (em pé)</span>
          <ImagePicker
            label="Fundo para celular"
            ratio="9 / 16"
            width="100%"
            value={s.loginBgTallImageId}
            disabled={off}
            onChange={(id) =>
              save({ loginBgTallImageId: id }, id ? 'Fundo do celular salvo' : 'Fundo removido')
            }
          />
        </div>
      </div>
      <SceneAi disabled={off} onUse={(patch) => save(patch, 'Fundo novo salvo')} />
      <label className="os-toggle">
        <span>
          <strong>Mostrar os personagens 3D</strong>
          <small>O Touco, a cloche, a batata e o hambúrguer na frente da foto.</small>
        </span>
        <span className="switch">
          <input
            type="checkbox"
            checked={s.loginMascots}
            disabled={off}
            onChange={(e) =>
              save(
                { loginMascots: e.target.checked },
                e.target.checked ? 'Personagens ligados' : 'Personagens desligados',
              )
            }
          />
          <span className="switch__track" aria-hidden />
        </span>
      </label>
      <form
        className="cm-form lsc-texts"
        onSubmit={(e) => {
          e.preventDefault();
          void save(
            {
              loginTitle: form.loginTitle.trim() || null,
              loginText: form.loginText.trim() || null,
              menuLoginTitle: form.menuLoginTitle.trim() || null,
              menuLoginText: form.menuLoginText.trim() || null,
            },
            'Frases salvas',
          );
        }}
      >
        <TextField
          label="Frase do login do sistema"
          placeholder="Seu restaurante num lugar só"
          hint="O fim da frase ganha a cor da loja. Vazio = a frase padrão."
          maxLength={60}
          value={form.loginTitle}
          disabled={off}
          onChange={(e) => setForm({ ...form, loginTitle: e.target.value })}
        />
        <TextField
          label="Texto embaixo da frase (sistema)"
          placeholder="Pedidos, salão, cozinha e caixa ao vivo."
          maxLength={140}
          value={form.loginText}
          disabled={off}
          onChange={(e) => setForm({ ...form, loginText: e.target.value })}
        />
        <TextField
          label="Frase do login do cardápio"
          placeholder="Bateu a fome? Entre e peça"
          maxLength={60}
          value={form.menuLoginTitle}
          disabled={off}
          onChange={(e) => setForm({ ...form, menuLoginTitle: e.target.value })}
        />
        <TextField
          label="Texto embaixo da frase (cardápio)"
          placeholder="Seus pedidos, endereços e pontos sempre à mão."
          maxLength={140}
          value={form.menuLoginText}
          disabled={off}
          onChange={(e) => setForm({ ...form, menuLoginText: e.target.value })}
        />
        <div>
          <Button type="submit" disabled={off}>
            Salvar frases
          </Button>
        </div>
      </form>
    </Card>
  );
}

/** "Criar com IA": as duas fotos (computador e celular) pelo estilo que a pessoa escrever. */
function SceneAi({ disabled, onUse }: { disabled: boolean; onUse(p: Patch): Promise<void> }) {
  const toast = useToast();
  const status = useCatalogAi(!disabled);
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState('');
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [made, setMade] = useState<{ wide: Blob; tall: Blob; wUrl: string; tUrl: string } | null>(
    null,
  );
  if (!status?.photo) return null;

  const drop = () => {
    if (made) {
      URL.revokeObjectURL(made.wUrl);
      URL.revokeObjectURL(made.tUrl);
    }
    setMade(null);
  };
  const run = async () => {
    setBusy(true);
    drop();
    try {
      const [wide, tall] = await Promise.all([sceneAi('larga', style), sceneAi('alta', style)]);
      setMade({ wide, tall, wUrl: URL.createObjectURL(wide), tUrl: URL.createObjectURL(tall) });
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  };
  const use = async () => {
    if (!made) return;
    setSaving(true);
    try {
      const file = (b: Blob, n: string) => new File([b], n, { type: b.type || 'image/jpeg' });
      const [w, t] = await Promise.all([
        uploadImage(file(made.wide, 'fundo-computador.jpg')),
        uploadImage(file(made.tall, 'fundo-celular.jpg')),
      ]);
      await onUse({ loginBgImageId: w.id, loginBgTallImageId: t.id });
      drop();
      setOpen(false);
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setSaving(false);
    }
  };
  const close = () => {
    drop();
    setOpen(false);
  };
  return (
    <>
      <div>
        <Button
          variant="secondary"
          size="sm"
          icon={<Sparkles size={15} />}
          disabled={disabled}
          onClick={() => setOpen(true)}
        >
          Criar o fundo com IA
        </Button>
      </div>
      <Modal
        open={open}
        title="Fundo da tela de entrada com IA"
        onClose={close}
        footer={
          <>
            <Button variant="ghost" onClick={close} disabled={saving}>
              Fechar
            </Button>
            {made ? (
              <Button onClick={() => void use()} loading={saving}>
                Usar estas fotos
              </Button>
            ) : (
              <Button onClick={() => void run()} loading={busy} icon={<Sparkles size={15} />}>
                Criar
              </Button>
            )}
          </>
        }
      >
        <TextField
          label="Como é o seu restaurante?"
          placeholder="Hamburgueria rústica com tijolo e neon"
          hint="Estilo, clima e o que tem na parede. A IA faz uma foto para o computador e outra para o celular."
          maxLength={200}
          value={style}
          disabled={busy || saving}
          onChange={(e) => setStyle(e.target.value)}
        />
        {(busy || made) && (
          <div className="lsc-ai">
            {made ? (
              <>
                <img src={made.wUrl} alt="Fundo para computador criado pela IA" />
                <img src={made.tUrl} alt="Fundo para celular criado pela IA" data-tall />
              </>
            ) : (
              <span className="lsc-ai__wait">
                <Spinner inline label="" /> Criando as fotos…
              </span>
            )}
          </div>
        )}
        {made && (
          <p className="cm-hint">
            Não gostou? Mude o texto e{' '}
            <button type="button" className="lsc-link" onClick={() => void run()}>
              crie de novo
            </button>
            .
          </p>
        )}
      </Modal>
    </>
  );
}
