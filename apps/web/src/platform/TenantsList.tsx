import { SUBSCRIPTION_LABELS } from '@comandou/shared';
import { ExternalLink, Plus, RefreshCw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Alert, Button, Modal, Skeleton, useToast } from '../design-system';
import { api } from '../lib/api';
import { useAutoReload, useLoad } from './OverviewPages';
import { baseDomain, TENANT_STATUS, useOpenTenant } from './TenantsPages';
import type { SitesReport, SiteStatus, TenantRow } from './types';
import { ago, bytes, Dot, Level, Monogram, PageHead, Tag, Tile } from './ui';

/**
 * Super Admin › Restaurantes no jeito de uma tela de infraestrutura (0.350, pedido do David com
 * prints de outro painel: "cada restaurante é de um jeito diferente e pode ser em um servidor
 * diferente"). Números no topo, filtros com contador e uma linha por restaurante com a
 * conferência do site (HTTP e tempo), o que fazer (atualizar, abrir), o ambiente (banco e
 * versão), o servidor e o último backup com o teste.
 *
 * A lista vem de `GET /platform/tenants` (rápida) e a conferência de `GET /platform/sites`
 * (testa cada site de fora, alguns segundos), juntadas pelo id. A conferência refaz a cada minuto.
 */

type Filter = 'all' | 'offline' | 'attention' | 'backup' | 'version' | 'suspended';

const STATE: Record<SiteStatus['state'], [string, Level]> = {
  online: ['No ar', 'ok'],
  attention: ['Pede atenção', 'warn'],
  offline: ['Fora do ar', 'bad'],
  suspended: ['Suspenso', 'warn'],
  setup: ['Em cadastro', 'info'],
};

