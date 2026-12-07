import { toCents } from '@comandou/shared';
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Clapperboard,
  Clock,
  CreditCard,
  ExternalLink,
  Gift,
  Globe,
  ImagePlus,
  Images,
  Link2,
  type LucideIcon,
  MessagesSquare,
  Palette,
  Pencil,
  Plus,
  QrCode,
  RotateCw,
  Smartphone,
  Star,
  Ticket,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BRAND_PREVIEW_READY, type BrandPreviewMessage } from '../../app/TenantBrand';
import { useAuth } from '../../app/auth';
import {
  Alert,
  Branding,
  Badge,
  Button,
  Card,
  EmptyState,
  ListRow,
  Modal,
  Segmented,
  Select,
  TextField,
  useDevice,
  useToast,
  Skeleton,
} from '../../design-system';
import { useNavigate, useSearchParams } from 'react-router';
import { AppContentPanel } from '../../features/loyalty/AppContentPanel';
import { BrandingCard } from '../../features/store/BrandingCard';
import { CouponsPanel } from '../../features/loyalty/CouponsPanel';
import { ImagePicker } from '../../features/media/ImagePicker';
import { VideoPicker } from '../../features/media/VideoPicker';
import { isoOf, localInput } from '../../features/ui/admin-fields';
import { LogoAi } from '../../features/media/LogoAi';
import { LoyaltyPanel } from '../../features/loyalty/LoyaltyPanel';
import { SlideTabs } from '../../features/ui/SlideTabs';
import { StoreSettingsCard } from '../../features/store/StoreSettingsCard';
import { CommunityPanel } from '../../features/store/CommunityPanel';
import { openSitePage, SitePageCard } from '../../features/store/SitePageCard';
import { PixSettingsCard } from '../../features/payments/PixSettingsCard';
import { OnlinePaySettingsCard } from '../../features/payments/OnlinePaySettingsCard';
import { api, Category, Product } from '../../lib/api';
import { useLinkParam } from '../../lib/deep-link';
import { mediaUrl } from '../../lib/media';
import { brl } from '../../lib/money';
import type { BannerAudience, StoreBanner, StoreSettings } from '../../lib/types';
import './online-store.css';
import { TourButton } from '../../features/tour/PageTour';

type Tab =
  | 'aparencia'
  | 'pagina'
  | 'banners'
  | 'destaques'
  | 'fidelidade'
  | 'cupons'
  | 'app'
  | 'comunidade'
  | 'funcionamento'
  | 'pix'
  | 'pagamentos';
const BADGES = ['Novo', 'Mais vendido', 'Picante', 'Vegano', 'Promoção', 'Do chef'];

function Toggle({
  checked,
  onChange,
  label,
  hint,
  disabled,
}: {
  checked: boolean;
  onChange(v: boolean): void;
  label: string;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <label className="os-toggle">
      <span>
        <strong>{label}</strong>
        {hint && <small>{hint}</small>}
      </span>
      <span className="switch">
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span className="switch__track" aria-hidden />
      </span>
    </label>
  );
}

