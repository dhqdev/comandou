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
import { singlePlanList } from '../pages/pricing/pricing-data';
import { brl } from '../lib/money';
import { useLoad } from './OverviewPages';
import { baseDomain } from './TenantsPages';
import type { Plan } from './types';
import { PageHead, Tile } from './ui';

/**
 * Partes do sistema na assinatura (pedido do David, 0.339: "quadrados para eu liberar para a
 * assinatura"). Cada quadrado liga ou desliga uma parte para todos os restaurantes do valor
 * único; a API recusa as rotas da parte desligada (`@PlanModule`), o app tira do menu e o site e
 * a página de preços mostram só o que está ligado. Os travados são a base do sistema.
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
}: {
  off: readonly PlanModule[];
  onToggle?: (m: PlanModule) => void;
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
              <small>{on ? m.hint : 'Fora da assinatura'}</small>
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
  const [editing, setEditing] = useState(false);
  const single = data?.find((p) => p.code === SINGLE_PLAN_CODE) ?? null;
  const legacy = (data ?? []).filter(
    (p) => p.code !== SINGLE_PLAN_CODE && (p.subscribers > 0 || p.active),
  );
  const moving = single?.scheduledIn ?? 0;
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
                <Pencil size={15} /> Mudar valor e partes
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
              Valem para todos os restaurantes do valor único e aparecem no site e na página de
              preços. Troque em Mudar valor e partes.
            </p>
            <ModuleTiles off={modulesOffOf(single)} />
          </Card>
          <Card title="O que aparece na página de preços">
            <p className="adm-sub" style={{ whiteSpace: 'normal', margin: '0 0 8px' }}>
              {single.tagline || 'Tudo do sistema por um valor fixo.'}
            </p>
            <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 4 }}>
              {/* A mesma lista da página de preços: destaques, a base e as partes ligadas. */}
              {singlePlanList(single).map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ul>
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
    highlights: (plan.highlights ?? []).join('\n'),
  });
  const before = modulesOffOf(plan);
  const [off, setOff] = useState<PlanModule[]>(before);
  const toggle = (m: PlanModule) =>
    setOff((cur) =>
      cur.includes(m)
        ? cur.filter((x) => x !== m)
        : PLAN_MODULES.map((x) => x.key).filter((k) => k === m || cur.includes(k)),
    );
  const turningOff = off.filter((m) => !before.includes(m));
  const highlights = f.highlights
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  // Destaque que ainda fala de uma parte que saiu do plano (a página de preços mentiria).
  const stale = highlights.filter((h) =>
    off.some((m) => h.toLowerCase().includes(planModuleLabel(m).toLowerCase())),
  );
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
    // Valor único: sempre sem limites, ativo, padrão e na página de preços; as partes saem dos
    // quadrados.
    const body = {
      name: plan.name,
      priceMonthly: price.includes('.') ? price : `${price}.00`,
      maxUsers: null,
      maxProducts: null,
      maxOrdersMonth: null,
      trialDays: Number(f.trialDays || 0),
      // Nota fiscal, WhatsApp e domínio próprio seguem nas colunas antigas; o resto em modulesOff.
      ...splitModulesOff(off),
      isDefault: true,
      active: true,
      tagline: f.tagline.trim(),
      highlights,
      featured: true,
      showPublic: true,
      sortOrder: plan.sortOrder,
    };
    try {
      await api(`/platform/plans/${plan.id}`, { method: 'PUT', json: body });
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
      size="lg"
      title="Valor único"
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
            disabled={!priceOk || highlights.length > 8 || Number(f.trialDays || 0) > 90}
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
        <fieldset className="adm-plan-parts">
          <legend>Partes do sistema</legend>
          <p className="cm-hint">
            Toque para liberar ou tirar. Vale para todos os restaurantes do valor único, inclusive
            quem já assina, e aparece na hora no site e na página de preços. Nada do que o
            restaurante cadastrou é apagado.
          </p>
          <ModuleTiles off={off} onToggle={toggle} />
          {turningOff.length > 0 && (
            <Alert tone="warning">
              Ao salvar, sai da assinatura de todos: {turningOff.map(planModuleLabel).join(', ')}.
            </Alert>
          )}
        </fieldset>
        <label className="cm-field" style={{ display: 'grid', gap: 4 }}>
          <span className="cm-label">Destaques (um por linha, até 8)</span>
          <textarea
            className="cm-input"
            rows={4}
            value={f.highlights}
            onChange={(e) => set('highlights')(e.target.value)}
            placeholder={'Suporte pelo WhatsApp\nAtualizações sem custo'}
          />
          <span className={highlights.length > 8 ? 'cm-error-text' : 'cm-hint'}>
            {highlights.length > 8
              ? `São ${highlights.length} linhas: deixe no máximo 8`
              : 'Extras que vão no topo da lista. As partes ligadas acima já aparecem sozinhas.'}
          </span>
        </label>
        {stale.length > 0 && (
          <Alert tone="info">
            Estes destaques falam de uma parte que está fora do plano: {stale.join('; ')}. Tire ou
            ajuste para a página de preços não prometer o que não tem.
          </Alert>
        )}
        {error && <Alert tone="danger">{error}</Alert>}
      </form>
    </Modal>
  );
}