const BACKUP_LATE_H = 26;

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
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const q = new URLSearchParams(search ? { search } : {});
  const list = useLoad<TenantRow[]>(`/platform/tenants?${q}`);
  useAutoReload(list.reload);
  const [fresh, setFresh] = useState(0);
  const sites = useLoad<SitesReport>(`/platform/sites${fresh ? '?fresh=1' : ''}`, [fresh]);
  useAutoReload(sites.reload, 60_000);
  const { open, busy, sheet } = useOpenTenant();
  const navigate = useNavigate();
  const [upgrade, setUpgrade] = useState<SiteStatus | null>(null);

  const byId = useMemo(
    () => new Map((sites.data?.sites ?? []).map((s) => [s.id, s])),
    [sites.data],
  );
  const rows = (list.data ?? []).map((t) => ({ t, s: byId.get(t.id) ?? null }));
  const checked = rows.filter((r) => r.s);
  const count = {
    all: rows.length,
    offline: checked.filter((r) => r.s!.state === 'offline').length,
    attention: checked.filter((r) => r.s!.state === 'attention').length,
    backup: checked.filter(
      (r) => r.s!.status === 'provisioned' && backupLevel(r.s!.backup).level !== 'ok',
    ).length,
    version: checked.filter((r) => r.s!.version.behind).length,
    suspended: rows.filter((r) => r.t.status === 'suspended').length,
  };
  const shown = rows.filter(({ t, s }) => {
    if (filter === 'all') return true;
    if (filter === 'suspended') return t.status === 'suspended';
    if (!s) return false;
    if (filter === 'offline') return s.state === 'offline';
    if (filter === 'attention') return s.state === 'attention';
    if (filter === 'backup')
      return s.status === 'provisioned' && backupLevel(s.backup).level !== 'ok';
    return s.version.behind;
  });

  // Números do topo, só de quem já foi conferido.
  const live = checked.filter((r) => r.s!.status === 'provisioned');
  const dedicated = checked.filter((r) => r.s!.database.kind === 'dedicated').length;
  const servers = new Map<string, boolean | null>();
  for (const { s } of checked) {
    const key = s!.database.serverHost ?? 'principal';
    const ok = s!.database.serverHost ? s!.database.serverOk : true;
    servers.set(key, servers.get(key) === false ? false : ok);
  }
  const serversDown = [...servers.values()].filter((v) => v === false).length;
  const backupsOk = live.filter((r) => backupLevel(r.s!.backup).level === 'ok').length;
  const untested = live.filter((r) => !r.s!.backup.testedAt).length;

  const pill = (k: Filter, label: string) => (
    <button
      key={k}
      type="button"
      className="adm-chip"
      aria-pressed={filter === k}
      onClick={() => setFilter(k)}
    >
      {label} <span className="adm-chip__n">{count[k]}</span>
    </button>
  );

  return (
    <>
      <PageHead
        page
        title="Restaurantes"
        sub={
          <span>
            {list.data ? `${list.data.length} clientes` : '…'}
            {sites.data ? ` · conferido ${ago(sites.data.checkedAt)}` : ' · conferindo os sites…'}
          </span>
        }
        actions={
          <>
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
          </>
        }
      />
      <div className="adm-section">
        <div className="adm-grid adm-infra__tiles">
          <Tile
            label="Sites"
            value={sites.data ? `${live.length - count.offline} no ar` : '…'}
            level={count.offline ? 'bad' : sites.data ? 'ok' : undefined}
            sub={`${count.offline} fora do ar · ${count.attention} pedem atenção`}
          />
          <Tile
            label="Bancos"
            value={sites.data ? `${dedicated} próprios` : '…'}
            sub={`${checked.length - dedicated} no banco central`}
          />
          <Tile
            label="Servidores"
            value={sites.data ? `${servers.size - serversDown} no ar` : '…'}
            level={serversDown ? 'bad' : sites.data ? 'ok' : undefined}
            sub={`${serversDown} fora do ar`}
          />
          <Tile
            label="Backups"
            value={sites.data ? `${backupsOk} ok` : '…'}
            level={count.backup ? 'warn' : sites.data ? 'ok' : undefined}
            sub={`${count.backup} com atenção · ${untested} sem teste`}
          />
          <Tile
            label="Versões"
            value={sites.data ? (count.version ? `${count.version} atrás` : 'em dia') : '…'}
            level={count.version ? 'info' : undefined}
            sub={`versão do sistema: ${sites.data?.sites[0]?.version.main?.replace(/^v/, '') ?? '—'}`}
          />
        </div>

        <div className="adm-infra__bar">
          <input
            className="cm-input"
            placeholder="Pesquisar"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar restaurante por nome, endereço, CNPJ ou cidade"
          />
          <div className="adm-chips" role="group" aria-label="Mostrar">
            {pill('all', 'Todos')}
            {pill('offline', 'Fora do ar')}
            {pill('attention', 'Pede atenção')}
            {pill('backup', 'Backup com atenção')}
            {pill('version', 'Com versão nova')}
            {pill('suspended', 'Suspensos')}
          </div>
        </div>
        {list.error && <Alert tone="danger">{list.error}</Alert>}
        {sites.error && <Alert tone="warning">Conferência dos sites: {sites.error}</Alert>}

        <div className="adm-panel">
          {!list.data ? (
            <div className="adm-panel__body">
              <Skeleton variant="table" />
            </div>
          ) : shown.length === 0 ? (
            <div className="adm-empty">Nenhum restaurante aqui</div>
          ) : (
            <div className="adm-infra" role="table" aria-label="Restaurantes">
              <div className="adm-infra__row adm-infra__head" role="row">
                <span role="columnheader">Situação</span>
                <span role="columnheader">Restaurante</span>
                <span role="columnheader">Ações</span>
                <span role="columnheader">Ambiente</span>
                <span role="columnheader">Servidor</span>
                <span role="columnheader">Último backup</span>
              </div>
              {shown.map(({ t, s }) => (
                <Row
                  key={t.id}
                  t={t}
                  s={s}
                  checking={!sites.data}
                  busy={busy === t.id}
                  onOpen={() => void open(t.id)}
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
        onDone={() => setFresh((n) => n + 1)}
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
  onOpen,
  onUpgrade,
  onClick,
}: {
  t: TenantRow;
  s: SiteStatus | null;
  checking: boolean;
  busy: boolean;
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
  return (
    <div className="adm-infra__row is-link" role="row" data-state={s?.state} onClick={onClick}>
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
      <span className="adm-infra__cell adm-infra__actions" role="cell">
        {s?.version.upgradable && (
          <Button
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              onUpgrade();
            }}
          >
            Atualizar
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
      <span className="adm-infra__cell" role="cell">
        <span className="adm-infra__strong adm-infra__mono">
          {t.dbName ?? 'banco central'}{' '}
          <span className="adm-row__meta">{t.dbName ? 'banco próprio' : 'compartilhado'}</span>
        </span>
        {s?.version.current && (
          <span className="adm-row__meta">comandou {s.version.current.replace(/^v/, '')}</span>
        )}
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
    </div>
  );
}

/** "Atualizar" da linha: o mesmo da aba Banco de dados (backup, migrações, sem voltar). */
function UpgradeModal({
  s,
  onClose,
  onDone,
}: {
  s: SiteStatus | null;
  onClose: () => void;
  onDone: () => void;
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
                toast('Atualização começou. Leva poucos minutos.', 'success');
                onClose();
                onDone();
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
