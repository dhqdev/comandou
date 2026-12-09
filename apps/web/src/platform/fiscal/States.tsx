import { Fragment, useState } from 'react';
import { Alert, Button, HelpTip, Skeleton, useToast } from '../../design-system';
import { api } from '../../lib/api';
import { useAutoReload, useLoad } from '../OverviewPages';
import { ago, Dot, Level, Section, Tag } from '../ui';
import { plural } from './text';
import type { SefazStatusRow, StateRow, StateRule, StatesResponse } from './types';

const STATE: Record<SefazStatusRow['state'], [string, Level]> = {
  ok: ['No ar', 'ok'],
  slow: ['Devagar', 'warn'],
  down: ['Fora do ar', 'bad'],
  off: ['Serviço desativado', 'bad'],
};
const MODEL: Record<'55' | '65', string> = { '55': 'NF-e', '65': 'NFC-e' };
const ENV: Record<'homologacao' | 'producao', string> = {
  homologacao: 'homologação',
  producao: 'produção',
};

function worst(s: SefazStatusRow[]): SefazStatusRow | null {
  const order = { down: 0, off: 1, slow: 2, ok: 3 } as const;
  return [...s].sort((a, b) => order[a.state] - order[b.state])[0] ?? null;
}

const yesNo = (v: boolean | null) => (v === null ? 'a conferir' : v ? 'sim' : 'não');

/** Cada regra do estado em palavras, com de onde veio. */
function rules(r: StateRow['regras']): [string, StateRule<unknown>, string][] {
  return [
    ['Cancelar a NFC-e', r.cancelarNfceMinutos, `até ${r.cancelarNfceMinutos.valor} minutos`],
    ['Cancelar a NF-e', r.cancelarNfeHoras, `até ${r.cancelarNfeHoras.valor} horas`],
    [
      'Cancelamento por substituição',
      r.cancelamentoPorSubstituicao,
      yesNo(r.cancelamentoPorSubstituicao.valor),
    ],
    ['Inutilização de números', r.inutilizacao, r.inutilizacao.valor ? 'tem' : 'não tem'],
    ['Prazo da inutilização', r.inutilizarAte, r.inutilizarAte.valor],
    [
      'Responsável técnico',
      r.responsavelTecnico,
      r.responsavelTecnico.valor === 'exigido' ? 'exigido' : 'aceito',
    ],
    ['CSRT', r.csrt, r.csrt.valor === 'exigido' ? 'exigido' : 'não exigido'],
    [
      'Contingência off-line',
      r.contingenciaOffline,
      r.contingenciaOffline.valor.permitida
        ? `permitida, transmitir em ${r.contingenciaOffline.valor.transmitirEmHoras} h`
        : 'não permitida',
    ],
    ['CSC', r.csc, r.csc.valor.comoObter],
    [
      'CSC de homologação separado',
      r.cscHomologacaoSeparado,
      yesNo(r.cscHomologacaoSeparado.valor),
    ],
  ];
}

/**
 * Emissor fiscal › Estados: os 27 estados com a situação da SEFAZ (consultada a cada 5 minutos só
 * onde há restaurante no emissor do Comandou), o tempo de resposta e todas as regras, cada uma
 * com a fonte e se já foi conferida.
 */
