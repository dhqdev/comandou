import { ArrowUpCircle, CheckCircle2, Loader2, Play, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Alert, Modal, ProgressBar, useToast } from '../design-system';
import { api } from '../lib/api';
import { freshReload } from '../lib/fresh-reload';
import { useAutoReload, useLoad } from './OverviewPages';
import type { ServerService, ServerStatus, UpdateInfo, UpdateJob, UpdateStep } from './types';
import { Dot, Level, Tag, useInterval } from './ui';

const TAG_OF = (image: string) => image.slice(image.lastIndexOf(':') + 1);
/** Serviços do próprio Comandou: imagem comandou-* com tag de versão (v1.2.3) ou latest. */
const isOurs = (s: ServerService) => /\/comandou-[\w-]+:(v\d+\.\d+\.\d+|latest)$/.test(s.image);

const CLEAN_LABEL: Record<string, string> = {
  containers: 'contêineres parados',
  'unused-images': 'imagens sem uso',
  'build-cache': 'cache de build',
  volumes: 'volumes anônimos',
};

const STEP_LEVEL: Record<UpdateStep['status'], Level> = {
  pending: 'off',
  running: 'info',
  ok: 'ok',
  skipped: 'off',
  failed: 'bad',
};
const STEP_LABEL: Record<UpdateStep['status'], string> = {
  pending: 'aguardando',
  running: 'atualizando…',
  ok: 'ok',
  skipped: 'sem mudança',
  failed: 'falhou',
};

/**
 * Quanto tempo um serviço pode ficar trocando antes de a tela oferecer o destravar. Uma troca
 * normal leva 1 a 2 minutos (a migração pode passar dos 5, com muitos restaurantes).
 */
const STALL_MS = 3 * 60_000;
const STALL_MIGRATE_MS = 10 * 60_000;

/** Passo em andamento e há quanto tempo (pelo relógio do servidor). */
export function runningStep(job: UpdateJob | null | undefined, now: string | undefined) {
  if (!job || job.status !== 'running') return null;
  const step = job.steps.find((s) => s.status === 'running');
  if (!step) return null;
  const since = Date.parse(step.startedAt ?? job.startedAt);
  const ms = Math.max(0, (now ? Date.parse(now) : Date.now()) - since);
  const limit = /migrate/i.test(step.service) ? STALL_MIGRATE_MS : STALL_MS;
  return { step, ms, stalled: ms >= limit };
}

const minutes = (ms: number) => {
  const m = Math.floor(ms / 60_000);
  return m < 1 ? 'menos de 1 min' : `${m} min`;
};
/** Nome de cada serviço na barra de andamento, em português (o resto vai pelo nome curto). */
const SERVICE_LABEL: [RegExp, string][] = [
  [/migrat/i, 'migração do banco'],
  [/whatsapp/i, 'WhatsApp'],
  [/agent/i, 'agente do servidor'],
  [/backup/i, 'backup'],
  [/web/i, 'site e painéis'],
  [/api/i, 'API'],
];
export const serviceLabel = (service: string) =>
  SERVICE_LABEL.find(([re]) => re.test(shortName(service)))?.[1] ?? shortName(service);

/**
 * Atualização pedida neste navegador e ainda sem fim visto (0.389): a API e o site reiniciam no
 * meio da troca, a página pode recarregar sozinha e a consulta falha por alguns segundos. Com a
 * marca, a barra continua à vista ("reconectando") em vez de sumir. Vale por 30 min no máximo.
 */
const PENDING_KEY = 'cm-admin-sysup';
const PENDING_MAX_MS = 30 * 60_000;
export function pendingUpdate(): { version: string; at: number } | null {
  try {
    const v = JSON.parse(localStorage.getItem(PENDING_KEY) ?? 'null') as {
      version?: unknown;
      at?: unknown;
    } | null;
    if (!v || typeof v.version !== 'string' || typeof v.at !== 'number') return null;
    if (Date.now() - v.at > PENDING_MAX_MS) return null;
    return { version: v.version, at: v.at };
  } catch {
    return null;
  }
}
function markPending(version: string | null) {
  try {
    if (version) localStorage.setItem(PENDING_KEY, JSON.stringify({ version, at: Date.now() }));
    else localStorage.removeItem(PENDING_KEY);
  } catch {
    /* navegador sem armazenamento: só perde a barra durante o reinício */
  }
}

