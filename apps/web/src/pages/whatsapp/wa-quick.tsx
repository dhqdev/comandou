import {
  DEFAULT_QUICK_REPLIES,
  fillQuickReply,
  QUICK_REPLY_VARS,
  type QuickReplyVar,
} from '@comandou/shared';
import { ChevronDown, Plus, Sparkles, Trash2, Zap } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, Modal, TextField, useToast } from '../../design-system';
import { WaText } from '../../features/chat/wa-text';
import type { QuickReply } from '../../features/store-chat/ChatKit';
import { api } from '../../lib/api';

interface Row {
  key: number;
  shortcut: string;
  title: string;
  body: string;
}

let seq = 0;
const toRow = (q: { shortcut: string | null; title?: string | null; body: string }): Row => ({
  key: ++seq,
  shortcut: q.shortcut ?? '',
  title: q.title ?? '',
  body: q.body,
});

/** Atalho do jeito que dá para digitar depois da barra: minúsculo, sem acento nem espaço. */
const cleanShortcut = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/^\/+/, '')
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 24);

function problem(r: Row, all: Row[]): string | null {
  if (!r.body.trim()) return 'Escreva a mensagem';
  if (!r.shortcut) return 'Escolha um atalho';
  if (all.some((x) => x !== r && x.shortcut === r.shortcut))
    return `Já existe o atalho /${r.shortcut}`;
  return null;
}

/**
 * Respostas rápidas (0.304, pedido do David: "mais bonito e entendível, com umas prontas"): cada
 * resposta é um cartão com o nome, o atalho e o começo do texto; tocar abre para editar, com as
 * variáveis em botões e a prévia de como o cliente recebe. As prontas do Comandou entram uma vez
 * em cada loja, e o botão "Trazer as prontas" devolve as que faltarem.
 */