/** 4200 ms → "4,2 s" (vírgula, como se escreve no Brasil). */
const secondsBr = (ms: number) =>
  `${(ms / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;

/** Primeiro os estados com restaurante no emissor do Comandou, depois os da Focus, depois o resto. */
function byUse(states: StateRow[]) {
  const rank = (s: StateRow) => (s.tenants.own ? 0 : s.tenants.focus ? 1 : 2);
  return [...states].sort((a, b) => rank(a) - rank(b) || a.uf.localeCompare(b.uf));
}

/** Quantos estados têm restaurante no emissor do Comandou e de quanto em quanto tempo a SEFAZ é consultada. */
function statesSub(r: StatesResponse) {
  const inUse = r.states.filter((s) => s.tenants.own > 0).length;
  if (!inUse) return 'nenhum estado com restaurante no emissor do Comandou';
  const where = plural(inUse, 'estado com restaurante', 'estados com restaurante');
  const every = r.intervalSeconds
    ? `consulta a cada ${Math.max(1, Math.round(r.intervalSeconds / 60))} min`
    : 'consulta automática desligada';
  return `${where} no emissor do Comandou · ${every}${r.simulated ? ' na SEFAZ simulada' : ''}`;
}

export function StatesTab() {
  const load = useLoad<StatesResponse>('/platform/fiscal-emitter/states');
  useAutoReload(load.reload, 60_000);
  const toast = useToast();
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const r = load.data;

  async function check() {
    setBusy(true);
    try {
      const c = await api<{ checked: number; down: number }>(
        '/platform/fiscal-emitter/states/check',
        { method: 'POST' },
      );
      toast(
        c.checked === 0
          ? 'Nada consultado: nenhum restaurante no emissor do Comandou com certificado que abre'
          : c.down
            ? `${c.down} de ${c.checked} sem responder`
            : `${plural(c.checked, 'consulta', 'consultas')}: tudo no ar`,
        c.down ? 'danger' : 'success',
      );
      load.reload();
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }

  if (load.error && !r) return <Alert tone="danger">{load.error}</Alert>;
  if (!r) return <Skeleton variant="table" />;
  const inUse = r.states.some((s) => s.tenants.own > 0);
  return (
    <Section
      title="Estados"
      sub={statesSub(r)}
      actions={
        <Button
          size="sm"
          variant="secondary"
          loading={busy}
          disabled={!inUse}
          title={inUse ? undefined : 'Precisa de um restaurante no emissor do Comandou'}
          onClick={() => void check()}
        >
          Conferir agora
        </Button>
      }
    >
      {!inUse && (
        <Alert tone="info">
          A SEFAZ de cada estado é consultada com o certificado de um restaurante que emite pelo
          Comandou ali. Enquanto nenhum restaurante usa o emissor do Comandou, todos ficam "sem
          consulta": é o esperado. "A conferir" é regra do estado que ainda não foi confirmada no
          documento oficial; confira antes de ligar o primeiro restaurante daquele estado.
        </Alert>
      )}
      <div className="adm-panel" style={{ overflowX: 'auto' }}>
        <table className="cm-table cm-table--click">
          <thead>
            <tr>
              <th>
                Estado <HelpTip label="Estado" />
              </th>
              <th>
                SEFAZ <HelpTip label="SEFAZ" />
              </th>
              <th>
                Resposta <HelpTip label="Resposta" />
              </th>
              <th>
                Restaurantes <HelpTip label="Restaurantes" />
              </th>
              <th>
                Regras <HelpTip label="Regras" />
              </th>
            </tr>
          </thead>
          <tbody>
            {byUse(r.states).map((s) => {
              const w = worst(s.status);
              const isOpen = open === s.uf;
              return (
                <Fragment key={s.uf}>
                  <tr onClick={() => setOpen(isOpen ? null : s.uf)} aria-expanded={isOpen}>
                    <td>
                      <strong>{s.uf}</strong> <span className="cm-hint">{s.nome}</span>
                    </td>
                    <td>
                      {w ? (
                        <span className="adm-emitter-name">
                          <Dot level={w.stale ? 'off' : STATE[w.state][1]} />
                          {STATE[w.state][0]}
                          <span className="cm-hint"> {ago(w.checkedAt)}</span>
                        </span>
                      ) : (
                        <span className="cm-hint">sem consulta</span>
                      )}
                    </td>
                    <td>{w?.ms != null ? secondsBr(w.ms) : '—'}</td>
                    <td>
                      {s.tenants.own || s.tenants.focus ? (
                        <>
                          {s.tenants.own ? `${s.tenants.own} Comandou` : ''}
                          {s.tenants.own && s.tenants.focus ? ' · ' : ''}
                          {s.tenants.focus ? `${s.tenants.focus} Focus` : ''}
                        </>
                      ) : (
                        <span className="cm-hint">nenhum</span>
                      )}
                    </td>
                    <td>
                      {s.aConferir ? (
                        <Tag level="info">{s.aConferir} a conferir</Tag>
                      ) : (
                        <Tag level="ok">conferidas</Tag>
                      )}
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className="adm-emitter-uf">
                      <td colSpan={5}>
                        <StateDetail s={s} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

function StateDetail({ s }: { s: StateRow }) {
  return (
    <div className="adm-stack adm-emitter-uf__body">
      {s.status.length > 0 && (
        <ul className="adm-rows adm-panel">
          {s.status.map((x) => (
            <li key={`${x.model}-${x.environment}`}>
              <div className="adm-row">
                <Dot level={x.stale ? 'off' : STATE[x.state][1]} />
                <span className="adm-row__main">
                  <span className="adm-row__title">
                    {MODEL[x.model]} em {ENV[x.environment]}: {STATE[x.state][0]}
                    {x.cStat ? ` (${x.cStat})` : ''}
                  </span>
                  <span className="adm-row__meta">
                    {x.motive ?? ''}
                    {x.downSince
                      ? ` · fora desde ${new Date(x.downSince).toLocaleString('pt-BR')}`
                      : ''}
                    {x.lastOkAt ? ` · último no ar ${ago(x.lastOkAt)}` : ''}
                  </span>
                </span>
                <span className="adm-row__side">
                  {x.stale ? 'consulta parada · ' : ''}
                  {ago(x.checkedAt)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
      <dl className="adm-kv">
        <dt>
          Autorizador <HelpTip label="Autorizador" />
        </dt>
        <dd>
          NFC-e {s.autorizadorNfce} · NF-e {s.autorizadorNfe} · contingência {s.svc}
        </dd>
        <dt>
          QR Code <HelpTip label="QR Code" />
        </dt>
        <dd>
          produção na versão {s.qr.producao.versao} · homologação na versão{' '}
          {s.qr.homologacao.versao}
          <span className="adm-emitter-rule-note cm-hint">
            O emissor usa a versão 3 (sem CSC) nos dois ambientes; a 2, com o CSC, só na nota sem
            internet (contingência off-line).
          </span>
        </dd>
        {rules(s.regras).map(([label, rule, text]) => (
          <Fragment key={label}>
            <dt>
              {label} <HelpTip label={label} />
            </dt>
            <dd>
              {text}{' '}
              {rule.situacao === 'a_conferir' ? (
                <Tag level="info">a conferir</Tag>
              ) : (
                <span className="cm-hint">
                  conferido em {rule.conferidoEm?.split('-').reverse().join('/')}
                </span>
              )}
              {rule.nota && <span className="adm-emitter-rule-note">{rule.nota}</span>}
              <span className="adm-emitter-rule-note cm-hint">Fonte: {rule.fonte}</span>
            </dd>
          </Fragment>
        ))}
      </dl>
    </div>
  );
}