/** Aparência: cores, capa, logo, tema, títulos e o que aparece no cardápio. */
function AppearanceTab({
  onSaved,
  onDraft,
  canManage,
}: {
  onSaved(): void;
  onDraft(b: Branding | null): void;
  canManage: boolean;
}) {
  const toast = useToast();
  const { me } = useAuth();
  const [s, setS] = useState<StoreSettings | null>(null);
  const [form, setForm] = useState({
    headline: '',
    featuredTitle: '',
    about: '',
    chatGreeting: '',
  });
  const [busy, setBusy] = useState(false);
  const fill = (x: StoreSettings) => {
    setS(x);
    setForm({
      headline: x.headline ?? '',
      featuredTitle: x.featuredTitle ?? '',
      about: x.about ?? '',
      chatGreeting: x.chatGreeting ?? '',
    });
  };
  useEffect(() => {
    api<StoreSettings>('/store/settings').then(fill, (e: Error) => toast(e.message, 'danger'));
  }, [toast]);

  async function save(patch: Partial<StoreSettings>, ok = 'Aparência salva') {
    setBusy(true);
    try {
      fill(await api<StoreSettings>('/store/settings', { method: 'PATCH', json: patch }));
      toast(ok, 'success');
      onSaved();
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }
  if (!s) return <Skeleton variant="form" />;
  return (
    <div className="os-stack">
      <BrandingCard
        settings={s}
        canManage={canManage}
        onDraft={onDraft}
        onSaved={(x) => {
          fill(x);
          onSaved();
        }}
      />
      <Card title="Capa e logo">
        <div className="os-images">
          <div className="os-images__item">
            <span className="cm-label">Capa (aparece atrás da saudação)</span>
            <ImagePicker
              label="Capa"
              ratio="16 / 7"
              width="100%"
              value={s.coverImageId}
              disabled={!canManage || busy}
              onChange={(id) => save({ coverImageId: id }, id ? 'Capa salva' : 'Capa removida')}
            />
          </div>
          <div className="os-images__item os-images__item--logo">
            <span className="cm-label">Logo</span>
            <ImagePicker
              label="Logo"
              width={112}
              value={s.logoImageId}
              disabled={!canManage || busy}
              onChange={(id) => save({ logoImageId: id }, id ? 'Logo salvo' : 'Logo removido')}
            />
            <LogoAi
              logoId={s.logoImageId}
              store={me?.tenant.name ?? ''}
              disabled={!canManage || busy}
              onUse={(id) => save({ logoImageId: id }, 'Logo novo salvo')}
            />
          </div>
        </div>
      </Card>
      <Card title="Tema do cardápio">
        <Segmented
          label="Tema"
          value={s.theme}
          onChange={(theme) => save({ theme }, 'Tema salvo')}
          options={[
            { value: 'auto', label: 'Automático' },
            { value: 'light', label: 'Claro' },
            { value: 'dark', label: 'Escuro' },
          ]}
        />
        <p className="cm-hint" style={{ margin: '10px 0 0' }}>
          Automático segue o celular do cliente (e ele pode trocar na conta). Claro ou escuro vale
          para todo mundo.
        </p>
      </Card>
      <Card title="Textos">
        <form
          className="cm-form"
          onSubmit={(e) => {
            e.preventDefault();
            void save({
              headline: form.headline.trim() || null,
              featuredTitle: form.featuredTitle.trim() || null,
              about: form.about.trim() || null,
              chatGreeting: form.chatGreeting.trim() || null,
            });
          }}
        >
          <TextField
            label="Título de boas-vindas"
            placeholder="Bateu a fome? Peça agora!"
            hint="A última palavra ganha a cor principal da loja."
            maxLength={60}
            value={form.headline}
            disabled={!canManage}
            onChange={(e) => setForm({ ...form, headline: e.target.value })}
          />
          <TextField
            label="Título da faixa de destaques"
            placeholder="Destaques"
            maxLength={40}
            value={form.featuredTitle}
            disabled={!canManage}
            onChange={(e) => setForm({ ...form, featuredTitle: e.target.value })}
          />
          <TextField
            label="Sobre a loja"
            placeholder="Ex.: Hambúrgueres artesanais desde 2015."
            maxLength={500}
            value={form.about}
            disabled={!canManage}
            onChange={(e) => setForm({ ...form, about: e.target.value })}
          />
          <TextField
            label="Boas-vindas da conversa"
            placeholder="Olá! Mande sua dúvida que a gente responde rapidinho. 😊"
            hint="Aparece quando o cliente abre a Conversa no cardápio."
            maxLength={300}
            value={form.chatGreeting}
            disabled={!canManage}
            onChange={(e) => setForm({ ...form, chatGreeting: e.target.value })}
          />
          {canManage && (
            <div>
              <Button type="submit" loading={busy}>
                Salvar textos
              </Button>
            </div>
          )}
        </form>
      </Card>
      <Card title="O que aparece">
        <div className="os-toggles">
          <Toggle
            label="Mostrar “Mais pedidos”"
            hint="Faixa com o que mais saiu nos últimos 30 dias."
            checked={s.showPopular}
            disabled={!canManage || busy}
            onChange={(v) => save({ showPopular: v })}
          />
          <Toggle
            label="Clientes podem criar conta"
            hint="Login com celular e senha: endereços salvos e histórico de pedidos."
            checked={s.accountsEnabled}
            disabled={!canManage || busy}
            onChange={(v) => save({ accountsEnabled: v })}
          />
          <Toggle
            label="Conversa com a loja"
            hint="O cliente fala com vocês pelo cardápio (texto, emojis, fotos, vídeos e arquivos) e a equipe responde pelo PDV, sem precisar do WhatsApp."
            checked={s.chatEnabled}
            disabled={!canManage || busy}
            onChange={(v) => save({ chatEnabled: v })}
          />
        </div>
      </Card>
    </div>
  );
}

const EMPTY_BANNER = {
  title: '',
  subtitle: '',
  tag: '',
  cta: 'Pedir agora',
  imageId: null as string | null,
  targetType: 'none' as StoreBanner['targetType'],
  targetId: '',
  active: true,
  videoId: null as string | null,
  videoUrl: null as string | null,
  startsAt: '',
  endsAt: '',
  audience: 'all' as BannerAudience,
};

const AUDIENCE_LABEL: Record<BannerAudience, string> = {
  all: 'Todos',
  salao: 'Só no Salão',
  delivery: 'Só no Delivery',
};

/** "No ar até 10/12", "Começa 05/12" ou "Terminou" (período do banner). */
function bannerPeriod(b: StoreBanner, now = Date.now()) {
  const day = (iso: string) =>
    new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  if (b.endsAt && new Date(b.endsAt).getTime() <= now) return 'Terminou';
  if (b.startsAt && new Date(b.startsAt).getTime() > now) return `Começa ${day(b.startsAt)}`;
  if (b.endsAt) return `No ar até ${day(b.endsAt)}`;
  return null;
}

/** Banners do topo do cardápio: imagem, textos e para onde levam. */
function BannersTab({
  onSaved,
  products,
  categories,
}: {
  onSaved(): void;
  products: Product[];
  categories: Category[];
}) {
  const toast = useToast();
  const [list, setList] = useState<StoreBanner[] | null>(null);
  const [edit, setEdit] = useState<StoreBanner | 'new' | null>(null);
  const [form, setForm] = useState(EMPTY_BANNER);
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    () =>
      api<StoreBanner[]>('/store/banners').then(setList, (e: Error) => toast(e.message, 'danger')),
    [toast],
  );
  useEffect(() => {
    void load();
  }, [load]);

  function open(b: StoreBanner | 'new') {
    setEdit(b);
    setForm(
      b === 'new'
        ? EMPTY_BANNER
        : {
            title: b.title,
            subtitle: b.subtitle ?? '',
            tag: b.tag ?? '',
            cta: b.cta ?? '',
            imageId: b.imageId,
            targetType: b.targetType,
            targetId: b.targetId ?? '',
            active: b.active,
            videoId: b.videoId,
            videoUrl: b.videoUrl,
            startsAt: localInput(b.startsAt),
            endsAt: localInput(b.endsAt),
            audience: b.audience ?? 'all',
          },
    );
  }
  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try {
      await fn();
      toast(ok, 'success');
      await load();
      onSaved();
      return true;
    } catch (e) {
      toast((e as Error).message, 'danger');
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function submit() {
    const json = {
      title: form.title.trim(),
      subtitle: form.subtitle.trim() || null,
      tag: form.tag.trim() || null,
      cta: form.cta.trim() || null,
      imageId: form.imageId,
      targetType: form.targetType,
      targetId: form.targetType === 'none' ? null : form.targetId || null,
      active: form.active,
      videoId: form.videoId,
      startsAt: isoOf(form.startsAt),
      endsAt: isoOf(form.endsAt),
      audience: form.audience,
    };
    const ok = await run(
      () =>
        edit === 'new'
          ? api('/store/banners', { method: 'POST', json })
          : api(`/store/banners/${(edit as StoreBanner).id}`, { method: 'PATCH', json }),
      'Banner salvo',
    );
    if (ok) setEdit(null);
  }
  async function move(i: number, dir: -1 | 1) {
    if (!list) return;
    const a = list[i]!;
    const b = list[i + dir];
    if (!b) return;
    await run(async () => {
      await api(`/store/banners/${a.id}`, { method: 'PATCH', json: { position: i + dir } });
      await api(`/store/banners/${b.id}`, { method: 'PATCH', json: { position: i } });
    }, 'Ordem salva');
  }
  const targetName = (b: StoreBanner) =>
    b.targetType === 'product'
      ? `Abre: ${products.find((p) => p.id === b.targetId)?.name ?? 'produto'}`
      : b.targetType === 'category'
        ? `Mostra: ${categories.find((c) => c.id === b.targetId)?.name ?? 'categoria'}`
        : 'Só informativo';
  const missingTarget = form.targetType !== 'none' && !form.targetId;
  const badPeriod =
    !!form.startsAt && !!form.endsAt && new Date(form.endsAt) <= new Date(form.startsAt);

  return (
    <Card
      title="Banners e promoções"
      actions={
        <Button
          icon={<Plus size={16} />}
          onClick={() => open('new')}
          disabled={(list?.length ?? 0) >= 12}
        >
          Novo banner
        </Button>
      }
    >
      {list === null ? (
        <Skeleton />
      ) : list.length === 0 ? (
        <EmptyState
          icon={<ImagePlus size={20} />}
          title="Nenhum banner ainda"
          description="Banners aparecem no topo do cardápio, passando sozinhos. Use para combos, promoções do dia e novidades."
        />
      ) : (
        <ul className="os-banners">
          {list.map((b, i) => (
            <li key={b.id} className="os-banner" data-off={!b.active || undefined}>
              <div
                className="os-banner__thumb"
                style={b.imageUrl ? { backgroundImage: `url(${b.imageUrl})` } : undefined}
              >
                {b.tag && <span>{b.tag}</span>}
                {b.videoUrl && (
                  <i className="os-banner__video" aria-label="Com vídeo">
                    <Clapperboard size={13} aria-hidden />
                  </i>
                )}
              </div>
              <div className="os-banner__text">
                <strong>{b.title}</strong>
                {b.subtitle && <small>{b.subtitle}</small>}
                <small className="os-muted">
                  {[
                    targetName(b),
                    b.audience && b.audience !== 'all' ? AUDIENCE_LABEL[b.audience] : null,
                    bannerPeriod(b),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </div>
              <label className="switch" title={b.active ? 'Aparecendo' : 'Escondido'}>
                <input
                  type="checkbox"
                  checked={b.active}
                  aria-label="Banner ativo"
                  onChange={(e) =>
                    run(
                      () =>
                        api(`/store/banners/${b.id}`, {
                          method: 'PATCH',
                          json: { active: e.target.checked },
                        }),
                      e.target.checked ? 'Banner no ar' : 'Banner escondido',
                    )
                  }
                />
                <span className="switch__track" aria-hidden />
              </label>
              <div className="os-banner__actions">
                <Button
                  variant="ghost"
                  aria-label="Subir"
                  icon={<ArrowUp size={16} />}
                  disabled={i === 0 || busy}
                  onClick={() => move(i, -1)}
                />
                <Button
                  variant="ghost"
                  aria-label="Descer"
                  icon={<ArrowDown size={16} />}
                  disabled={i === list.length - 1 || busy}
                  onClick={() => move(i, 1)}
                />
                <Button
                  variant="ghost"
                  aria-label="Editar"
                  icon={<Pencil size={16} />}
                  onClick={() => open(b)}
                />
                <Button
                  variant="ghost"
                  aria-label="Apagar"
                  icon={<Trash2 size={16} />}
                  onClick={() =>
                    window.confirm('Apagar este banner?') &&
                    run(() => api(`/store/banners/${b.id}`, { method: 'DELETE' }), 'Banner apagado')
                  }
                />
              </div>
            </li>
          ))}
        </ul>
      )}
      <Modal
        open={edit !== null}
        title={edit === 'new' ? 'Novo banner' : 'Editar banner'}
        onClose={() => setEdit(null)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEdit(null)}>
              Cancelar
            </Button>
            <Button
              loading={busy}
              disabled={!form.title.trim() || missingTarget || badPeriod}
              onClick={submit}
            >
              Salvar
            </Button>
          </>
        }
      >
        <div className="cm-form">
          <div>
            <span className="cm-label">Imagem (opcional, formato largo)</span>
            <ImagePicker
              label="Imagem do banner"
              ratio="16 / 7"
              width="100%"
              value={form.imageId}
              onChange={(id) => setForm({ ...form, imageId: id })}
            />
          </div>
          <div>
            <span className="cm-label">Vídeo (opcional, até 20 MB, uns 30 segundos)</span>
            <VideoPicker
              value={form.videoUrl}
              poster={mediaUrl(form.imageId)}
              onChange={(v) =>
                setForm({ ...form, videoId: v?.id ?? null, videoUrl: v?.url ?? null })
              }
            />
            <small className="form-hint">
              Toca sem som, em laço. A imagem aparece enquanto o vídeo carrega.
            </small>
          </div>
          <TextField
            label="Título"
            required
            maxLength={60}
            placeholder="Ex.: Combo do dia"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
          />
          <TextField
            label="Subtítulo (opcional)"
            maxLength={120}
            placeholder="Ex.: Burger + fritas + refri"
            value={form.subtitle}
            onChange={(e) => setForm({ ...form, subtitle: e.target.value })}
          />
          <div className="os-grid2">
            <TextField
              label="Selo (opcional)"
              maxLength={24}
              placeholder="Ex.: 20% OFF"
              value={form.tag}
              onChange={(e) => setForm({ ...form, tag: e.target.value })}
            />
            <TextField
              label="Texto do botão"
              maxLength={24}
              placeholder="Pedir agora"
              value={form.cta}
              onChange={(e) => setForm({ ...form, cta: e.target.value })}
            />
          </div>
          <label className="cm-field">
            <span className="cm-label">Ao tocar no banner</span>
            <Select
              value={form.targetType}
              onChange={(e) =>
                setForm({
                  ...form,
                  targetType: e.target.value as StoreBanner['targetType'],
                  targetId: '',
                })
              }
            >
              <option value="none">Nada (só informativo)</option>
              <option value="product">Abrir um produto</option>
              <option value="category">Mostrar uma categoria</option>
            </Select>
          </label>
          {form.targetType !== 'none' && (
            <label className="cm-field">
              <span className="cm-label">
                {form.targetType === 'product' ? 'Produto' : 'Categoria'}
              </span>
              <Select
                value={form.targetId}
                onChange={(e) => setForm({ ...form, targetId: e.target.value })}
              >
                <option value="">Escolha…</option>
                {(form.targetType === 'product'
                  ? products.filter((p) => p.active)
                  : categories.filter((c) => c.active)
                ).map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </Select>
            </label>
          )}
          <label className="cm-field">
            <span className="cm-label">Aparece para</span>
            <Select
              value={form.audience}
              onChange={(e) => setForm({ ...form, audience: e.target.value as BannerAudience })}
            >
              <option value="all">Todos</option>
              <option value="salao">Só no Salão (quem vem ao restaurante)</option>
              <option value="delivery">Só no Delivery (quem pede em casa)</option>
            </Select>
          </label>
          <div className="os-grid2">
            <TextField
              label="Começa (opcional)"
              type="datetime-local"
              value={form.startsAt}
              onChange={(e) => setForm({ ...form, startsAt: e.target.value })}
            />
            <TextField
              label="Termina (opcional)"
              type="datetime-local"
              value={form.endsAt}
              error={badPeriod ? 'Termina antes de começar' : undefined}
              onChange={(e) => setForm({ ...form, endsAt: e.target.value })}
            />
          </div>
          <Toggle
            label="Aparecendo no cardápio"
            checked={form.active}
            onChange={(v) => setForm({ ...form, active: v })}
          />
        </div>
      </Modal>
    </Card>
  );
}

/** Destaques: quais pratos vão para a faixa de cima e o selo de cada um. */
function HighlightsTab({
  products,
  categories,
  onChange,
}: {
  products: Product[];
  categories: Category[];
  onChange(p: Product): void;
}) {
  const toast = useToast();
  const [badges, setBadges] = useState<Record<string, string>>({});
  async function patch(p: Product, json: Partial<Product>, ok: string) {
    try {
      onChange(await api<Product>(`/products/${p.id}`, { method: 'PATCH', json }));
      toast(ok, 'success');
    } catch (e) {
      toast((e as Error).message, 'danger');
    }
  }
  const featured = products.filter((p) => p.featured && p.active).length;
  return (
    <Card title="Destaques e selos">
      <p className="cm-hint" style={{ margin: '0 0 14px' }}>
        Pratos em destaque aparecem numa faixa no topo do cardápio ({featured} agora). O selo é uma
        etiqueta curta no cartão, como “Novo” ou “Picante”. Fotos e preços continuam em{' '}
        <strong>Cardápio</strong>.
      </p>
      <datalist id="os-badges">
        {BADGES.map((b) => (
          <option key={b} value={b} />
        ))}
      </datalist>
      {categories
        .filter((c) => c.active)
        .map((c) => {
          const items = products.filter((p) => p.categoryId === c.id && p.active);
          if (!items.length) return null;
          return (
            <section key={c.id} className="os-cat">
              <h3>{c.name}</h3>
              <ul className="os-products">
                {items.map((p) => {
                  const url = mediaUrl(p.imageId, 320);
                  const draft = badges[p.id] ?? p.badge ?? '';
                  return (
                    <li key={p.id} className="os-product" data-on={p.featured || undefined}>
                      <span
                        className="os-product__img"
                        style={url ? { backgroundImage: `url(${url})` } : undefined}
                      />
                      <span className="os-product__name">
                        <strong>{p.name}</strong>
                        <small>{brl(p.price)}</small>
                      </span>
                      <input
                        className="cm-input os-product__badge"
                        list="os-badges"
                        maxLength={20}
                        placeholder="Selo (opcional)"
                        aria-label={`Selo de ${p.name}`}
                        value={draft}
                        onChange={(e) => setBadges({ ...badges, [p.id]: e.target.value })}
                        onBlur={() => {
                          if (draft.trim() === (p.badge ?? '')) return;
                          void patch(
                            p,
                            { badge: draft.trim() || null },
                            draft.trim() ? 'Selo salvo' : 'Selo removido',
                          );
                        }}
                      />
                      <label className="switch" title="Destaque">
                        <input
                          type="checkbox"
                          checked={!!p.featured}
                          aria-label={`Destacar ${p.name}`}
                          onChange={(e) =>
                            patch(
                              p,
                              { featured: e.target.checked },
                              e.target.checked ? 'Em destaque' : 'Fora dos destaques',
                            )
                          }
                        />
                        <span className="switch__track" aria-hidden />
                      </label>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
    </Card>
  );
}

/** Loja online: tudo que o cliente vê no cardápio (/pedir), com prévia ao lado. */
/** Redesenho de 30/11: no topo, a loja aberta ou fechada, aceitar sozinho e o link. */
function StoreStatus({ canManage, link }: { canManage: boolean; link: string }) {
  const toast = useToast();
  const [store, setStore] = useState<StoreSettings | null>(null);
  useEffect(() => {
    api<StoreSettings>('/store/settings').then(setStore, () => undefined);
  }, []);
  if (!store) return null;
  const patch = async (p: Partial<StoreSettings>) => {
    try {
      setStore(await api<StoreSettings>('/store/settings', { method: 'PATCH', json: p }));
    } catch (e) {
      toast((e as Error).message, 'danger');
    }
  };
  return (
    <section className="os-status" data-open={store.isOpen} aria-label="Situação da loja">
      <label className="switch os-status__row">
        <span className="os-status__dot" aria-hidden />
        <span className="os-status__main">
          <strong>{store.isOpen ? 'Aberta' : 'Fechada'}</strong>
          <small>
            {store.isOpen ? 'Recebendo pedidos pelo link' : 'O cardápio não aceita pedidos'}
          </small>
        </span>
        <input
          type="checkbox"
          checked={store.isOpen}
          disabled={!canManage}
          aria-label="Loja aberta"
          onChange={(e) => void patch({ isOpen: e.target.checked })}
        />
        <span className="switch__track" aria-hidden />
      </label>
      <label className="switch os-status__row">
        <span className="os-status__main">
          <strong>Aceitar sozinho</strong>
          <small>Pedido do link vai direto para a cozinha</small>
        </span>
        <input
          type="checkbox"
          checked={store.autoAccept}
          disabled={!canManage}
          aria-label="Aceitar pedidos sozinho"
          onChange={(e) => void patch({ autoAccept: e.target.checked })}
        />
        <span className="switch__track" aria-hidden />
      </label>
      <div className="os-status__row os-status__link">
        <span className="os-status__main">
          <small>Link do cardápio</small>
          <strong className="os-status__url">{link.replace(/^https?:\/\//, '')}</strong>
        </span>
        <Button
          variant="secondary"
          size="sm"
          icon={<Link2 size={15} />}
          onClick={() =>
            navigator.clipboard
              ?.writeText(link)
              .then(() => toast('Link copiado', 'success'))
              .catch(() => toast(link))
          }
        >
          Copiar
        </Button>
      </div>
    </section>
  );
}

/** Seções da Loja online (lista do celular e coluna do tablet): nome, o que tem dentro e ícone. */
const STORE_SECTIONS: [Tab, string, string, LucideIcon][] = [
  ['aparencia', 'Aparência', 'Cores, logo, letra e cantos', Palette],
  ['pagina', 'Página', 'O site do restaurante', Globe],
  ['banners', 'Banners', 'Fotos e vídeos do início', Images],
  ['destaques', 'Destaques', 'Os queridinhos da casa', Star],
  ['fidelidade', 'Fidelidade', 'Pontos, níveis e recompensas', Gift],
  ['cupons', 'Cupons', 'Descontos com código', Ticket],
  ['app', 'App do cliente', 'Ajuda e sobre a loja', Smartphone],
  ['comunidade', 'Comunidade', 'O feed do Início: posts da loja e dos clientes', MessagesSquare],
  ['funcionamento', 'Funcionamento', 'Horários, entrega, retirada e mesa', Clock],
  ['pix', 'Pix', 'A chave Pix do checkout', QrCode],
  ['pagamentos', 'Pagamentos', 'Pagamento online no cardápio', CreditCard],
];

/**
 * Tablet (0.338, pedido do David: "melhore para o tablet essas seções"): as seções numa coluna à
 * esquerda, com ícone, no lugar das 11 abas que não cabiam na linha. Fica presa ao rolar.
 */
function SectionNav({
  sections,
  value,
  onChange,
}: {
  sections: typeof STORE_SECTIONS;
  value: Tab;
  onChange(v: Tab): void;
}) {
  return (
    <nav className="os-nav" aria-label="Seções da loja online">
      {sections.map(([v, label, sub, Icon]) => (
        <button
          key={v}
          type="button"
          className="os-nav__item"
          aria-current={v === value ? 'page' : undefined}
          title={sub}
          onClick={() => onChange(v)}
        >
          <Icon size={19} aria-hidden />
          <span className="os-nav__text">
            <strong>{label}</strong>
          </span>
        </button>
      ))}
    </nav>
  );
}

export function OnlineStorePage() {
  const { me } = useAuth();
  const toast = useToast();
  const canManage = !!me?.permissions.includes('settings:manage');
  // Fidelidade e cupons fora da assinatura (Super Admin › Preço): as duas seções somem.
  const loyaltyOff = !!me?.modulesOff?.includes('loyalty');
  const sections = STORE_SECTIONS.filter(
    ([v]) => !(loyaltyOff && (v === 'fidelidade' || v === 'cupons')),
  );
  const [tab, setTab] = useState<Tab>('aparencia');
  // Celular (redesenho de 30/11): as seções em lista; cada uma abre por dentro (?secao=…), e o
  // voltar do topo volta para a lista.
  const device = useDevice();
  const phone = device === 'phone';
  const tablet = device === 'tablet';
  // No tablet a prévia abre numa folha pelo botão Prévia (a coluna fixa tirava espaço da edição).
  const [previewOpen, setPreviewOpen] = useState(false);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const asked = params.get('secao') as Tab | null;
  const phoneSection = phone && asked && sections.some(([v]) => v === asked) ? asked : null;
  const current: Tab = phoneSection ?? tab;
  useLinkParam('aba', (v) => {
    if (
      [
        'aparencia',
        'pagina',
        'banners',
        'destaques',
        'fidelidade',
        'cupons',
        'app',
        'comunidade',
        'funcionamento',
        'pix',
        'pagamentos',
      ].includes(v)
    )
      setTab(v as Tab);
  });
  const [preview, setPreview] = useState(0);
  // Cores ainda não salvas: vão para a prévia por mensagem (e de novo a cada recarga dela).
  const frame = useRef<HTMLIFrameElement>(null);
  const brandDraft = useRef<Branding | null>(null);
  const sendDraft = useCallback(() => {
    const msg: BrandPreviewMessage = {
      type: 'cm-brand-preview',
      branding: brandDraft.current ?? {},
    };
    frame.current?.contentWindow?.postMessage(msg, window.location.origin);
  }, []);
  const onDraft = useCallback(
    (b: Branding | null) => {
      brandDraft.current = b;
      sendDraft();
    },
    [sendDraft],
  );
  useEffect(() => {
    const onReady = (e: MessageEvent<{ type?: string }>) => {
      if (e.origin === window.location.origin && e.data?.type === BRAND_PREVIEW_READY) sendDraft();
    };
    window.addEventListener('message', onReady);
    return () => window.removeEventListener('message', onReady);
  }, [sendDraft]);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const refresh = useCallback(() => setPreview((n) => n + 1), []);
  useEffect(() => {
    api<Product[]>('/products').then(setProducts, () => undefined);
    api<Category[]>('/categories').then(setCategories, () => undefined);
  }, []);
  const link = `${window.location.origin}/pedir`;
  const sorted = useMemo(
    () => [...products].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    [products],
  );

  const phoneFrame = (
    <div className="os-phone">
      <iframe ref={frame} key={preview} src="/pedir?previa=1" title="Prévia do cardápio online" />
    </div>
  );
  const previewHint = (
    <p className="cm-hint">
      {products.some((p) => toCents(p.price) > 0)
        ? 'A prévia se atualiza a cada alteração salva.'
        : 'Cadastre produtos em Cardápio para eles aparecerem aqui.'}
    </p>
  );

  return (
    <>
      <div
        className="page-head os-head"
        data-phone-index={(phone && !phoneSection) || undefined}
        data-tablet={tablet || undefined}
      >
        <h1 className={tablet ? 'page-title os-head__title' : 'page-title cm-sr-only'}>
          Loja online
        </h1>
        {!phone && !tablet && (
          <SlideTabs
            label="Seções da loja online"
            value={tab}
            onChange={(v) => setTab(v as Tab)}
            tabs={[
              { value: 'aparencia', label: 'Aparência' },
              { value: 'pagina', label: 'Página' },
              { value: 'banners', label: 'Banners' },
              { value: 'destaques', label: 'Destaques' },
              { value: 'fidelidade', label: 'Fidelidade' },
              { value: 'cupons', label: 'Cupons' },
              { value: 'app', label: 'App do cliente' },
              { value: 'comunidade', label: 'Comunidade' },
              { value: 'funcionamento', label: 'Funcionamento' },
              { value: 'pix', label: 'Pix' },
              { value: 'pagamentos', label: 'Pagamentos' },
            ]}
          />
        )}
        <div className="actions-row os-head__tools">
          <TourButton tour="loja" />
          {/* No tablet o link se copia na faixa logo abaixo (não repete aqui). */}
          {!tablet && (
            <Button
              variant="secondary"
              size="sm"
              icon={<Link2 size={15} />}
              onClick={() =>
                navigator.clipboard
                  ?.writeText(link)
                  .then(() => toast('Link copiado', 'success'))
                  .catch(() => toast(link))
              }
            >
              Copiar link
            </Button>
          )}
          <Button variant="secondary" size="sm" icon={<Globe size={15} />} onClick={openSitePage}>
            Página do restaurante
          </Button>
          {/* Abrir o cardápio não é a ação da tela (o laranja fica para o Salvar). */}
          <a
            className="cm-btn cm-btn--secondary cm-btn--sm os-open-menu"
            href="/pedir"
            target="_blank"
            rel="noreferrer"
          >
            <ExternalLink size={15} /> Abrir cardápio
          </a>
          {tablet && (
            <Button
              variant="secondary"
              size="sm"
              icon={<Smartphone size={15} />}
              onClick={() => setPreviewOpen(true)}
            >
              Prévia
            </Button>
          )}
        </div>
      </div>
      {!canManage && <Alert tone="info">Somente gerentes alteram a loja online.</Alert>}
      {(!phone || !phoneSection) && <StoreStatus canManage={canManage} link={link} />}
      {phone && !phoneSection ? (
        <div className="cm-list os-sections">
          {sections.map(([v, label, sub]) => (
            <ListRow
              key={v}
              title={label}
              sub={sub}
              side={<ChevronRight size={18} aria-hidden />}
              onOpen={() => navigate(`/loja-online?secao=${v}`)}
            />
          ))}
        </div>
      ) : (
        <div className="os-layout" data-tablet={tablet || undefined}>
          {tablet && <SectionNav sections={sections} value={current} onChange={setTab} />}
          <div className="os-main">
            <div className="os-panel" key={current}>
              {current === 'aparencia' && (
                <AppearanceTab onSaved={refresh} onDraft={onDraft} canManage={canManage} />
              )}
              {current === 'pagina' && <SitePageCard canManage={canManage} />}
              {current === 'banners' && (
                <BannersTab onSaved={refresh} products={sorted} categories={categories} />
              )}
              {current === 'destaques' && (
                <HighlightsTab
                  products={sorted}
                  categories={categories}
                  onChange={(p) => {
                    setProducts((l) => l.map((x) => (x.id === p.id ? p : x)));
                    refresh();
                  }}
                />
              )}
              {current === 'fidelidade' && (
                <LoyaltyPanel canManage={canManage} products={sorted} onSaved={refresh} />
              )}
              {current === 'cupons' && <CouponsPanel canManage={canManage} onSaved={refresh} />}
              {current === 'app' && <AppContentPanel canManage={canManage} products={sorted} />}
              {current === 'comunidade' && <CommunityPanel canManage={canManage} />}
              {current === 'funcionamento' && <StoreSettingsCard canManage={canManage} />}
              {current === 'pix' && <PixSettingsCard canManage={canManage} />}
              {current === 'pagamentos' && <OnlinePaySettingsCard canManage={canManage} />}
            </div>
          </div>
          {!tablet && (
            <aside className="os-preview" aria-label="Prévia do cardápio">
              <div className="os-preview__head">
                <Smartphone size={16} /> Prévia
                <Badge tone="success">ao vivo</Badge>
                <Button
                  variant="ghost"
                  aria-label="Atualizar prévia"
                  icon={<RotateCw size={15} />}
                  onClick={refresh}
                />
              </div>
              {phoneFrame}
              {previewHint}
            </aside>
          )}
        </div>
      )}
      {tablet && (
        <Modal
          open={previewOpen}
          onClose={() => setPreviewOpen(false)}
          title="Prévia do cardápio"
          className="os-preview-sheet"
        >
          <div className="os-preview os-preview--sheet">
            {phoneFrame}
            <div className="os-preview__foot">
              {previewHint}
              <Button variant="ghost" size="sm" icon={<RotateCw size={15} />} onClick={refresh}>
                Atualizar
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
