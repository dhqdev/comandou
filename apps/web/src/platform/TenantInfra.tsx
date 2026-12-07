import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { Alert, Button, Skeleton, useToast } from '../design-system';
import { dateTime } from '../features/ui/format';
import { api } from '../lib/api';
import { useAutoReload, useLoad } from './OverviewPages';
import { backupLevel } from './TenantsList';
import type { SiteStatus, TenantBackups } from './types';
import { ago, bytes, Dot, Tag } from './ui';

/**
 * Super Admin › Restaurante › Servidor e backups (0.350, pedido do David com o print do outro
 * painel): a conferência do site de fora (HTTP, tempo, domínios, banco, WhatsApp, versão) e os
 * backups deste restaurante, cada um com o teste de restauração, com "Backup agora" e "Testar
 * backups" só dele. O resto da aba (banco, mover, trocar de servidor) segue no DatabasePanel.
 */
export function TenantInfraPanel({ tenantId }: { tenantId: string }) {
  return (
    <>
      <SiteCheckPanel tenantId={tenantId} />
      <BackupsPanel tenantId={tenantId} />
    </>
  );
}

/**
 * Por que o backup existe (0.354, pedido do David: "cria um backup ao atualizar e não sei onde
 * ver"): o backup de segurança de antes de atualizar, trocar de servidor ou migrar aparece com o
 * nome do que estava para acontecer, e não como "pedido no painel".
 */
export function backupReason(r: {
  final?: boolean;
  reason?: string | null;
  trigger?: string | null;
}): string {
  if (r.final) return 'backup final (ao excluir)';
  if (r.reason === 'upgrade') return 'antes de atualizar a versão';
  if (r.reason === 'transfer') return 'antes de trocar de servidor';
  if (r.reason === 'migration') return 'antes de migrar o cliente';
  if (r.trigger === 'painel') return 'pedido no painel';
  if (r.trigger === 'agendado') return 'diário';
  if (r.trigger === 'deploy') return 'antes da atualização do sistema';
  if (r.trigger === 'manual') return 'linha de comando';
  return r.trigger ?? '';
}

const WA: Record<string, string> = {
  connected: 'conectado',
  qr: 'esperando o QR Code',
  connecting: 'conectando',
  disconnected: 'desconectado',
  logged_out: 'desconectado no celular',
  unknown: 'sem resposta',
};

function SiteCheckPanel({ tenantId }: { tenantId: string }) {
  const [n, setN] = useState(0);
  const { data: s, error, reload } = useLoad<SiteStatus>(`/platform/sites/${tenantId}`, [n]);
  useAutoReload(reload, 60_000);
  const [at, setAt] = useState(() => new Date().toISOString());
  const check = (c: SiteStatus['web']) =>
    !c ? (
      <span className="adm-row__meta">—</span>
    ) : (
      <span className="adm-infra__dot">
        <Dot level={c.ok ? 'ok' : 'bad'} />
        {c.ok ? `${c.http ?? 'ok'} · ${c.ms} ms` : (c.error ?? `respondeu ${c.http}`)}
      </span>
    );
  return (
    <section className="adm-panel">
      <header className="adm-panel__head adm-infra__panelhead">
        <span>Conferência do site</span>
        <span className="adm-infra__tools">
          <button
            type="button"
            className="adm-action"
            onClick={() => {
              setN((x) => x + 1);
              setAt(new Date().toISOString());
            }}
          >
            <RefreshCw size={14} /> Conferir agora
          </button>
        </span>
      </header>
      <div className="adm-panel__body">
        {error && <Alert tone="danger">{error}</Alert>}
        {!s ? (
          !error && <Skeleton variant="form" />
        ) : (
          <>
            {s.issues.length > 0 && (
              <Alert tone={s.state === 'offline' ? 'danger' : 'warning'}>
                {s.issues.join(' · ')}
              </Alert>
            )}
            <dl className="adm-infra__facts">
              <dt>Site</dt>
              <dd>
                <span className="adm-infra__mono">{s.host}</span> {check(s.web)}
                <span className="adm-row__meta">
                  GET /api/v1/health/site de fora, pelo mesmo caminho do cliente
                </span>
              </dd>
              {s.domains.map((d) => (
                <div key={d.hostname} className="adm-infra__pair">
                  <dt>Domínio próprio</dt>
                  <dd>
                    <span className="adm-infra__mono">{d.hostname}</span>{' '}
                    {d.verified ? check(d.check) : <Tag level="warn">não verificado</Tag>}
                  </dd>
                </div>
              ))}
              <dt>Banco</dt>
              <dd>
                <span className="adm-infra__mono">{s.database.name ?? 'banco central'}</span>{' '}
                {check(s.database.check)}
              </dd>
              <dt>Servidor</dt>
              <dd>
                {s.database.server === 'Central' ? 'Principal' : s.database.server}
                {s.database.serverHost && (
                  <span className="adm-infra__mono"> · {s.database.serverHost}</span>
                )}
              </dd>
              <dt>Versão</dt>
              <dd>
                {s.version.current
                  ? `comandou ${s.version.current.replace(/^v/, '')}`
                  : 'a mesma do sistema'}{' '}
                {s.version.behind && <Tag level="info">versão nova: {s.version.main}</Tag>}
              </dd>
              <dt>WhatsApp</dt>
              <dd>
                {s.whatsapp
                  ? `${WA[s.whatsapp.status] ?? s.whatsapp.status}${s.whatsapp.phone ? ` · ${s.whatsapp.phone}` : ''}`
                  : '—'}
              </dd>
              <dt>Conferido</dt>
              <dd>{dateTime(at)}</dd>
            </dl>
          </>
        )}
      </div>
    </section>
  );
}

