import { SUBSCRIPTION_LABELS } from '@comandou/shared';
import { ExternalLink, Plus, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Alert, Button, Modal, Skeleton, useToast } from '../design-system';
import { api } from '../lib/api';
import { useAutoReload, useLoad } from './OverviewPages';
import { baseDomain, TENANT_STATUS, useOpenTenant } from './TenantsPages';
import { TenantUpgradeStrip } from './tenant-upgrade';
import type { SitesReport, SiteStatus, TenantRow, TenantUpgradeJob } from './types';
import { ago, bytes, Dot, Level, Monogram, Tag, useInterval } from './ui';
import { SystemUpdateBar } from './UpdatePanel';

/**
 * Super Admin › Restaurantes no jeito de uma tela de infraestrutura (0.350, pedido do David com
 * prints de outro painel: "cada restaurante é de um jeito diferente e pode ser em um servidor
 * diferente"). No topo, uma barra só, sem busca desde a 0.373 (pedido do David: "retira a barra
 * de pesquisa e posicionar melhor os botões"): a atualização do sistema (`SystemUpdateBar`) à
 * esquerda e Conferir e Novo à direita; no celular cada um ocupa a sua linha inteira. O andamento
 * da atualização desce para a linha de baixo. Uma linha por restaurante com a
 * conferência do site (HTTP e tempo), o que fazer (atualizar, abrir), o ambiente (banco e
 * versão), o servidor e o último backup com o teste.
 *
 * A lista vem de `GET /platform/tenants` (rápida) e a conferência de `GET /platform/sites`
 * (testa cada site de fora, alguns segundos), juntadas pelo id. A conferência refaz a cada 30 s e
 * na hora em que a versão instalada do sistema muda (o "Atualizar" da linha acende sozinho).
 */

const STATE: Record<SiteStatus['state'], [string, Level]> = {
  online: ['No ar', 'ok'],
  attention: ['Pede atenção', 'warn'],
  offline: ['Fora do ar', 'bad'],
  suspended: ['Suspenso', 'warn'],
  setup: ['Em cadastro', 'info'],
};

const BACKUP_LATE_H = 26;

/** Site mais lento que isso (ou banco) deixa a linha amarela. */
export const SLOW_SITE_MS = 1500;
export const SLOW_DB_MS = 300;

/**
 * Cor da linha inteira (pedido do David, 0.354): verde com o site respondendo bem, amarelo lento
 * ou pedindo atenção, vermelho fora do ar. Suspenso e em cadastro ficam sem cor.
 */
export function signalOf(s: SiteStatus | null): 'good' | 'fair' | 'down' | null {
  if (!s) return null;
  if (s.state === 'offline') return 'down';
  if (s.state !== 'online' && s.state !== 'attention') return null;
  const slow = (s.web?.ms ?? 0) > SLOW_SITE_MS || (s.database.check?.ms ?? 0) > SLOW_DB_MS;
  return s.state === 'attention' || slow ? 'fair' : 'good';
}

/** Backup que pede atenção: nenhum bom, atrasado, o último falhou ou o teste falhou. */
export function backupLevel(b: SiteStatus['backup']): { level: Level; label: string } {
  if (!b.lastOkAt) return { level: 'bad', label: 'Sem backup' };
  if (b.lastStatus === 'failed') return { level: 'bad', label: 'Falhou' };
  const h = (Date.now() - new Date(b.lastOkAt).getTime()) / 3_600_000;
  if (h > BACKUP_LATE_H) return { level: 'warn', label: 'Atrasado' };
  if (b.testStatus === 'failed') return { level: 'warn', label: 'Teste falhou' };
  return { level: 'ok', label: 'OK' };
}

