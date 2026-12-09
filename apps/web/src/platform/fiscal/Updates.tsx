import { FormEvent, useState } from 'react';
import { Link } from 'react-router';
import { Alert, Button, Modal, Skeleton, TextField, useToast } from '../../design-system';
import { SelectField } from '../../features/ui/forms';
import { api } from '../../lib/api';
import { useLoad } from '../OverviewPages';
import { ago, Level, Section, Tag } from '../ui';
import { DailySection } from './Daily';
import type { CalendarItem, CalendarStatus } from './types';

const STATUS: Record<CalendarStatus, [string, Level]> = {
  acompanhando: ['Acompanhando', 'info'],
  pendente: ['Precisa mudar o Comandou', 'warn'],
  pronto: ['O Comandou já faz', 'ok'],
  nao_afeta: ['Não afeta o Comandou', 'off'],
};
const SCOPE: Record<CalendarItem['scope'], string> = {
  nfce: 'NFC-e',
  nfe: 'NF-e',
  ambos: 'NFC-e e NF-e',
};
const BY: Record<CalendarItem['updatedBy'], string> = {
  inicial: 'cadastro inicial',
  daily: 'leitura diária',
  admin: 'Super Admin',
};

const br = (d: string | null) => (d ? d.split('-').reverse().join('/') : '—');

/**
 * Emissor fiscal › Atualizações: as notas técnicas e mudanças acompanhadas, com as datas de
 * homologação e produção (o emissor lê a data de produção daqui) e o chamado ligado.
 */
export function UpdatesTab() {
  const load = useLoad<{ items: CalendarItem[] }>('/platform/fiscal-emitter/calendar');
  const [edit, setEdit] = useState<CalendarItem | null>(null);
  if (load.error && !load.data) return <Alert tone="danger">{load.error}</Alert>;
  if (!load.data) return <Skeleton variant="list" />;
  const items = load.data.items;
  return (
    <>
      <DailySection onCalendarChanged={load.reload} />
      <Section title="Calendário fiscal" sub={`${items.length} acompanhadas`}>
        <ul className="adm-panel adm-rows">
          {items.map((c) => {
            const [st, level] = STATUS[c.status];
            return (
              <li key={c.id}>
                <div className="adm-row adm-emitter-cal">
                  <span className="adm-row__main">
                    <span className="adm-emitter-cal__head">
                      <strong>{c.title}</strong>
                      {c.code !== c.title && (
                        <span className="adm-emitter-cal__code">{c.code}</span>
                      )}
                      <Tag level={level}>{st}</Tag>
                    </span>
                    <span className="adm-emitter-cal__dates">
                      {SCOPE[c.scope]} ·{' '}
                      {c.homologAt || c.productionAt
                        ? `homologação ${br(c.homologAt)} · produção ${br(c.productionAt)}`
                        : 'sem data ainda'}
                      {c.daysToNext !== null && c.daysToNext >= 0 && (
                        <Tag level={c.daysToNext <= 15 ? 'warn' : 'info'}>
                          {c.daysToNext === 0 ? 'hoje' : `em ${c.daysToNext} dias`}
                        </Tag>
                      )}
                    </span>
                    {c.whatChanges && (
                      <span className="adm-emitter-cal__text">{c.whatChanges}</span>
                    )}
                    {c.comandouChange && (
                      <span className="adm-emitter-cal__text">
                        <strong>No Comandou:</strong> {c.comandouChange}
                      </span>
                    )}
                    <span className="adm-row__meta">
                      {c.emitterKey ? 'O emissor usa esta data · ' : ''}
                      atualizado {ago(c.updatedAt)} ({BY[c.updatedBy]})
                      {c.ticket?.number ? (
                        <>
                          {' · '}
                          <Link to={`/chamados?chamado=${c.ticket.id}`}>
                            Chamado #CH-{String(c.ticket.number).padStart(4, '0')}
                          </Link>
                        </>
                      ) : null}
                      {c.sourceUrl ? (
                        <>
                          {' · '}
                          <a href={c.sourceUrl} target="_blank" rel="noopener noreferrer">
                            Fonte oficial
                          </a>
                        </>
                      ) : null}
                    </span>
                  </span>
                  <Button size="sm" variant="ghost" onClick={() => setEdit(c)}>
                    Corrigir
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
        {edit && (
          <EditModal
            key={edit.id}
            item={edit}
            onClose={() => setEdit(null)}
            onSaved={() => {
              setEdit(null);
              load.reload();
            }}
          />
        )}
      </Section>
    </>
  );
}

function EditModal({
  item,
  onClose,
  onSaved,
}: {
  item: CalendarItem;
  onClose(): void;
  onSaved(): void;
}) {
  const toast = useToast();
  const [homolog, setHomolog] = useState(item.homologAt ?? '');
  const [prod, setProd] = useState(item.productionAt ?? '');
  const [status, setStatus] = useState<CalendarStatus>(item.status);
  const [ticket, setTicket] = useState(item.ticket?.number ? String(item.ticket.number) : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const n = ticket.replace(/\D/g, '');
    try {
      await api(`/platform/fiscal-emitter/calendar/${item.id}`, {
        method: 'PATCH',
        json: {
          homologAt: homolog || null,
          productionAt: prod || null,
          status,
          ticketNumber: n ? Number(n) : null,
        },
      });
      toast(`${item.code} atualizada`, 'success');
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
      title={`Corrigir ${item.code}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="cal-edit" loading={busy}>
            Salvar
          </Button>
        </>
      }
    >
      <form id="cal-edit" className="adm-stack" onSubmit={save}>
        {item.emitterKey && (
          <Alert tone="info">
            O emissor do Comandou usa a data de produção desta linha: mudar aqui muda quando a nota
            passa a sair com a regra nova.
          </Alert>
        )}
        <TextField
          label="Homologação"
          type="date"
          value={homolog}
          onChange={(e) => setHomolog(e.target.value)}
        />
        <TextField
          label="Produção"
          type="date"
          value={prod}
          onChange={(e) => setProd(e.target.value)}
        />
        <SelectField
          label="Situação"
          value={status}
          onChange={(e) => setStatus(e.target.value as CalendarStatus)}
        >
          {(Object.keys(STATUS) as CalendarStatus[]).map((k) => (
            <option key={k} value={k}>
              {STATUS[k][0]}
            </option>
          ))}
        </SelectField>
        <TextField
          label="Chamado ligado (número)"
          inputMode="numeric"
          placeholder="Ex.: 42"
          value={ticket}
          onChange={(e) => setTicket(e.target.value)}
          hint="Deixe vazio para tirar o chamado."
        />
        {error && <Alert tone="danger">{error}</Alert>}
      </form>
    </Modal>
  );
}