export function QuickRepliesModal({
  open,
  list,
  store,
  onClose,
  onSaved,
}: {
  open: boolean;
  list: QuickReply[];
  store: { name: string | null; url: string | null };
  onClose(): void;
  onSaved(l: QuickReply[]): void;
}) {
  const toast = useToast();
  const [rows, setRows] = useState<Row[]>([]);
  const [editing, setEditing] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const body = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!open) return;
    setRows(list.map(toRow));
    setEditing(null);
    setTried(false);
  }, [open, list]);

  const missing = DEFAULT_QUICK_REPLIES.filter((d) => !rows.some((r) => r.shortcut === d.shortcut));
  const sample = {
    cliente: 'Ana',
    loja: store.name || 'Sua loja',
    link: store.url || 'seu-cardapio',
  };

  const patch = (key: number, p: Partial<Row>) =>
    setRows((x) => x.map((r) => (r.key === key ? { ...r, ...p } : r)));

  function add() {
    const r = toRow({ shortcut: '', title: '', body: '' });
    setRows((x) => [r, ...x]);
    setEditing(r.key);
  }

  function insertVar(r: Row, v: QuickReplyVar) {
    const el = body.current;
    const token = `{${v}}`;
    const at = el ? el.selectionStart : r.body.length;
    const end = el ? el.selectionEnd : r.body.length;
    const next = (r.body.slice(0, at) + token + r.body.slice(end)).slice(0, 1000);
    patch(r.key, { body: next });
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.selectionStart = el.selectionEnd = at + token.length;
    });
  }

  async function save() {
    setTried(true);
    const keep = rows.filter((r) => r.shortcut || r.title.trim() || r.body.trim());
    const bad = keep.find((r) => problem(r, keep));
    if (bad) {
      setEditing(bad.key);
      toast(problem(bad, keep)!, 'danger');
      return;
    }
    setBusy(true);
    try {
      const saved = await api<QuickReply[]>('/messaging/quick-replies', {
        method: 'PUT',
        json: {
          replies: keep.map((r) => ({
            shortcut: r.shortcut,
            title: r.title.trim() || null,
            body: r.body.trim(),
          })),
        },
      });
      onSaved(saved);
      toast('Respostas rápidas salvas', 'success');
      onClose();
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Respostas rápidas"
      size="lg"
      className="wab-qr-modal"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button loading={busy} onClick={() => void save()}>
            Salvar
          </Button>
        </>
      }
    >
      <div className="wab-qr">
        <div className="wab-qr__how">
          <span className="wab-qr__how-icon" aria-hidden>
            <Zap size={18} />
          </span>
          <p>
            Mensagens prontas para responder num toque. Na conversa, toque no{' '}
            <Zap size={13} aria-label="raio" /> ou digite <b>/</b> e o atalho (ex.: <b>/pix</b>).{' '}
            <b>{'{cliente}'}</b>, <b>{'{loja}'}</b> e <b>{'{link}'}</b> viram o nome do cliente, o
            da loja e o link do cardápio.
          </p>
        </div>

        <div className="wab-qr__bar">
          <span className="wab-qr__count">
            {rows.length === 1 ? '1 resposta' : `${rows.length} respostas`}
          </span>
          {missing.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setRows((x) => [...x, ...missing.map(toRow)].slice(0, 50))}
            >
              <Sparkles size={15} /> Trazer as prontas ({missing.length})
            </Button>
          )}
          {rows.length < 50 && (
            <Button variant="secondary" size="sm" onClick={add}>
              <Plus size={15} /> Nova resposta
            </Button>
          )}
        </div>

        {rows.length === 0 ? (
          <div className="wab-qr__empty">
            <p>Nenhuma resposta rápida. Crie a sua ou traga as prontas do Comandou.</p>
          </div>
        ) : (
          <ul className="wab-qr__list">
            {rows.map((r) => {
              const on = editing === r.key;
              const err = tried ? problem(r, rows) : null;
              return (
                <li
                  key={r.key}
                  className="wab-qr__item"
                  data-open={on || undefined}
                  data-error={err ? '' : undefined}
                >
                  <button
                    type="button"
                    className="wab-qr__head"
                    aria-expanded={on}
                    onClick={() => setEditing(on ? null : r.key)}
                  >
                    <span className="wab-qr__line">
                      <strong>
                        {r.title.trim() || (r.shortcut ? `/${r.shortcut}` : 'Nova resposta')}
                      </strong>
                      {r.shortcut && r.title.trim() && <b className="wab-qr__key">/{r.shortcut}</b>}
                    </span>
                    {!on && (
                      <span className="wab-qr__peek">{r.body.trim() || 'Sem mensagem ainda'}</span>
                    )}
                    {err && !on && <span className="wab-qr__err">{err}</span>}
                    <ChevronDown size={18} className="wab-qr__chev" aria-hidden />
                  </button>
                  {on && (
                    <div className="wab-qr__edit">
                      <div className="wab-qr__grid">
                        <TextField
                          label="Nome"
                          placeholder="Ex.: Chave Pix"
                          maxLength={60}
                          value={r.title}
                          onChange={(e) => patch(r.key, { title: e.target.value })}
                        />
                        <label className="cm-field">
                          <span className="cm-label">Atalho</span>
                          <span className="wab-qr__slash">
                            <b aria-hidden>/</b>
                            <input
                              className="cm-input"
                              placeholder="pix"
                              value={r.shortcut}
                              autoCapitalize="off"
                              autoCorrect="off"
                              spellCheck={false}
                              onChange={(e) =>
                                patch(r.key, { shortcut: cleanShortcut(e.target.value) })
                              }
                            />
                          </span>
                        </label>
                      </div>
                      <label className="cm-field">
                        <span className="cm-label">Mensagem</span>
                        <textarea
                          ref={body}
                          className="cm-input"
                          rows={4}
                          maxLength={1000}
                          value={r.body}
                          placeholder="O que o cliente vai receber"
                          onChange={(e) => patch(r.key, { body: e.target.value })}
                        />
                      </label>
                      <div className="wab-qr__vars" role="group" aria-label="Inserir no texto">
                        <span>Inserir:</span>
                        {QUICK_REPLY_VARS.map((v) => (
                          <button key={v.key} type="button" onClick={() => insertVar(r, v.key)}>
                            <Plus size={12} aria-hidden /> {v.label}
                          </button>
                        ))}
                      </div>
                      {r.body.trim() && (
                        <div className="wab-qr__preview">
                          <span>Como o cliente recebe</span>
                          <p className="wab-qr__bubble">
                            <WaText text={fillQuickReply(r.body.trim(), sample)} />
                          </p>
                        </div>
                      )}
                      {err && <p className="wab-qr__err">{err}</p>}
                      <div className="wab-qr__actions">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="wab-qr__del"
                          onClick={() => {
                            setRows((x) => x.filter((y) => y.key !== r.key));
                            setEditing(null);
                          }}
                        >
                          <Trash2 size={15} /> Apagar
                        </Button>
                        <Button variant="secondary" size="sm" onClick={() => setEditing(null)}>
                          Pronto
                        </Button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
}