export function TenantsPage() {
  const list = useLoad<TenantRow[]>('/platform/tenants');
  useAutoReload(list.reload);
  const [fresh, setFresh] = useState(0);
  const sites = useLoad<SitesReport>(`/platform/sites${fresh ? '?fresh=1' : ''}`, [fresh]);
  useAutoReload(sites.reload, 30_000);
  const { open, busy, sheet } = useOpenTenant();
  const navigate = useNavigate();
  const [upgrade, setUpgrade] = useState<SiteStatus | null>(null);
  const toast = useToast();
  const ups = useTenantUpgrades((job, name) => {
    if (job.status === 'done')
      toast(
        `${name ?? 'Restaurante'} atualizado para ${job.version ?? 'a versão nova'}`,
        'success',
      );
    else
      toast(
        `A atualização de ${name ?? 'um restaurante'} parou: ${job.error ?? job.step ?? 'erro'}`,
        'danger',
      );
    setFresh((n) => n + 1);
  }, list.data);

  const byId = useMemo(
    () => new Map((sites.data?.sites ?? []).map((s) => [s.id, s])),
    [sites.data],
  );
  const rows = (list.data ?? []).map((t) => ({ t, s: byId.get(t.id) ?? null }));
  return (
    <>
      <div className="adm-section">
        <div className="adm-infra__bar adm-tl-top">
          <SystemUpdateBar onInstalled={() => setFresh((n) => n + 1)} />
          <div className="adm-tl-top__actions">
            <button
              className="adm-action"
              onClick={() => setFresh((n) => n + 1)}
              title="Conferir todos os sites agora"
            >
              <RefreshCw size={15} /> Conferir
            </button>
            <button
              className="adm-action adm-action--primary"
              onClick={() => navigate('/restaurantes/novo')}
            >
              <Plus size={15} /> Novo
            </button>
          </div>
        </div>
        {list.error && <Alert tone="danger">{list.error}</Alert>}
        {sites.error && <Alert tone="warning">Conferência dos sites: {sites.error}</Alert>}

        <div className="adm-panel">
          {!list.data ? (
            <div className="adm-panel__body">
              <Skeleton variant="table" />
            </div>
          ) : rows.length === 0 ? (
            <div className="adm-empty">Nenhum restaurante aqui</div>
          ) : (
            <div className="adm-infra" role="table" aria-label="Restaurantes">
              <div className="adm-infra__row adm-infra__head" role="row">
                <span role="columnheader">Situação</span>
                <span role="columnheader">Restaurante</span>
                <span role="columnheader">Ambiente</span>
                <span role="columnheader">Servidor</span>
                <span role="columnheader">Último backup</span>
                <span role="columnheader" className="adm-infra__actions-head">
                  Ações
                </span>
              </div>
              {rows.map(({ t, s }) => (
                <Row
                  key={t.id}
                  t={t}
                  s={s}
                  checking={!sites.data}
                  busy={busy === t.id}
                  onOpen={() => void open(t.id)}
                  upgradeJob={ups.shown.get(t.id) ?? null}
                  onUpgrade={() => s && setUpgrade(s)}
                  onClick={() => navigate(`/restaurantes/${t.id}`)}
                />
              ))}
            </div>
          )}
        </div>
      </div>
      <UpgradeModal
        s={upgrade}
        onClose={() => setUpgrade(null)}
        onStarted={(s) => ups.started(s.id, s.version.main)}
      />
      {sheet}
    </>
  );
}