/**
 * Barra da atualização do sistema: sem tarefa ainda (o clique acabou de sair), corre sem número;
 * com tarefa, enche pelos serviços já trocados e diz qual está trocando agora; com a tarefa sumida
 * no meio (a API ou o agente reiniciando), corre sem número dizendo que está reconectando.
 */
export function updateProgress(
  job: UpdateJob | null | undefined,
  starting: boolean,
  pending: { version: string } | null = null,
) {
  if (job?.status === 'running') {
    const total = job.steps.length;
    const done = job.steps.filter((s) => s.status === 'ok' || s.status === 'skipped').length;
    const current = job.steps.find((s) => s.status === 'running');
    return {
      title: `Atualizando para ${job.version}`,
      note: current
        ? `Etapa ${Math.min(done + 1, total)} de ${total} · trocando ${serviceLabel(current.service)}`
        : `${done} de ${total} serviços`,
      // Um pouco já cheio assim que começa: a barra mostra que andou.
      value: total ? Math.max(0.04, done / total) : null,
    };
  }
  if (starting)
    return { title: 'Iniciando a atualização…', note: 'pedindo ao servidor', value: null };
  if (pending && job?.status !== 'failed' && job?.status !== 'done')
    return {
      title: `Atualizando para ${pending.version}`,
      note: 'Os serviços estão reiniciando: reconectando ao servidor…',
      value: null,
    };
  return null;
}

/** "comandou_comandou-api" → "comandou-api" (nome curto para botão). */
const shortName = (service: string) => service.slice(service.indexOf('_') + 1);

