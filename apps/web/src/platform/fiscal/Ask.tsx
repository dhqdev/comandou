import { ArrowUp, MessageSquarePlus, Sparkles, Trash2 } from 'lucide-react';
import {
  FormEvent,
  Fragment,
  ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Link, useSearchParams } from 'react-router';
import { Alert, Button, Modal, Skeleton, useToast } from '../../design-system';
import { api } from '../../lib/api';
import { useLoad } from '../OverviewPages';
import { ago } from '../ui';
import { plural } from './text';
import type { AskChat, AskItem, AskList, AskQuota, AskThread } from './types';

/** Tamanho da mensagem (o mesmo da API). */
const MESSAGE_MAX = 1500;

/** Ideias para começar (um toque manda). */
const IDEAS = [
  'Me ajude a ligar o emissor do Comandou, passo a passo',
  'O que falta para os restaurantes emitirem pelo Comandou?',
  'Por que teve recusa hoje?',
  'O que é CSC, CSRT e certificado A1?',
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
 * Caminhos do painel que a IA pode citar (a lista do pergunte.md e o link de cada restaurante do
 * retrato) e endereços https das fontes. Nada fora disso vira link.
 */
const LINK_RE =
  /(\/emissor-fiscal(?:\?aba=[a-z]+(?:&r=[0-9a-f-]{36})?)?|\/credenciais#cred-[a-z_]+|\/restaurantes\/[0-9a-f-]{36}(?:\?aba=[a-z-]+)?|https:\/\/[^\s)]+[^\s).,;:!?])/g;

/** Resposta da IA com os caminhos do painel e as fontes viradas link. */
export function AskText({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(LINK_RE)) {
    const at = m.index ?? 0;
    if (at > last) parts.push(text.slice(last, at));
    const href = m[0];
    parts.push(
      href.startsWith('https://') ? (
        <a key={at} href={href} target="_blank" rel="noopener noreferrer">
          {host(href)}
        </a>
      ) : (
        <Link key={at} to={href}>
          {placeName(href)}
        </Link>
      ),
    );
    last = at + href.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}

const TAB_NAME: Record<string, string> = {
  restaurantes: 'Restaurantes',
  recusas: 'Recusas',
  estados: 'Estados',
  certificados: 'Certificados',
  atualizacoes: 'Atualizações',
  config: 'Configuração',
  ia: 'Pergunte à IA',
};

/** Nome curto do lugar no lugar do caminho cru ("abrir Configuração"). */
function placeName(path: string): string {
  if (path.startsWith('/credenciais')) return 'abrir em Credenciais';
  if (path.startsWith('/restaurantes/')) return 'abrir o restaurante';
  const tab = /aba=([a-z]+)/.exec(path)?.[1];
  if (tab === 'restaurantes' && path.includes('&r=')) return 'abrir o restaurante';
  return `abrir ${tab ? (TAB_NAME[tab] ?? 'a aba') : 'Visão geral'}`;
}

/**
 * Emissor fiscal › Pergunte à IA (0.381, "tipo uma aba de conversa mesmo"): conversas com
 * histórico. A IA lê as mensagens anteriores da conversa e, a cada mensagem, o retrato do
 * emissor agora (contagens, recusas, SEFAZ, regras da UF, leitura diária e calendário); ajuda a
 * configurar com o passo a passo e os links do painel. Conversa aberta fica em `?c=`.
 */
export function AskTab() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const chatId = params.get('c');
  const list = useLoad<AskList>('/platform/fiscal-emitter/ask');
  const thread = useLoad<AskThread>(chatId ? `/platform/fiscal-emitter/ask/chats/${chatId}` : null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<AskChat | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const open = (id: string | null) => {
    const next = new URLSearchParams(params);
    next.set('aba', 'ia');
    if (id) next.set('c', id);
    else next.delete('c');
    setParams(next);
    setError(null);
  };

  // A conversa carregada pode ser a anterior enquanto a nova chega.
  const loaded = thread.data && thread.data.chat.id === chatId ? thread.data : null;
  const items = loaded?.items ?? [];
  const count = items.length + (busy ? 1 : 0);
  // Mensagem nova ou conversa aberta: vai para o fim.
  useLayoutEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [count, chatId, loaded]);
  useEffect(() => {
    inputRef.current?.focus();
  }, [chatId]);

  // Campo cresce com o texto, até 8 linhas.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [q]);

  async function send(text: string, e?: FormEvent) {
    e?.preventDefault();
    const question = text.trim();
    if (question.length < 3 || busy) return;
    setBusy(question);
    setError(null);
    setQ('');
    try {
      const r = await api<{ chat: AskChat; item: AskItem } & AskQuota>(
        '/platform/fiscal-emitter/ask',
        { method: 'POST', json: { question, chatId } },
      );
      thread.setData((d) =>
        d && d.chat.id === r.chat.id
          ? { chat: r.chat, items: [...d.items, r.item] }
          : { chat: r.chat, items: [r.item] },
      );
      list.setData((d) => ({
        chats: [r.chat, ...(d?.chats ?? []).filter((c) => c.id !== r.chat.id)],
        limit: r.limit,
        remaining: r.remaining,
        nextAt: r.nextAt,
      }));
      if (r.chat.id !== chatId) open(r.chat.id);
    } catch (err) {
      setQ(question); // devolve o texto para não perder
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!removing) return;
    setRemoveBusy(true);
    try {
      await api(`/platform/fiscal-emitter/ask/chats/${removing.id}/remove`, {
        method: 'POST',
        json: {},
      });
      list.setData((d) => d && { ...d, chats: d.chats.filter((c) => c.id !== removing.id) });
      if (removing.id === chatId) open(null);
      toast('Conversa apagada', 'success');
      setRemoving(null);
    } catch (err) {
      toast((err as Error).message, 'danger');
    } finally {
      setRemoveBusy(false);
    }
  }

  if (list.error && !list.data) return <Alert tone="danger">{list.error}</Alert>;
  if (!list.data) return <Skeleton variant="chat" />;
  const d = list.data;
  const full = d.remaining <= 0;
  const current = loaded?.chat ?? d.chats.find((c) => c.id === chatId) ?? null;

  return (
    <div className="adm-chat">
      <aside className="adm-chat__side" aria-label="Conversas">
        <Button
          variant="secondary"
          size="sm"
          className="adm-chat__new"
          icon={<MessageSquarePlus size={15} />}
          onClick={() => open(null)}
        >
          Nova conversa
        </Button>
        <ul className="adm-chat__chats">
          {d.chats.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className="adm-chat__chat"
                aria-current={c.id === chatId || undefined}
                onClick={() => open(c.id)}
              >
                <span className="adm-chat__chat-title">{c.title}</span>
                <span className="adm-chat__chat-meta">
                  {ago(c.at)} · {plural(c.count, 'mensagem', 'mensagens')}
                </span>
              </button>
            </li>
          ))}
          {d.chats.length === 0 && (
            <li className="adm-chat__none">As conversas ficam guardadas aqui.</li>
          )}
        </ul>
      </aside>

      <section className="adm-chat__main" aria-label={current?.title ?? 'Nova conversa'}>
        <header className="adm-chat__head">
          <span className="adm-chat__head-title">{current?.title ?? 'Nova conversa'}</span>
          {current && (
            <Button
              size="sm"
              variant="ghost"
              icon={<Trash2 size={14} />}
              onClick={() => setRemoving(current)}
            >
              Apagar
            </Button>
          )}
        </header>

        <div className="adm-chat__log" ref={logRef} aria-live="polite">
          {chatId && thread.error && !loaded && <Alert tone="danger">{thread.error}</Alert>}
          {chatId && !loaded && !thread.error && <Skeleton variant="chat" />}
          {!chatId && !busy && (
            <div className="adm-chat__hello">
              <Sparkles size={22} />
              <p>
                Pergunte qualquer coisa sobre a nota fiscal: o que é cada campo, como ligar o
                emissor, por que uma nota foi recusada ou o que muda nas notas técnicas. A IA olha
                os números do painel agora e responde com o passo a passo e o link do lugar certo.
              </p>
              <div className="adm-chat__ideas">
                {IDEAS.map((idea) => (
                  <button
                    key={idea}
                    type="button"
                    className="adm-chat__idea"
                    disabled={full}
                    onClick={() => void send(idea)}
                  >
                    {idea}
                  </button>
                ))}
              </div>
            </div>
          )}
          {items.map((it) => (
            <Fragment key={it.id}>
              <div className="adm-chat__msg adm-chat__msg--me">{it.question}</div>
              {it.answer ? (
                <div className="adm-chat__msg adm-chat__msg--ai cm-selectable">
                  <AskText text={it.answer} />
                  <span className="adm-chat__sources">
                    <span>{ago(it.at)}</span>
                    {it.web && <span>pesquisou na internet</span>}
                    {it.citations.map((u) => (
                      <a key={u} href={u} target="_blank" rel="noopener noreferrer">
                        {host(u)}
                      </a>
                    ))}
                  </span>
                </div>
              ) : (
                <div className="adm-chat__msg adm-chat__msg--ai adm-chat__msg--bad">
                  {it.error ?? 'Sem resposta'}
                </div>
              )}
            </Fragment>
          ))}
          {busy && (
            <>
              <div className="adm-chat__msg adm-chat__msg--me">{busy}</div>
              <div
                className="adm-chat__msg adm-chat__msg--ai adm-chat__typing"
                aria-label="Pensando"
              >
                <span />
                <span />
                <span />
              </div>
            </>
          )}
        </div>

        <form className="adm-chat__composer" onSubmit={(e) => void send(q, e)}>
          {error && <Alert tone="danger">{error}</Alert>}
          {full && d.nextAt && (
            <Alert tone="info">
              Limite de {d.limit} mensagens por hora: dá para mandar de novo às{' '}
              {new Date(d.nextAt).toLocaleTimeString('pt-BR', {
                hour: '2-digit',
                minute: '2-digit',
              })}
              .
            </Alert>
          )}
          <div className="adm-chat__field">
            <textarea
              ref={inputRef}
              className="adm-chat__input"
              rows={1}
              maxLength={MESSAGE_MAX}
              value={q}
              disabled={full}
              aria-label="Sua mensagem"
              placeholder={chatId ? 'Continue a conversa' : 'Escreva sua pergunta'}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
                e.preventDefault();
                void send(q);
              }}
            />
            <Button
              type="submit"
              size="sm"
              aria-label="Enviar"
              title="Enviar (Enter)"
              loading={!!busy}
              disabled={full || q.trim().length < 3}
            >
              <ArrowUp size={16} />
            </Button>
          </div>
          <span className="cm-hint">
            {d.remaining
              ? `Ainda ${d.remaining === 1 ? 'cabe' : 'cabem'} ${plural(d.remaining, 'mensagem', 'mensagens')} nesta hora. `
              : ''}
            E-mail, CPF e telefone saem da mensagem antes de ir para a IA. Pergunta sobre norma
            pesquisa na internet e diz a fonte.
          </span>
        </form>
      </section>

      <Modal
        open={!!removing}
        title="Apagar esta conversa?"
        onClose={() => setRemoving(null)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRemoving(null)}>
              Manter
            </Button>
            <Button variant="danger" loading={removeBusy} onClick={() => void remove()}>
              Apagar
            </Button>
          </>
        }
      >
        <p style={{ margin: 0 }}>
          “{removing?.title}” sai da lista. As mensagens dela continuam contando no limite desta
          hora.
        </p>
      </Modal>
    </div>
  );
}