function Row({
  t,
  s,
  checking,
  busy,
  upgradeJob,
  onOpen,
  onUpgrade,
  onClick,
}: {
  t: TenantRow;
  s: SiteStatus | null;
  checking: boolean;
  busy: boolean;
  upgradeJob: TenantUpgradeJob | null;
  onOpen: () => void;
  onUpgrade: () => void;
  onClick: () => void;
}) {
  const [label, level] = s
    ? STATE[s.state]
    : (TENANT_STATUS[t.status] ?? [t.status, 'off' as Level]);
  const sub =
    t.subscriptionStatus && t.subscriptionStatus !== 'active'
      ? (SUBSCRIPTION_LABELS[t.subscriptionStatus as keyof typeof SUBSCRIPTION_LABELS] ??
        t.subscriptionStatus)
      : null;
  const bk = s ? backupLevel(s.backup) : null;
  const web = s?.web;
  const upgrading = upgradeJob?.status === 'queued' || upgradeJob?.status === 'running';
  return (
    <div
      className="adm-infra__row is-link"
      role="row"
      data-state={s?.state}
      data-signal={signalOf(s) ?? undefined}
      onClick={onClick}
    >
      <span className="adm-infra__cell" role="cell">
        {checking && !s ? (
          <span className="adm-infra__wait">Conferindo…</span>
        ) : (
          <>
            <Tag level={level}>{label}</Tag>
            {(web || s?.issues[0]) && (
              <span className="adm-row__meta adm-infra__mono">
                {web
                  ? web.ok
                    ? `${web.http} · ${web.ms} ms`
                    : (web.error ?? `respondeu ${web.http}`)
                  : s?.issues[0]}
              </span>
            )}
          </>
        )}
      </span>
      <span className="adm-infra__cell adm-infra__site" role="cell">
        <Monogram name={t.name} src={t.iconUrl} />
        <span className="adm-infra__name">
          <Link
            to={`/restaurantes/${t.id}`}
            className="adm-row__title"
            onClick={(e) => e.stopPropagation()}
          >
            {t.name}
          </Link>
          <span className="adm-row__meta adm-infra__mono">
            {t.slug}.{baseDomain()}
          </span>
          <span className="adm-row__meta">
            {t.planName ?? 'Sem plano'}
            {sub ? ` · ${sub}` : ''} · {t.ordersMonth} pedidos no mês
          </span>
        </span>
      </span>
      <span className="adm-infra__cell" role="cell">
        <span className="adm-infra__strong adm-infra__mono">{t.dbName ?? 'banco central'}</span>
        <span className="adm-row__meta">
          {t.dbName ? 'banco próprio' : 'compartilhado'}
          {s?.version.current ? ` · comandou ${s.version.current.replace(/^v/, '')}` : ''}
        </span>
        {s?.version.behind && <Tag level="info">Versão nova disponível</Tag>}
      </span>
      <span className="adm-infra__cell" role="cell">
        {s ? (
          <>
            <span className="adm-infra__strong">
              {s.database.server === 'Central' ? 'Principal' : s.database.server}{' '}
              {s.database.serverHost && (
                <span className="adm-row__meta adm-infra__mono">{s.database.serverHost}</span>
              )}
            </span>
            <span className="adm-infra__dot">
              <Dot
                level={
                  s.database.check
                    ? s.database.check.ok
                      ? 'ok'
                      : 'bad'
                    : s.database.serverOk === false
                      ? 'bad'
                      : 'off'
                }
              />
              {s.database.check
                ? s.database.check.ok
                  ? `banco responde · ${s.database.check.ms} ms`
                  : `banco: ${s.database.check.error}`
                : 'sem conferência'}
            </span>
          </>
        ) : (
          <span className="adm-row__meta">{checking ? '…' : '—'}</span>
        )}
      </span>
      <span className="adm-infra__cell" role="cell">
        {s && bk ? (
          <>
            <Tag level={bk.level}>{bk.label}</Tag>
            {s.backup.lastOkAt && (
              <span className="adm-row__meta">
                há {ago(s.backup.lastOkAt).replace(/^há /, '')}
                {s.backup.sizeBytes ? ` · ${bytes(s.backup.sizeBytes)}` : ''}
              </span>
            )}
            <span className="adm-row__meta">
              {s.backup.testedAt
                ? `teste ${s.backup.testStatus === 'ok' ? 'íntegro' : 'falhou'} ${ago(s.backup.testedAt)}`
                : 'sem teste'}
            </span>
          </>
        ) : (
          <span className="adm-row__meta">{checking ? '…' : '—'}</span>
        )}
      </span>
      <span className="adm-infra__cell adm-infra__actions" role="cell">
        {(s?.version.upgradable || upgrading) && (
          <Button
            size="sm"
            loading={upgrading}
            disabled={upgrading}
            onClick={(e) => {
              e.stopPropagation();
              onUpgrade();
            }}
          >
            {upgrading ? 'Atualizando…' : 'Atualizar'}
          </Button>
        )}
        {t.status === 'provisioned' && (
          <button
            type="button"
            className="adm-icon-btn"
            title="Abrir o sistema do restaurante"
            aria-label={`Abrir ${t.name}`}
            aria-busy={busy}
            onClick={(e) => {
              e.stopPropagation();
              onOpen();
            }}
          >
            <ExternalLink size={16} />
          </button>
        )}
      </span>
      {upgradeJob && (
        <TenantUpgradeStrip
          job={upgradeJob}
          onRetry={s?.version.upgradable ? onUpgrade : undefined}
        />
      )}
    </div>
  );
}

/** Quanto tempo a faixa verde de "Atualizado" fica na linha depois que termina. */
const DONE_VISIBLE_MS = 15_000;
/** Consulta do andamento enquanto algum restaurante atualiza (e sem nada, de vez em quando). */
const UPGRADE_POLL_MS = 2_500;

/**
 * Atualizações de restaurante da lista (`GET /platform/tenant-upgrades`): consulta a cada 2,5 s
 * enquanto houver uma na fila ou rodando, avisa quando termina (`onFinished`) e deixa o
 * "Atualizado" na linha por alguns segundos. As que pararam ficam à vista (a API devolve só os
 * últimos 10 min). Também mostra as agendadas, que começam sozinhas.
 */
