import {
  CORE_MODULES,
  modulesOffOf,
  PLAN_MODULES,
  planModuleLabel,
  SINGLE_PLAN_CODE,
  splitModulesOff,
  type PlanModule,
} from '@comandou/shared';
import {
  BarChart3,
  Bike,
  BookOpen,
  Boxes,
  CalendarDays,
  Check,
  ChefHat,
  ExternalLink,
  FileText,
  Gift,
  Globe,
  LifeBuoy,
  Lock,
  MessageCircle,
  Pencil,
  Plug,
  Printer,
  Receipt,
  Smartphone,
  Sparkles,
  Store,
  Users,
  UtensilsCrossed,
  type LucideIcon,
} from 'lucide-react';
import { FormEvent, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Modal,
  TextField,
  useToast,
  Skeleton,
} from '../design-system';
import { api } from '../lib/api';
import { brl } from '../lib/money';
import { useLoad } from './OverviewPages';
import { baseDomain } from './TenantsPages';
import type { Plan } from './types';
import { PageHead, Tile } from './ui';

/**
 * Partes do sistema na assinatura (pedido do David, 0.339: "quadrados para eu liberar para a
 * assinatura"). Cada quadrado liga ou desliga uma parte para todos os restaurantes do valor
 * único, na hora (0.342: sem janela; tirar pede confirmação). A API recusa as rotas da parte
 * desligada (`@PlanModule`), o app tira do menu e a landing page mostra o cartão de cada parte
 * ligada com o texto do `landing` (`plan-modules.ts`), que o quadrado também mostra. Os travados
 * são a base do sistema.
 */
const MODULE_ICON: Record<PlanModule, LucideIcon> = {
  store: Smartphone,
  delivery: Bike,
  channels: Plug,
  kitchen: ChefHat,
  stock: Boxes,
  finance: Receipt,
  reports: BarChart3,
  reservations: CalendarDays,
  loyalty: Gift,
  fiscal: FileText,
  whatsapp: MessageCircle,
  ai: Sparkles,
  custom_domain: Globe,
};
const CORE_ICONS: LucideIcon[] = [Store, UtensilsCrossed, BookOpen, Users, Printer, LifeBuoy];

