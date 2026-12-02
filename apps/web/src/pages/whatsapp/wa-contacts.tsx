import { BookUser, Download, MessageCircle, Search } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Button, Modal, Skeleton, TextField, useToast } from '../../design-system';
import { api } from '../../lib/api';
import { WaAvatar } from './wa-avatar';
import { phoneText } from './wa-util';

interface InboxContact {
  phone: string;
  name: string | null;
  source: 'agenda' | 'cliente';
  chatId: string | null;
}

/**
 * Contatos (0.304, pedido do David: "um botão para importar todos os números e conversar com
 * qualquer um"): a agenda do celular da loja, que o WhatsApp manda quando a loja pede, junto com
 * os clientes do Comandou. Tocar abre a conversa que já existe ou começa uma nova.
 */
export function ContactsModal({
  open,
  canImport,
  onClose,
  onOpenChat,
  onNewChat,
}: {
  open: boolean;
  canImport: boolean;
  onClose(): void;
  onOpenChat(chatId: string): void;
  onNewChat(phone: string): void;
}) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [list, setList] = useState<InboxContact[] | null>(null);
  const [imported, setImported] = useState<{ total: number; at: string | null }>({
    total: 0,
    at: null,
  });
  const [importing, setImporting] = useState(false);

  const load = useCallback(() => {
    const qs = q.trim() ? `?${new URLSearchParams({ q: q.trim() })}` : '';
    void api<{ contacts: InboxContact[]; imported: number; importedAt: string | null }>(
      `/messaging/inbox/contacts${qs}`,
    )
      .then((r) => {
        setList(r.contacts);
        setImported({ total: r.imported, at: r.importedAt });
      })
      .catch((e: Error) => {
        setList((x) => x ?? []);
        toast(e.message, 'danger');
      });
  }, [q, toast]);

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(load, q ? 250 : 0);
    return () => window.clearTimeout(t);
  }, [open, load, q]);
  useEffect(() => {
    if (!open) {
      setQ('');
      setList(null);
    }
  }, [open]);

  async function runImport() {
    setImporting(true);
    try {
      const r = await api<{ found: number; added: number; total: number }>(
        '/messaging/inbox/contacts/import',
        { method: 'POST' },
      );
      if (r.found === 0)
        toast(
          'O WhatsApp ainda não mandou a agenda. Deixe o celular da loja on-line e tente de novo em alguns minutos.',
          'neutral',
        );
      else
        toast(
          r.added > 0
            ? `${r.added} ${r.added === 1 ? 'contato novo' : 'contatos novos'} (${r.total} na agenda)`
            : `Agenda em dia: ${r.total} contatos`,
          'success',
        );
      load();
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setImporting(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Contatos" size="lg" className="wab-ct-modal">
      <div className="wab-ct">
        <div className="wab-ct__import">
          <span className="wab-ct__import-icon" aria-hidden>
            <BookUser size={20} />
          </span>
          <div className="wab-ct__import-text">
            <strong>Agenda do celular da loja</strong>
            <small>
              {imported.total > 0
                ? `${imported.total} contatos importados${
                    imported.at ? ` em ${new Date(imported.at).toLocaleDateString('pt-BR')}` : ''
                  }. Os clientes do Comandou aparecem junto.`
                : 'Traga os números salvos no celular conectado para conversar com qualquer um deles.'}
            </small>
          </div>
          <Button
            variant={imported.total > 0 ? 'secondary' : 'primary'}
            size="sm"
            loading={importing}
            disabled={!canImport}
            title={canImport ? undefined : 'Conecte o WhatsApp pelo QR Code primeiro'}
            onClick={() => void runImport()}
          >
            <Download size={15} /> {imported.total > 0 ? 'Atualizar' : 'Importar contatos'}
          </Button>
        </div>
        <label className="wab__search wab-ct__search">
          <Search size={16} aria-hidden />
          <input
            placeholder="Pesquisar nome ou número"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Buscar contato"
          />
        </label>
        {!list ? (
          <Skeleton />
        ) : list.length === 0 ? (
          <p className="wab-ct__empty">
            {q
              ? 'Nenhum contato com esse nome ou número.'
              : 'Nenhum contato ainda. Importe a agenda do celular da loja.'}
          </p>
        ) : (
          <ul className="wab-ct__list">
            {list.map((c) => {
              const name = c.name || phoneText(c.phone);
              return (
                <li key={c.phone}>
                  <button
                    type="button"
                    className="wab-ct__item"
                    onClick={() => (c.chatId ? onOpenChat(c.chatId) : onNewChat(c.phone))}
                  >
                    <WaAvatar
                      chatId={c.chatId}
                      seed={c.phone}
                      name={name}
                      size={40}
                      hasAvatar={c.chatId ? null : false}
                    />
                    <span className="wab-ct__who">
                      <strong>{name}</strong>
                      <small>
                        {c.name ? phoneText(c.phone) : ''}
                        <span className="wab-ct__tag" data-source={c.source}>
                          {c.source === 'cliente' ? 'Cliente' : 'Agenda'}
                        </span>
                      </small>
                    </span>
                    <span className="wab-ct__go">
                      <MessageCircle size={15} aria-hidden />
                      {c.chatId ? 'Abrir' : 'Conversar'}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
}

/** Conversa nova com um número (digitado ou vindo dos contatos). */
export function NewChatModal({
  open,
  phone: initialPhone = '',
  onClose,
  onStarted,
}: {
  open: boolean;
  phone?: string;
  onClose(): void;
  onStarted(chatId: string): void;
}) {
  const toast = useToast();
  const [phone, setPhone] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setPhone(initialPhone ? phoneText(initialPhone) : '');
      setText('');
    }
  }, [open, initialPhone]);
  async function start() {
    setBusy(true);
    try {
      const r = await api<{ chatId: string }>('/messaging/inbox/chats', {
        method: 'POST',
        json: { phone, text },
      });
      onStarted(r.chatId);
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
      title="Nova conversa"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            loading={busy}
            disabled={!phone.trim() || !text.trim()}
            onClick={() => void start()}
          >
            Enviar
          </Button>
        </>
      }
    >
      <div className="wab__new">
        <TextField
          label="WhatsApp do cliente"
          inputMode="tel"
          autoComplete="tel"
          placeholder="(11) 91234-5678"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
        <label className="cm-field">
          <span className="cm-label">Mensagem</span>
          <textarea
            className="cm-input"
            rows={3}
            maxLength={4000}
            value={text}
            autoFocus={!!initialPhone}
            onChange={(e) => setText(e.target.value)}
            placeholder="Oi! Aqui é da loja…"
          />
        </label>
      </div>
    </Modal>
  );
}
