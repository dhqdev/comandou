import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { ClipboardPaste, Power, TerminalSquare } from 'lucide-react';
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { Alert, Button, TextField, useToast } from '../design-system';
import { api } from '../lib/api';

type State = 'idle' | 'opening' | 'open' | 'closed';

/** Um colar grande vai em pedaços (o servidor recusa mensagem acima de 64 KB). */
const CHUNK = 16 * 1024;

const THEME = {
  background: '#0f141c',
  foreground: '#e6e9ef',
  cursor: '#ff8a5c',
  cursorAccent: '#0f141c',
  selectionBackground: '#3e4a5e',
};

/**
 * Super Admin › Infraestrutura › Terminal (0.358, pedido do David: "acesso completo ao terminal
 * da minha VM" e um botão de colar). O código do autenticador vira um ticket de 60 s
 * (`POST /platform/server/terminal/ticket`) e o WebSocket do painel abre o shell da VM pelo agente.
 * "Colar" lê a área de transferência e manda o texto para o shell, como se fosse digitado.
 */
export function TerminalPage() {
  const toast = useToast();
  const [code, setCode] = useState('');
  const [state, setState] = useState<State>('idle');
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const term = useRef<Terminal | null>(null);
  const fit = useRef<FitAddon | null>(null);
  const sock = useRef<Socket | null>(null);

  const send = useCallback((text: string) => {
    const s = sock.current;
    if (!s?.connected || !text) return;
    for (let i = 0; i < text.length; i += CHUNK) s.emit('in', text.slice(i, i + CHUNK));
  }, []);

  const close = useCallback(() => {
    sock.current?.disconnect();
    sock.current = null;
  }, []);

  // Fecha o shell ao sair da tela.
  useEffect(
    () => () => {
      sock.current?.disconnect();
      term.current?.dispose();
    },
    [],
  );

  // Acompanha o tamanho da caixa: o shell da VM recebe as colunas e linhas novas.
  useEffect(() => {
    const el = box.current;
    if (!el || state !== 'open') return;
    let t: number | undefined;
    const ro = new ResizeObserver(() => {
      window.clearTimeout(t);
      t = window.setTimeout(() => {
        fit.current?.fit();
        const x = term.current;
        if (x) sock.current?.emit('resize', { cols: x.cols, rows: x.rows });
      }, 80);
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      window.clearTimeout(t);
    };
  }, [state]);

  async function open(e?: FormEvent) {
    e?.preventDefault();
    setError(null);
    setState('opening');
    let ticket = '';
    let path = '';
    try {
      const r = await api<{ ticket: string; path: string }>('/platform/server/terminal/ticket', {
        method: 'POST',
        json: { code },
      });
      ticket = r.ticket;
      path = r.path;
    } catch (err) {
      setError((err as Error).message);
      setState('idle');
      return;
    }
    setCode('');
    const x =
      term.current ??
      new Terminal({
        cursorBlink: true,
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
        fontSize: 13,
        scrollback: 5000,
        theme: THEME,
      });
    if (!term.current) {
      const f = new FitAddon();
      x.loadAddon(f);
      x.open(box.current!);
      fit.current = f;
      term.current = x;
      x.onData((d) => send(d));
    } else x.reset();
    fit.current?.fit();
    const s = io({
      path,
      transports: ['websocket'],
      withCredentials: true,
      reconnection: false,
      auth: { ticket },
      query: { cols: String(x.cols), rows: String(x.rows) },
    });
    sock.current = s;
    s.on('ready', () => {
      setState('open');
      x.focus();
    });
    s.on('out', (b: ArrayBuffer) => x.write(new Uint8Array(b)));
    s.on('fail', (msg: string) => setError(msg));
    s.on('connect_error', () => {
      setError('Não deu para abrir o terminal. Confira o código e tente de novo.');
      setState('idle');
    });
    s.on('disconnect', () => {
      setState((st) => (st === 'idle' ? st : 'closed'));
      x.write('\r\n\x1b[90m[terminal fechado]\x1b[0m\r\n');
    });
  }

  async function paste() {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) return toast('Nada copiado para colar', 'neutral');
      send(text);
      term.current?.focus();
    } catch {
      toast(
        'O navegador não deixou ler o que foi copiado: permita colar ou use Ctrl+Shift+V',
        'danger',
      );
    }
  }

  const live = state === 'open';
  return (
    <div className="adm-term">
      {(state === 'idle' || state === 'opening' || state === 'closed') && (
        <form className="adm-term__gate" onSubmit={open}>
          <TerminalSquare size={22} aria-hidden />
          <TextField
            label="Código do autenticador"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          />
          <Button type="submit" loading={state === 'opening'} disabled={code.length !== 6}>
            {state === 'closed' ? 'Abrir de novo' : 'Abrir terminal'}
          </Button>
        </form>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="adm-term__frame" data-live={live || undefined}>
        <div className="adm-term__bar">
          <span className="adm-term__status">
            <span className="adm-term__dot" data-on={live || undefined} aria-hidden />
            {live ? 'Conectado à VM como root' : 'Desconectado'}
          </span>
          <span className="adm-term__actions">
            <Button
              size="sm"
              variant="secondary"
              icon={<ClipboardPaste size={15} aria-hidden />}
              disabled={!live}
              // O foco fica no terminal: o Enter depois de colar roda o comando.
              onMouseDown={(e) => e.preventDefault()}
              onClick={paste}
            >
              Colar
            </Button>
            <Button
              size="sm"
              variant="ghost"
              icon={<Power size={15} aria-hidden />}
              disabled={!live}
              onClick={close}
            >
              Fechar
            </Button>
          </span>
        </div>
        <div className="adm-term__screen" ref={box} aria-label="Terminal da VM" />
      </div>
    </div>
  );
}