/** Quadrados das partes: com `onToggle` liga e desliga; sem, só mostra. */
export function ModuleTiles({
  off,
  onToggle,
  busy,
}: {
  off: readonly PlanModule[];
  onToggle?: (m: PlanModule) => void;
  /** Parte que está sendo salva agora (fica travada até voltar). */
  busy?: PlanModule | null;
}) {
  return (
    <div className="adm-mods">
      <ul className="adm-mods__grid" aria-label="Partes que entram na assinatura">
        {PLAN_MODULES.map((m) => {
          const Icon = MODULE_ICON[m.key];
          const on = !off.includes(m.key);
          const body = (
            <>
              <span className="adm-mod__top">
                <Icon size={20} aria-hidden />
                <span className="adm-mod__state" aria-hidden>
                  {on ? <Check size={12} strokeWidth={3} /> : null}
                </span>
              </span>
              <strong>{m.label}</strong>
              {/* Ligada: o texto que já está na landing page. */}
              <small>{on ? m.landing.text : 'Fora da assinatura e da landing page'}</small>
            </>
          );
          return (
            <li key={m.key}>
              {onToggle ? (
                <button
                  type="button"
                  className="adm-mod"
                  data-on={on || undefined}
                  aria-pressed={on}
                  aria-busy={busy === m.key || undefined}
                  disabled={!!busy}
                  title={on ? 'Tocar para tirar da assinatura' : 'Tocar para liberar'}
                  onClick={() => onToggle(m.key)}
                >
                  {body}
                </button>
              ) : (
                <div className="adm-mod" data-on={on || undefined}>
                  {body}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="adm-mods__title">Sempre na assinatura</p>
      <ul className="adm-mods__grid" aria-label="Sempre na assinatura">
        {CORE_MODULES.map((m, i) => {
          const Icon = CORE_ICONS[i] ?? Store;
          return (
            <li key={m.label}>
              <div
                className="adm-mod"
                data-on
                data-locked
                title="A base do sistema: sempre liberada"
              >
                <span className="adm-mod__top">
                  <Icon size={20} aria-hidden />
                  <Lock size={13} className="adm-mod__lock" aria-hidden />
                </span>
                <strong>{m.label}</strong>
                <small>{m.hint}</small>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * O corpo do PUT do valor único: sempre sem limites, ativo, padrão e na página de preços. Os
 * destaques saíram na 0.342 (pedido do David): a lista da página de preços é a base mais as
 * partes ligadas, então grava vazio.
 */
function planBody(
  plan: Plan,
  next: { price?: string; trialDays?: number; tagline?: string; off?: readonly PlanModule[] },
) {
  return {
    name: plan.name,
    priceMonthly: next.price ?? plan.priceMonthly,
    maxUsers: null,
    maxProducts: null,
    maxOrdersMonth: null,
    trialDays: next.trialDays ?? plan.trialDays ?? 0,
    // Nota fiscal, WhatsApp e domínio próprio seguem nas colunas antigas; o resto em modulesOff.
    ...splitModulesOff(next.off ?? modulesOffOf(plan)),
    isDefault: true,
    active: true,
    tagline: (next.tagline ?? plan.tagline ?? '').trim(),
    highlights: [] as string[],
    featured: true,
    showPublic: true,
    sortOrder: plan.sortOrder,
  };
}

/** Página pública de preços: www.<domínio>/precos (a mesma página abre em qualquer restaurante). */
export const pricingUrl = () =>
  `${window.location.protocol}//www.${baseDomain()}${window.location.port ? `:${window.location.port}` : ''}/precos`;

/**
 * Super Admin → Preço. O Comandou tem um valor único (plano "comandou"): o mesmo preço para
 * qualquer restaurante, com tudo incluso e sem limites. Os planos antigos ficam só como histórico
 * e quem ainda está neles passa para o valor único na próxima mensalidade.
 */
export function PlansPage() {
  const { data, error, reload } = useLoad<Plan[]>('/platform/plans');
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState<PlanModule | null>(null);
  const [asking, setAsking] = useState<PlanModule | null>(null);
  const single = data?.find((p) => p.code === SINGLE_PLAN_CODE) ?? null;
  const legacy = (data ?? []).filter(
    (p) => p.code !== SINGLE_PLAN_CODE && (p.subscribers > 0 || p.active),
  );
  const moving = single?.scheduledIn ?? 0;
  const off = single ? modulesOffOf(single) : [];

  /** Liga ou desliga a parte e grava na hora: libera (ou tira) para os restaurantes e o site. */
  async function setPart(m: PlanModule, turnOn: boolean) {
    if (!single) return;
    setSaving(m);
    const next = turnOn
      ? off.filter((x) => x !== m)
      : PLAN_MODULES.map((x) => x.key).filter((k) => k === m || off.includes(k));
    try {
      await api(`/platform/plans/${single.id}`, {
        method: 'PUT',
        json: planBody(single, { off: next }),
      });
      toast(
        turnOn
          ? `${planModuleLabel(m)} liberado para os restaurantes e na landing page`
          : `${planModuleLabel(m)} saiu da assinatura`,
        'success',
      );
      reload();
    } catch (err) {
      toast((err as Error).message, 'danger');
    } finally {
      setSaving(null);
      setAsking(null);
    }
  }
  const toggle = (m: PlanModule) => {
    if (off.includes(m)) void setPart(m, true);
    else setAsking(m);
  };

  return (
    <>
      <PageHead
        page
        title="Preço"
        sub={
          <span>
            Valor único: o mesmo preço e os mesmos serviços para qualquer restaurante, sem cobrança
            por pessoa, produto ou pedido.
          </span>
        }
        actions={
          <>
            <a className="adm-action" href={pricingUrl()} target="_blank" rel="noreferrer">
              <ExternalLink size={15} /> Ver página de preços
            </a>
            {single && (
              <button className="adm-action adm-action--primary" onClick={() => setEditing(true)}>
                <Pencil size={15} /> Mudar valor
              </button>
            )}
          </>
        }
      />
      {error && <Alert tone="danger">{error}</Alert>}
      {!data ? (
        <Skeleton variant="cards" />
      ) : !single ? (
        <Card>
          <EmptyState
            title="Valor único ainda não criado"
            description="Ele é criado sozinho quando o banco é atualizado. Atualize o sistema e abra esta tela de novo."
          />
        </Card>
      ) : (
        <>
          <div className="adm-grid">
            <Tile
              label="Mensalidade"
              value={brl(single.priceMonthly)}
              sub="por mês, para qualquer restaurante"
            />
            <Tile
              label="Teste grátis"
              value={single.trialDays > 0 ? `${single.trialDays} dias` : 'Sem teste'}
              sub="para todo restaurante novo"
            />
            <Tile
              label="No valor único"
              value={single.subscribers}
              sub={single.subscribers === 1 ? 'restaurante' : 'restaurantes'}
            />
            <Tile
              label="Mudando na próxima mensalidade"
              value={moving}
              sub={moving === 1 ? 'restaurante em plano antigo' : 'restaurantes em plano antigo'}
              level={moving > 0 ? 'info' : 'off'}
            />
          </div>
          <Alert tone="info">
            <strong>Este valor aparece na hora</strong> no site do Comandou, na página de preços (
            <code>/precos</code>) e na tela <strong>Assinatura</strong> de cada restaurante. Quem
            está em teste paga este valor quando o teste vencer. Mudar o valor vale para a{' '}
            <strong>próxima mensalidade</strong> de todo mundo; as faturas já geradas não mudam.
          </Alert>
          <Card title="Partes do sistema na assinatura">
            <p className="adm-sub" style={{ whiteSpace: 'normal', margin: '0 0 12px' }}>
              Toque para liberar ou tirar. Liberou, todos os restaurantes do valor único já podem
              usar e a parte aparece na landing page com o texto do quadrado. Nada do que o
              restaurante cadastrou é apagado.
            </p>
            <ModuleTiles off={off} onToggle={toggle} busy={saving} />
          </Card>
          {legacy.length > 0 && (
            <Card title="Planos antigos" bodyless>
              <p className="adm-sub" style={{ whiteSpace: 'normal', margin: '12px 16px' }}>
                Não aparecem mais para ninguém. Quem ainda está num deles continua com o período já
                pago e passa para o valor único na próxima mensalidade.
              </p>
              <div style={{ overflowX: 'auto' }}>
                <table className="cm-table">
                  <thead>
                    <tr>
                      <th>Plano</th>
                      <th className="cm-num">Preço antigo</th>
                      <th className="cm-num">Restaurantes ainda nele</th>
                    </tr>
                  </thead>
                  <tbody>
                    {legacy.map((p) => (
                      <tr key={p.id}>
                        <td>
                          <strong>{p.name}</strong> <span className="cm-hint">{p.code}</span>{' '}
                          {p.active && <Badge tone="warning">ainda ativo</Badge>}
                        </td>
                        <td className="cm-num">{brl(p.priceMonthly)}</td>
                        <td className="cm-num">{p.subscribers}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      )}
      <Modal
        open={!!asking}
        title={asking ? `Tirar ${planModuleLabel(asking)} da assinatura?` : ''}
        onClose={() => setAsking(null)}
        footer={
          <>
            <Button variant="ghost" type="button" onClick={() => setAsking(null)}>
              Cancelar
            </Button>
            <Button
              variant="danger"
              loading={!!saving}
              onClick={() => asking && void setPart(asking, false)}
            >
              Tirar da assinatura
            </Button>
          </>
        }
      >
        <p style={{ margin: 0 }}>
          Sai na hora para todos os restaurantes do valor único, inclusive quem já assina, e some da
          landing page. Nada do que eles cadastraram é apagado: ligou de novo, volta como estava.
        </p>
      </Modal>
      {editing && single && (
        <PlanModal
          plan={single}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            reload();
          }}
        />
      )}
    </>
  );
}

function PlanModal({ plan, onClose, onSaved }: { plan: Plan; onClose(): void; onSaved(): void }) {
  const toast = useToast();
  const [f, setF] = useState({
    price: plan.priceMonthly.replace('.', ','),
    trialDays: String(plan.trialDays ?? 0),
    tagline: plan.tagline ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  // "1.234,56" (padrão brasileiro) ou "99.90".
  const raw = f.price.trim();
  const price = raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw;
  const priceOk = /^\d+(\.\d{1,2})?$/.test(price) && Number(price) > 0;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/platform/plans/${plan.id}`, {
        method: 'PUT',
        json: planBody(plan, {
          price: price.includes('.') ? price : `${price}.00`,
          trialDays: Number(f.trialDays || 0),
          tagline: f.tagline,
        }),
      });
      toast('Valor atualizado', 'success');
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      title="Mudar valor"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="submit"
            form="preco-form"
            loading={busy}
            disabled={!priceOk || Number(f.trialDays || 0) > 90}
          >
            Salvar
          </Button>
        </>
      }
    >
      <form id="preco-form" onSubmit={submit} style={{ display: 'grid', gap: 12 }}>
        <TextField
          label="Mensalidade (R$)"
          inputMode="decimal"
          value={f.price}
          onChange={(e) => set('price')(e.target.value)}
          error={f.price && !priceOk ? 'Ex.: 400,00' : undefined}
          hint="Vale para a próxima mensalidade de todos os restaurantes"
        />
        <TextField
          label="Dias de teste"
          inputMode="numeric"
          value={f.trialDays}
          onChange={(e) => set('trialDays')(e.target.value.replace(/\D/g, '').slice(0, 2))}
          hint="Teste grátis de todo restaurante novo, inclusive quem se cadastra pelo site (comandou.com). 0 fecha o cadastro pelo site."
        />
        <TextField
          label="Frase curta"
          value={f.tagline}
          maxLength={160}
          onChange={(e) => set('tagline')(e.target.value)}
          hint="Aparece embaixo do preço"
        />
        {error && <Alert tone="danger">{error}</Alert>}
      </form>
    </Modal>
  );
}