function BackupsPanel({ tenantId }: { tenantId: string }) {
  const toast = useToast();
  const { data, error, reload, setData } = useLoad<TenantBackups>(
    `/platform/tenants/${tenantId}/backups`,
  );
  // Com pedido esperando, acompanha mais de perto.
  const waiting = !!data && (!!data.pending.backup || !!data.pending.restoreTest);
  useAutoReload(reload, waiting ? 5_000 : 30_000);
  const [busy, setBusy] = useState<'backup' | 'restore_test' | null>(null);

  async function ask(kind: 'backup' | 'restore_test') {
    setBusy(kind);
    try {
      const r = await api<TenantBackups>(`/platform/tenants/${tenantId}/backups/run`, {
        method: 'POST',
        json: { kind },
      });
      setData(r);
      toast(
        kind === 'backup'
          ? 'Backup pedido: o serviço de backup faz em seguida.'
          : 'Teste pedido: o último backup bom é restaurado num banco temporário.',
        'success',
      );
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(null);
    }
  }

  const last = data?.runs.find((r) => r.status === 'ok');
  const lvl = last
    ? backupLevel({
        lastOkAt: last.finishedAt,
        lastStatus: data!.runs[0]!.status,
        lastAt: data!.runs[0]!.startedAt,
        lastError: null,
        sizeBytes: null,
        testStatus: last.test?.status ?? null,
        testedAt: last.test?.at ?? null,
      })
    : null;

  return (
    <section className="adm-panel">
      <header className="adm-panel__head adm-infra__panelhead">
        <span>Backups {lvl && <Tag level={lvl.level}>{lvl.label}</Tag>}</span>
        <span className="adm-infra__tools">
          <Button variant="secondary" size="sm" onClick={reload}>
            Atualizar
          </Button>
          <Button
            variant="secondary"
            size="sm"
            loading={busy === 'restore_test'}
            disabled={!data?.destination || !!data.pending.restoreTest || !last}
            onClick={() => void ask('restore_test')}
          >
            {data?.pending.restoreTest ? 'Teste pedido…' : 'Testar backups'}
          </Button>
          <Button
            size="sm"
            loading={busy === 'backup'}
            disabled={!data?.destination || !!data.pending.backup}
            onClick={() => void ask('backup')}
          >
            {data?.pending.backup ? 'Backup pedido…' : 'Backup agora'}
          </Button>
        </span>
      </header>
      <div className="adm-panel__body">
        {error && <Alert tone="danger">{error}</Alert>}
        {!data ? (
          !error && <Skeleton variant="table" />
        ) : (
          <>
            <p className="adm-row__meta adm-infra__note">
              {data.dedicated
                ? 'Banco próprio: os backups abaixo são só deste restaurante.'
                : 'No banco central: os backups abaixo são do banco central, onde estão os dados dele.'}{' '}
              {!data.destination
                ? 'Sem destino de backup configurado (Infraestrutura › Backups).'
                : !data.worker.alive
                  ? 'O serviço de backup não deu sinal nos últimos minutos: o pedido espera ele voltar.'
                  : data.destination === 'local'
                    ? 'Destino: pasta do servidor.'
                    : 'Destino: Backblaze.'}
            </p>
            <p className="adm-row__meta adm-infra__note">
              Para que servem: são a cópia do banco para voltar o restaurante a um ponto anterior se
              algo der errado. Antes de atualizar a versão, trocar de servidor ou excluir, o sistema
              faz um backup de segurança, marcado abaixo. Cada um fica cifrado no destino e o teste
              de restauração confere que abre inteiro. Voltar um backup é feito pela equipe técnica
              (guia "Restaurar de verdade" em docs/backups.md): o painel só mostra e testa.
            </p>
            {data.runs.length === 0 ? (
              <div className="adm-empty">Nenhum backup ainda</div>
            ) : (
              <div className="adm-infra__tablewrap">
                <table className="cm-table adm-infra__table">
                  <thead>
                    <tr>
                      <th>Data e hora</th>
                      <th>Idade</th>
                      <th>Tamanho</th>
                      <th>Situação</th>
                      <th>Teste</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.runs.map((r) => (
                      <tr key={r.id}>
                        <td>
                          {dateTime(r.finishedAt ?? r.startedAt)}
                          <span className="adm-row__meta">{backupReason(r)}</span>
                        </td>
                        <td>{ago(r.finishedAt ?? r.startedAt).replace(/^há /, '')}</td>
                        <td>{r.sizeBytes ? bytes(r.sizeBytes) : '—'}</td>
                        <td>
                          <Tag
                            level={
                              r.status === 'ok' ? 'ok' : r.status === 'failed' ? 'bad' : 'info'
                            }
                          >
                            {r.status === 'ok'
                              ? 'ok'
                              : r.status === 'failed'
                                ? 'falhou'
                                : 'fazendo'}
                          </Tag>
                          {r.error && <span className="adm-row__meta">{r.error}</span>}
                        </td>
                        <td>
                          {r.test ? (
                            <>
                              <Tag
                                level={
                                  r.test.status === 'ok'
                                    ? 'ok'
                                    : r.test.status === 'failed'
                                      ? 'bad'
                                      : 'info'
                                }
                              >
                                {r.test.status === 'ok'
                                  ? 'íntegro'
                                  : r.test.status === 'failed'
                                    ? 'falhou'
                                    : 'testando'}
                              </Tag>
                              <span className="adm-row__meta">{ago(r.test.at)}</span>
                            </>
                          ) : (
                            <span className="adm-row__meta">sem teste</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
