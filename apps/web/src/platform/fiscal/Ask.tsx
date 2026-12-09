import { FormEvent, useId, useState } from 'react';
import { Alert, Button, Skeleton } from '../../design-system';
import { api } from '../../lib/api';
import { useLoad } from '../OverviewPages';
import { ago, Section } from '../ui';
import { plural } from './text';
import type { AskItem, AskList } from './types';

/** Ideias de pergunta (um toque põe no campo). */
const IDEAS = [
  'Por que teve recusa hoje?',
  'A SEFAZ de SP está no ar?',
  'O que muda nas próximas notas técnicas?',
];

const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return u;
  }
};

/**
 * Emissor fiscal › Pergunte à IA: a pessoa pergunta e a IA responde com o retrato do emissor
 * agora (contagens, recusas, SEFAZ por estado, regras da UF, a última leitura diária e o
 * calendário). Pergunta sobre norma liga a pesquisa na internet e a resposta traz as fontes.
 */
export function AskTab() {
  const load = useLoad<AskList>('/platform/fiscal-emitter/ask');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const id = useId();

  async function ask(e?: FormEvent) {
    e?.preventDefault();
    const question = q.trim();
    if (question.length < 3 || busy) return;
    setBusy(question);
    setError(null);
    try {
      const r = await api<{ item: AskItem } & Omit<AskList, 'items'>>(
        '/platform/fiscal-emitter/ask',
        { method: 'POST', json: { question } },
      );
      load.setData((d) => ({
        items: [r.item, ...(d?.items ?? [])].slice(0, 20),
        limit: r.limit,
        remaining: r.remaining,
        nextAt: r.nextAt,
      }));
      setQ('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  if (load.error && !load.data) return <Alert tone="danger">{load.error}</Alert>;
  if (!load.data) return <Skeleton variant="chat" />;
  const d = load.data;
  const full = d.remaining <= 0;
  return (
    <Section
      title="Pergunte à IA"
      sub={
        d.remaining
          ? `ainda ${d.remaining === 1 ? 'cabe' : 'cabem'} ${plural(d.remaining, 'pergunta', 'perguntas')} nesta hora (limite de ${d.limit})`
          : `limite de ${d.limit} perguntas nesta hora`
      }
    >
      <form className="adm-ask__form" onSubmit={(e) => void ask(e)}>
        <label className="cm-label" htmlFor={id}>
          Sua pergunta
        </label>
        <textarea
          id={id}
          className="cm-input adm-textarea"
          rows={3}
          maxLength={500}
          value={q}
          disabled={full}
          placeholder="Ex.: por que a Fumaça teve recusa hoje?"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            void ask();
          }}
        />
        <div className="adm-ask__bar">
          <div className="adm-ask__ideas">
            {IDEAS.map((idea) => (
              <Button
                key={idea}
                size="sm"
                variant="ghost"
                type="button"
                disabled={full || !!busy}
                onClick={() => setQ(idea)}
              >
                {idea}
              </Button>
            ))}
          </div>
          <Button type="submit" loading={!!busy} disabled={full || q.trim().length < 3}>
            Perguntar
          </Button>
        </div>
        <span className="cm-hint">
          A IA lê os números do painel agora, a última leitura diária e o calendário. Pergunta sobre
          norma pesquisa na internet e diz a fonte. E-mail, CPF e telefone saem da pergunta antes de
          ir para a IA.
        </span>
      </form>
      {full && d.nextAt && (
        <Alert tone="info">
          Limite de {d.limit} perguntas por hora: dá para perguntar de novo{' '}
          {new Date(d.nextAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.
        </Alert>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
      <ul className="adm-ask__list" aria-label="Perguntas">
        {busy && (
          <li className="adm-ask__item">
            <span className="adm-ask__q">{busy}</span>
            <Skeleton variant="list" rows={2} />
          </li>
        )}
        {d.items.map((it) => (
          <li key={it.id} className="adm-ask__item">
            <span className="adm-ask__q">{it.question}</span>
            {it.answer ? (
              <p className="adm-ask__a cm-selectable">{it.answer}</p>
            ) : (
              <Alert tone="danger">{it.error ?? 'Sem resposta'}</Alert>
            )}
            <span className="adm-ask__sources">
              <span>{ago(it.at)}</span>
              {it.web && <span>pesquisou na internet</span>}
              {it.citations.map((u) => (
                <a key={u} href={u} target="_blank" rel="noopener noreferrer">
                  {host(u)}
                </a>
              ))}
            </span>
          </li>
        ))}
        {!busy && d.items.length === 0 && (
          <li className="adm-empty">Nenhuma pergunta ainda. Escreva acima ou toque numa ideia.</li>
        )}
      </ul>
    </Section>
  );
}