function useTenantUpgrades(
  onFinished: (job: TenantUpgradeJob, name: string | null) => void,
  tenants: TenantRow[] | null,
) {
  const res = useLoad<TenantUpgradeJob[]>('/platform/tenant-upgrades');
  const [local, setLocal] = useState<Map<string, TenantUpgradeJob>>(new Map());
  const [justDone, setJustDone] = useState<Set<string>>(new Set());
  const jobs = useMemo(() => {
    const m = new Map((res.data ?? []).map((j) => [j.tenantId, j]));
    // Recém-pedida e o servidor ainda não mostrou: fica a da tela (na fila).
    for (const [id, j] of local) {
      const srv = m.get(id);
      if (!srv || Date.parse(srv.createdAt) < Date.parse(j.createdAt) - 5_000) m.set(id, j);
    }
    return m;
  }, [res.data, local]);
  const active = [...jobs.values()].some((j) => j.status === 'queued' || j.status === 'running');
  useAutoReload(res.reload, 20_000);
  useInterval(res.reload, active ? UPGRADE_POLL_MS : null);

  const prev = useRef(new Map<string, TenantUpgradeJob['status']>());
  const finished = useRef(onFinished);
  finished.current = onFinished;
  const names = useRef(tenants);
  names.current = tenants;
  useEffect(() => {
    if (!res.data) return;
    for (const j of res.data) {
      const was = prev.current.get(j.tenantId);
      if (
        (was === 'queued' || was === 'running') &&
        (j.status === 'done' || j.status === 'failed')
      ) {
        finished.current(j, names.current?.find((t) => t.id === j.tenantId)?.name ?? null);
        if (j.status === 'done') {
          setJustDone((s) => new Set(s).add(j.tenantId));
          setTimeout(
            () =>
              setJustDone((s) => {
                const n = new Set(s);
                n.delete(j.tenantId);
                return n;
              }),
            DONE_VISIBLE_MS,
          );
        }
        setLocal((m) => {
          const n = new Map(m);
          n.delete(j.tenantId);
          return n;
        });
      }
      prev.current.set(j.tenantId, j.status);
    }
  }, [res.data]);

  // Concluída só aparece logo depois de terminar com a tela aberta; parada fica à vista.
  const shown = useMemo(
    () => new Map([...jobs].filter(([id, j]) => j.status !== 'done' || justDone.has(id))),
    [jobs, justDone],
  );
  return {
    shown,
    started(tenantId: string, version: string | null) {
      const now = new Date().toISOString();
      prev.current.set(tenantId, 'queued');
      setLocal((m) =>
        new Map(m).set(tenantId, {
          tenantId,
          status: 'queued',
          step: null,
          error: null,
          version,
          createdAt: now,
          startedAt: null,
          finishedAt: null,
        }),
      );
      res.reload();
    },
  };
}

/** "Atualizar" da linha: o mesmo da aba Banco de dados (backup, migrações, sem voltar). */
function UpgradeModal({
  s,
  onClose,
  onStarted,
}: {
  s: SiteStatus | null;
  onClose: () => void;
  onStarted: (s: SiteStatus) => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      open={!!s}
      title={s ? `Atualizar ${s.name} para a ${s.version.main}?` : ''}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Voltar
          </Button>
          <Button
            loading={busy}
            onClick={async () => {
              if (!s) return;
              setBusy(true);
              try {
                await api(`/platform/tenants/${s.id}/version/upgrade`, { method: 'POST' });
                // O andamento aparece na linha do restaurante (barra e etapas).
                onStarted(s);
                onClose();
              } catch (e) {
                toast((e as Error).message, 'danger');
              } finally {
                setBusy(false);
              }
            }}
          >
            Atualizar agora
          </Button>
        </>
      }
    >
      {s && (
        <>
          <p>
            O restaurante sai da {s.version.current} e passa para a {s.version.main}. Primeiro é
            feito um backup do banco dele (se o backup estiver ligado), depois as migrações da
            versão nova. Leva poucos minutos.
          </p>
          <Alert tone="warning">
            Não dá para voltar para a versão anterior depois de atualizar. Prefira um horário com
            pouco movimento.
          </Alert>
        </>
      )}
    </Modal>
  );
}