function Steps({
  steps,
  current,
}: {
  steps: UpdateStep[];
  current: ReturnType<typeof runningStep>;
}) {
  return (
    <div className="adm-rows">
      {steps.map((s) => {
        const here = current?.step.service === s.service ? current : null;
        return (
          <div key={s.service} className="adm-row">
            <Dot level={here?.stalled ? 'warn' : STEP_LEVEL[s.status]} />
            <span className="adm-row__main">
              <span className="adm-row__title">{s.service}</span>
              <span className="adm-row__meta">
                {s.from} → {s.to}
                {s.message ? ` · ${s.message}` : ''}
              </span>
            </span>
            <span className="adm-row__side">
              {here
                ? here.stalled
                  ? `parado há ${minutes(here.ms)}`
                  : `atualizando… ${minutes(here.ms)}`
                : STEP_LABEL[s.status]}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Destravar sem ir ao Portainer: "Destravar e continuar" larga a troca parada e segue de onde
 * ficou; "Reiniciar" sobe tarefas novas só daquele serviço (o mesmo que reiniciar no Portainer).
 */
function Unstick({
  job,
  service,
  stalledFor,
  onDone,
}: {
  job: UpdateJob;
  service: string | null;
  stalledFor: number | null;
  onDone: () => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState<'resume' | 'restart' | null>(null);

  async function resume() {
    setBusy('resume');
    try {
      await api('/platform/server/update/resume', { method: 'POST', json: {} });
      toast('Continuando a atualização de onde parou', 'success');
      onDone();
    } catch (e) {
      const msg = (e as Error).message;
      // Agente de antes da 0.230 não tem essa ação: reiniciar o serviço resolve.
      toast(
        /rota não encontrada/.test(msg)
          ? 'O agente ainda é da versão antiga. Use Reiniciar o serviço; depois desta atualização, o Destravar passa a funcionar.'
          : msg,
        'danger',
      );
    } finally {
      setBusy(null);
    }
  }

  async function restart() {
    if (!service) return;
    setBusy('restart');
    try {
      await api(`/platform/server/services/${encodeURIComponent(service)}/restart`, {
        method: 'POST',
      });
      toast(`${shortName(service)} reiniciando`, 'success');
      onDone();
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="adm-panel__body adm-unstick">
      {stalledFor !== null && service ? (
        <p style={{ margin: 0 }}>
          {shortName(service)} está trocando de versão há {minutes(stalledFor)}, mais do que o
          normal. <strong>Destravar e continuar</strong> refaz a troca que ficou no meio e segue com
          os serviços que faltam. Se não andar, <strong>Reiniciar</strong> sobe o serviço de novo,
          como no Portainer.
        </p>
      ) : (
        <p style={{ margin: 0 }}>
          <strong>Continuar atualização</strong> segue de onde parou. Se não andar,{' '}
          <strong>Reiniciar</strong> sobe o serviço de novo, como no Portainer.
        </p>
      )}
      <div className="adm-actions">
        <button className="adm-action adm-action--primary" disabled={!!busy} onClick={resume}>
          <Play size={14} />{' '}
          {busy === 'resume'
            ? 'Destravando…'
            : job.status === 'running'
              ? 'Destravar e continuar'
              : 'Continuar atualização'}
        </button>
        {service && (
          <button className="adm-action" disabled={!!busy} onClick={restart}>
            <RotateCcw size={14} />{' '}
            {busy === 'restart' ? 'Reiniciando…' : `Reiniciar ${shortName(service)}`}
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * De quanto em quanto tempo a barra pergunta se saiu versão nova (e ao voltar para a aba). A API
 * guarda a resposta do GitHub por 1 minuto (`RELEASE_CACHE_MS`), então o botão Atualizar sistema
 * acende sozinho, sem recarregar a página (0.373, pedido do David: "quero que seja real time").
 */
export const UPDATE_POLL_MS = 30_000;

/**
 * Atualização do sistema (o Comandou inteiro, não um restaurante) em Super Admin › Restaurantes
 * (0.358, pedido do David: no lugar dos filtros Todos, Fora do ar, Pede atenção…): uma barra com a
 * versão instalada → a nova e o botão Atualizar sistema; durante a troca, a barra de andamento e
 * os serviços logo abaixo. Os serviços vêm do agente (`GET /platform/server`); sem o agente, some.
 */
export function SystemUpdateBar({ onInstalled }: { onInstalled?: (version: string) => void }) {
  const server = useLoad<ServerStatus>('/platform/server');
  const pending = pendingUpdate();
  // Durante a atualização a consulta do servidor também anda mais rápido.
  useAutoReload(server.reload, pending ? 5_000 : UPDATE_POLL_MS);
  if (!server.data?.enabled) {
    // A API reiniciou no meio da troca (ou a página recarregou): a barra segue à vista.
    if (!pending || server.data) return null;
    return <UpdatePanel services={[]} onChanged={server.reload} onInstalled={onInstalled} />;
  }
  const docker = 'error' in server.data.docker ? null : server.data.docker;
  return (
    <UpdatePanel
      services={docker?.services ?? []}
      onChanged={server.reload}
      onInstalled={onInstalled}
    />
  );
}

/** Versão instalada x última publicada, com o botão que atualiza todos os serviços do Comandou. */
export function UpdatePanel({
  services,
  onChanged,
  onInstalled,
}: {
  services: ServerService[];
  onChanged: () => void;
  /** A versão instalada mudou com a tela aberta (os restaurantes passam a poder atualizar). */
  onInstalled?: (version: string) => void;
}) {
  const toast = useToast();
  const { data, reload, setData } = useLoad<UpdateInfo>('/platform/server/update');
  useAutoReload(reload, UPDATE_POLL_MS);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(pendingUpdate);
  const [finished, setFinished] = useState<string | null>(null);
  const running = data?.job?.status === 'running';
  // Enquanto atualiza, consulta a cada 3 s (o agente reinicia por último: falhas são normais).
  useInterval(
    () => {
      reload();
      onChanged();
    },
    running || pending ? 3000 : null,
  );

  const ours = services.filter(isOurs);
  const tags = [...new Set(ours.map((s) => TAG_OF(s.image)))];
  const installed = tags.length === 1 ? tags[0]! : tags.length ? 'misturado' : '—';
  const latest = data?.latest?.version ?? null;
  const outdated = latest ? ours.filter((s) => TAG_OF(s.image) !== latest) : [];
  const upToDate = !!latest && ours.length > 0 && outdated.length === 0;
  const seenInstalled = useRef<string | null>(null);
  const installedRef = useRef(onInstalled);
  installedRef.current = onInstalled;
  useEffect(() => {
    if (!/^v\d/.test(installed)) return;
    if (seenInstalled.current && seenInstalled.current !== installed)
      installedRef.current?.(installed);
    seenInstalled.current = installed;
  }, [installed]);
  // Terminou de atualizar com esta tela aberta: limpa o cache do navegador e abre a versão nova.
  // O agente reinicia por último e esquece a tarefa, então "sumiu e está tudo na última" também vale.
  const status = data?.job?.status;
  const wasRunning = useRef(!!pending);
  useEffect(() => {
    if (status === 'running') wasRunning.current = true;
    else if (
      wasRunning.current &&
      (status === 'done' || (!status && (upToDate || (!!pending && installed === pending.version))))
    ) {
      wasRunning.current = false;
      markPending(null);
      setPending(null);
      setFinished(data?.job?.version ?? pending?.version ?? latest ?? installed);
      toast('Sistema atualizado. Limpando o cache e abrindo a versão nova…', 'success');
      setTimeout(() => void freshReload(), 2500);
    } else if (status === 'failed' && pending) {
      // Parou: o painel da tarefa mostra o motivo e o Destravar; a marca sai.
      wasRunning.current = false;
      markPending(null);
      setPending(null);
    }
  }, [status, upToDate, toast, pending, installed, latest, data?.job?.version]);

  // O clique fecha a janela na hora e a barra começa já, antes de o servidor responder.
  async function start() {
    if (!latest || busy) return;
    setOpen(false);
    setBusy(true);
    wasRunning.current = true;
    markPending(latest);
    setPending({ version: latest, at: Date.now() });
    try {
      const r = await api<{ job?: UpdateJob }>('/platform/server/update', {
        method: 'POST',
        json: { version: latest },
      });
      // A tarefa já vem na resposta: a barra passa a encher sem esperar a próxima consulta.
      if (r?.job) setData((d) => (d ? { ...d, job: r.job! } : d));
      reload();
    } catch (e) {
      wasRunning.current = false;
      markPending(null);
      setPending(null);
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }

  if (ours.length === 0 && !data?.job && !pending && !finished) return null;
  const job = data?.job;
  const current = runningStep(job, data?.now);
  const failedStep = job?.status === 'failed' ? job.steps.find((s) => s.status === 'failed') : null;
  // Parou antes do fim e ainda falta serviço na versão dela: oferece continuar.
  const canContinue = job?.status === 'failed' && ours.some((s) => TAG_OF(s.image) !== job.version);
  const progress = finished ? null : updateProgress(job, busy, pending);
  const working = running || busy || !!progress;
  return (
    <section className="adm-sysup" aria-label="Atualização do sistema">
      <div className="adm-sysup__bar" data-current={upToDate && !working ? '' : undefined}>
        <span className="adm-sysup__label">Sistema</span>
        <span className="adm-sysup__versions">
          <strong>{installed}</strong>
          {latest && !upToDate && (
            <>
              <span aria-hidden>→</span>
              <strong className="adm-sysup__new">{latest}</strong>
            </>
          )}
          {upToDate && <Tag level="ok">atualizado</Tag>}
        </span>
        <button
          className="adm-action adm-action--primary"
          disabled={!latest || upToDate || working}
          aria-busy={working || undefined}
          onClick={() => setOpen(true)}
        >
          {working ? (
            <Loader2 size={14} className="adm-spin" aria-hidden />
          ) : (
            <ArrowUpCircle size={14} />
          )}{' '}
          {working ? 'Atualizando…' : 'Atualizar sistema'}
        </button>
      </div>
      {data?.error && <Alert tone="warning">{data.error}</Alert>}
      {progress && (
        <div className="adm-panel adm-update-progress" role="status" aria-live="polite">
          <div className="adm-update-progress__head">
            <strong>{progress.title}</strong>
            <span className="adm-sub">{progress.note}</span>
          </div>
          <ProgressBar value={progress.value} label="Andamento da atualização" />
        </div>
      )}
      {finished && (
        <div
          className="adm-panel adm-update-progress"
          data-done=""
          role="status"
          aria-live="polite"
        >
          <div className="adm-update-progress__head">
            <strong>
              <CheckCircle2 size={15} aria-hidden /> Sistema atualizado para {finished}
            </strong>
            <span className="adm-sub">Limpando o cache e abrindo a versão nova…</span>
          </div>
          <ProgressBar value={1} label="Andamento da atualização" />
        </div>
      )}
      {job && (
        <div className="adm-panel">
          <div className="adm-panel__head">
            Atualização para {job.version} ·{' '}
            {job.status === 'running'
              ? 'em andamento'
              : job.status === 'done'
                ? 'concluída'
                : 'interrompida'}
          </div>
          {job.message && job.status === 'failed' && (
            <div className="adm-panel__body">
              <Alert tone="danger">{job.message}</Alert>
            </div>
          )}
          {data?.agentDown && running && (
            <div className="adm-panel__body">
              <Alert tone="warning">
                O agente do servidor não respondeu agora. Se não voltar em 1 minuto, reinicie o
                serviço do agente em Serviços, logo abaixo.
              </Alert>
            </div>
          )}
          {(current?.stalled || canContinue) && (
            <Unstick
              job={job}
              service={current?.step.service ?? failedStep?.service ?? null}
              stalledFor={current?.stalled ? current.ms : null}
              onDone={() => {
                reload();
                onChanged();
              }}
            />
          )}
          <Steps steps={job.steps} current={current} />
          {job.cleanup && (
            <div className="adm-panel__body">
              Limpeza ao fim:{' '}
              {job.cleanup
                .map(
                  (c) => `${CLEAN_LABEL[c.target] ?? c.target} ${c.error ? 'falhou' : c.removed}`,
                )
                .join(' · ')}
            </div>
          )}
        </div>
      )}

      <Modal
        open={open}
        title={`Atualizar para ${latest ?? ''}`}
        onClose={() => setOpen(false)}
        size="lg"
        footer={
          <button className="adm-action adm-action--primary" disabled={busy} onClick={start}>
            Atualizar para {latest}
          </button>
        }
      >
        <p style={{ marginTop: 0 }}>
          Troca a versão destes serviços, nesta ordem: migração do banco primeiro, depois a API, o
          site, o WhatsApp e, por último, o próprio agente (a tela pode piscar).
        </p>
        <div className="adm-panel">
          <div className="adm-rows">
            {outdated.map((s) => (
              <div key={s.id} className="adm-row">
                <span className="adm-row__main">
                  <span className="adm-row__title">{s.name}</span>
                  <span className="adm-row__meta">
                    {TAG_OF(s.image)} → {latest}
                  </span>
                </span>
              </div>
            ))}
          </div>
        </div>
        <ul style={{ margin: '12px 0 0', paddingLeft: 18, display: 'grid', gap: 6 }}>
          <li>
            Ao terminar, limpa sozinho contêineres parados, imagens e volumes anônimos sem uso.
            Volumes com nome (banco, uploads, backups) nunca são apagados.
          </li>
          <li>
            Os caches somem junto: a API reinicia sem nada guardado em memória, e cada navegador
            (painel, garçom, cozinha, cardápio) se atualiza sozinho: apaga o cache do app e carrega
            a versão nova direto do servidor, sem aviso nem botão.
          </li>
          <li>
            Os restaurantes com banco próprio <strong>continuam na versão em que estão</strong>: a
            versão atual fica no ar ao lado da nova, e cada restaurante muda quando você clicar em
            &quot;Atualizar agora&quot; ou na hora agendada, na tela dele em Clientes. Quem ainda
            está no banco central acompanha o sistema.
          </li>
          <li>
            Se a migração falhar, nada mais é tocado. Se um serviço não subir, o Swarm volta sozinho
            para a versão anterior e a atualização para ali.
          </li>
          <li>Dados e volumes não são apagados. Faça um backup antes de versões grandes.</li>
          <li>
            Se você reaplicar a stack no Portainer depois, ela volta para a versão escrita nela.
          </li>
        </ul>
      </Modal>
    </section>
  );
}
