import { useState } from 'react';
import { Link } from 'react-router';
import { Alert, Button, Skeleton, useToast } from '../../design-system';
import { api } from '../../lib/api';
import { useLoad } from '../OverviewPages';
import { ago, Section, Tag } from '../ui';
import type { DailyDay, DailyHistory, DailyReport } from './types';

const br = (d: string | null) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '—');
const SCOPE = { nfce: 'NFC-e', nfe: 'NF-e', ambos: 'NFC-e e NF-e', nenhum: 'nenhum' } as const;
const FIELD = { homologacao: 'homologação', producao: 'produção', nova: 'nota nova' } as const;
const ticketCode = (n: number) => `#CH-${String(n).padStart(4, '0')}`;

/**
 * Emissor fiscal › Atualizações › Leitura diária: o relatório das 7h (resumo de até 5 linhas,
 * notas técnicas, números, o que mudou no calendário, chamados abertos e as fontes que não
 * abriram) e o "Ler agora".
 */
export function DailySection({ onCalendarChanged }: { onCalendarChanged(): void }) {
  const load = useLoad<DailyHistory>('/platform/fiscal-emitter/daily');
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  async function runNow() {
    setBusy(true);
    try {
      await api('/platform/fiscal-emitter/daily/run', { method: 'POST' });
      toast('Leitura de hoje feita', 'success');
      load.reload();
      onCalendarChanged();
    } catch (e) {
      toast((e as Error).message, 'danger');
      load.reload();
    } finally {
      setBusy(false);
    }
  }

  if (load.error && !load.data) return <Alert tone="danger">{load.error}</Alert>;
  if (!load.data) return <Skeleton variant="detail" />;
  const h = load.data;
  const last = h.days[0] ?? null;
  const older = h.days.slice(1);
  const sub = last
    ? `Todo dia às ${h.hour}h · ${last.status === 'running' ? 'lendo agora' : `última ${ago(last.finishedAt ?? last.startedAt)}`}`
    : `Todo dia às ${h.hour}h · ainda não rodou`;
  return (
    <Section
      title="Leitura diária"
      sub={sub}
      actions={
        <Button size="sm" variant="secondary" loading={busy} onClick={() => void runNow()}>
          Ler agora
        </Button>
      }
    >
      {!h.scheduled && (
        <Alert tone="info">
          A agenda das {h.hour}h está desligada neste servidor (FISCAL_DAILY_INTERVAL_SECONDS = 0).
          O Ler agora funciona.
        </Alert>
      )}
      {!last ? (
        <p className="adm-empty">
          A primeira leitura roda às {h.hour}h. Ela baixa as páginas oficiais da NF-e e da NFC-e,
          compara com o dia anterior e só chama a IA quando aparece algo novo.
        </p>
      ) : (
        <DayView day={last} />
      )}
      <ul className="adm-panel adm-rows adm-daily-sources" aria-label="Páginas oficiais">
        {h.sources.map((s) => (
          <li key={s.id} className="adm-row">
            <span className="adm-row__main">
              <a href={s.url} target="_blank" rel="noopener noreferrer">
                {s.label}
              </a>
              <span className="adm-row__meta">
                {s.checkedAt === null
                  ? 'ainda não lida'
                  : s.ok
                    ? `lida ${ago(s.checkedAt)} · mudou ${ago(s.changedAt)}`
                    : `não abriu ${ago(s.checkedAt)}: ${s.error ?? 'sem resposta'}`}
                {s.moc ? ` · atualizado até a ${s.moc}` : ''}
              </span>
            </span>
            <Tag level={s.ok === null ? 'off' : s.ok ? 'ok' : s.optional ? 'info' : 'warn'}>
              {s.ok === null ? 'Sem leitura' : s.ok ? 'Abriu' : 'Não abriu'}
            </Tag>
          </li>
        ))}
      </ul>
      {older.length > 0 && (
        <ul className="adm-panel adm-rows adm-daily-older" aria-label="Leituras anteriores">
          {older.map((d) => (
            <li key={d.day}>
              <button
                type="button"
                className="adm-row"
                aria-expanded={open === d.day}
                onClick={() => setOpen(open === d.day ? null : d.day)}
              >
                <span className="adm-row__main">
                  <strong>{br(d.day)}</strong>
                  <span className="adm-row__meta">
                    {d.status === 'failed'
                      ? `Falhou: ${d.error ?? 'sem detalhe'}`
                      : (d.report?.summary[0] ?? 'Sem relatório')}
                  </span>
                </span>
                {d.report?.ai.used && <Tag level="info">IA</Tag>}
              </button>
              {open === d.day && (
                <div className="adm-daily-old">
                  <DayView day={d} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function DayView({ day }: { day: DailyDay }) {
  if (day.status === 'running')
    return <Alert tone="info">Lendo as páginas oficiais agora. Volte em um minuto.</Alert>;
  if (day.status === 'failed' || !day.report)
    return (
      <Alert tone="danger">
        A leitura de {br(day.day)} falhou: {day.error ?? 'sem detalhe'}. A agenda tenta de novo na
        próxima volta.
      </Alert>
    );
  return <ReportView r={day.report} />;
}

function ReportView({ r }: { r: DailyReport }) {
  const nothing = r.summary.length === 1 && /^nada a fazer/i.test(r.summary[0]!);
  return (
    <div className="adm-daily">
      <ol className={`adm-daily__summary${nothing ? ' is-calm' : ''}`} aria-label="Resumo">
        {r.summary.map((l, i) => (
          <li key={i}>{l}</li>
        ))}
      </ol>
      {r.notes.length > 0 && (
        <div className="adm-daily__block">
          <h4>Notas técnicas e avisos</h4>
          <ul>
            {r.notes.map((n) => (
              <li key={n.code}>
                <strong>{n.code}</strong> · {n.title} · {SCOPE[n.scope]} · homologação{' '}
                {br(n.homologAt)} · produção {br(n.productionAt)}
                {n.whatChanges && <span className="adm-daily__line">{n.whatChanges}</span>}
                {n.comandouChange && (
                  <span className="adm-daily__line">No Comandou: {n.comandouChange}</span>
                )}
                {n.source && (
                  <a href={n.source.url} target="_blank" rel="noopener noreferrer">
                    {n.source.label}
                  </a>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {(r.calendar.length > 0 || r.skipped.length > 0) && (
        <div className="adm-daily__block">
          <h4>Calendário fiscal</h4>
          <ul>
            {r.calendar.map((c, i) => (
              <li key={`c${i}`}>
                {c.field === 'nova'
                  ? `${c.code}: nota nova no calendário${c.to ? ` (${br(c.to)})` : ''}`
                  : c.from
                    ? `${c.code}: ${FIELD[c.field]} mudou de ${br(c.from)} para ${br(c.to)}`
                    : `${c.code}: ${FIELD[c.field]} marcada para ${br(c.to)}`}
              </li>
            ))}
            {r.skipped.map((s, i) => (
              <li key={`s${i}`} className="adm-daily__muted">
                {s.code}: {FIELD[s.field]} {br(s.value)} não gravada ({s.reason})
              </li>
            ))}
          </ul>
        </div>
      )}
      {r.tickets.length > 0 && (
        <div className="adm-daily__block">
          <h4>Chamados na esteira (esperam a sua aprovação)</h4>
          <ul>
            {r.tickets.map((t) => (
              <li key={t.id}>
                <Link to={`/chamados?chamado=${t.id}`}>{ticketCode(t.number)}</Link> · {t.title}
                {t.existing ? ' (já estava aberto)' : ''}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="adm-daily__block">
        <h4>Números</h4>
        <ul className="adm-daily__numbers">
          {r.numbers.map((l, i) =>
            // "- Recusa 778 (...)" detalha a linha de cima: vira subitem, sem o traço.
            l.startsWith('- ') ? (
              <li key={i} className="is-sub">
                {l.slice(2)}
              </li>
            ) : (
              <li key={i}>{l}</li>
            ),
          )}
        </ul>
      </div>
      <p className="adm-daily__muted">
        {r.ai.reason}
        {r.ai.used
          ? ` IA: ${r.ai.model ?? 'modelo do painel'}, ${r.ai.tokens.toLocaleString('pt-BR')} tokens (Tokens de IA › Emissor fiscal).`
          : ''}
        {r.ai.error ? ` A IA falhou: ${r.ai.error}.` : ''}
      </p>
    </div>
  );
}
