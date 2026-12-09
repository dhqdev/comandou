import {
  LogOut,
  Pencil,
  Phone,
  QrCode,
  RefreshCw,
  RotateCw,
  Smartphone,
  XCircle,
} from 'lucide-react';
import QRCode from 'qrcode';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Alert, Button, Card, useToast, Skeleton } from '../../design-system';
import { dateTime } from '../../features/ui/format';
import { WaText } from '../../features/chat/wa-text';
import { api } from '../../lib/api';
import { NOTICE_KEYS, NoticeKey } from '../../lib/types';
import type { MessagingSettings, OutboxMessage, WhatsAppSession } from '../../lib/types';
import { SlideTabs } from '../../features/ui/SlideTabs';
import { useAuth } from '../../app/auth';
import { InboxState, WaInbox, WaInboxSkeleton } from './WaInbox';
import { keepWa, readWa } from './wa-cache';
import { phoneText } from './wa-util';
import '../../app/home.css';
import './whatsapp.css';

/** Cada aviso: nome na tela, quando ele sai e o evento das mensagens. */
const NOTICE: Record<NoticeKey, { label: string; when: string; event: OutboxMessage['event'] }> = {
  Accepted: {
    label: 'Pedido aceito',
    when: 'Pedido online aceito pela loja',
    event: 'order.accepted',
  },
  Ready: { label: 'Pronto para retirar', when: 'Retirada ou balcão pronto', event: 'order.ready' },
  Dispatched: {
    label: 'Saiu para entrega',
    when: 'Entregador saiu com o pedido',
    event: 'order.dispatched',
  },
  Delivered: { label: 'Entregue', when: 'Entrega concluída', event: 'order.delivered' },
  Cancelled: {
    label: 'Cancelado',
    when: 'Delivery ou retirada cancelado pela loja',
    event: 'order.cancelled',
  },
};
const SESSION: Record<WhatsAppSession['status'], string> = {
  disconnected: 'Desconectado',
  connecting: 'Conectando…',
  qr: 'Esperando a leitura do QR Code',
  connected: 'Conectado',
  logged_out: 'Desconectado no celular',
};

export { phoneText } from './wa-util';

/** "há 3 min", "há 2 h", "ontem"… a partir de uma data ISO. */
function ago(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'agora há pouco';
  if (s < 3600) return `há ${Math.round(s / 60)} min`;
  if (s < 86400) return `há ${Math.round(s / 3600)} h`;
  return dateTime(iso);
}

const SAMPLE = { cliente: 'Maria', pedido: '18622', restaurante: 'sua loja' };
const fillSample = (t: string) =>
  t.replace(/\{(cliente|pedido|restaurante)\}/g, (_, k: keyof typeof SAMPLE) => SAMPLE[k]);

/**
 * WhatsApp do restaurante. Aba Conversas (0.303): a caixa de conversas no jeito do WhatsApp Web
 * (responder por texto, foto e áudio, ver a IA atendendo). Aba Conexão e avisos: o número
 * conectado por QR Code (Baileys) e os avisos de pedido. É a única forma de conexão oferecida
 * (a API oficial da Meta saiu na 0.222.1).
 */
export function WhatsAppPage() {
  const toast = useToast();
  const uid = useAuth().me?.user.id;
  // Voltando para a tela: o que já se sabia aparece na hora e a leitura nova troca por cima.
  const [s, setS] = useState<MessagingSettings | null>(
    () => readWa<MessagingSettings>(uid, 'settings') ?? null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inbox, setInbox] = useState<InboxState | null>(
    () => readWa<InboxState>(uid, 'inbox') ?? null,
  );
  const [params, setParams] = useSearchParams();
  // Aba no endereço (?aba=conexao): o "voltar" e o link direto caem na aba certa.
  const [dealSlot, setDealSlot] = useState<HTMLDivElement | null>(null);
  const tab = params.get('aba') === 'conexao' ? 'conexao' : 'conversas';
  const setTab = (t: 'conversas' | 'conexao') => {
    const next = new URLSearchParams(params);
    if (t === 'conexao') next.set('aba', 'conexao');
    else next.delete('aba');
    next.delete('c');
    setParams(next, { replace: true });
  };

  useEffect(() => {
    api<MessagingSettings>('/messaging/settings')
      .then((v) => {
        keepWa(uid, 'settings', v);
        setS(v);
      })
      .catch((e: Error) => setError(e.message));
    api<InboxState>('/messaging/inbox/state')
      .then((v) => {
        keepWa(uid, 'inbox', v);
        setInbox(v);
      })
      .catch(() => setInbox({ available: false, enabled: false, ai: false, agentName: null }));
  }, [uid]);

  async function save(json: Record<string, unknown>, ok = 'Configuração salva') {
    setBusy(true);
    try {
      const v = await api<MessagingSettings>('/messaging/settings', { method: 'PUT', json });
      keepWa(uid, 'settings', v);
      setS(v);
      setError(null);
      toast(ok, 'success');
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (!s && error) return <Alert tone="danger">{error}</Alert>;
  // Conversas: a tela inteira cabe na janela (só a lista e as mensagens rolam por dentro).
  return (
    <div className="wa-shell" data-tab={tab}>
      <h1 className="page-title cm-sr-only">WhatsApp</h1>
      {s && s.provider !== 'baileys' && (
        <Alert tone="warning">
          Este restaurante ainda está na conexão antiga pela API oficial da Meta, que não é mais
          oferecida.{' '}
          <Button
            variant="ghost"
            loading={busy}
            onClick={() => save({ provider: 'baileys' }, 'Conexão por QR Code ativada')}
          >
            Usar QR Code
          </Button>
        </Alert>
      )}
      {/* No notebook o Novo pedido e o Fechar conta da conversa aberta ficam nesta linha, à
          direita das abas (0.383, pedido do David); no tablet e no celular, no topo da conversa. */}
      <div className="wa-bar">
        <SlideTabs
          className="wa-tabs"
          label="WhatsApp"
          value={tab}
          onChange={(v) => setTab(v as 'conversas' | 'conexao')}
          tabs={[
            { value: 'conversas', label: 'Conversas' },
            { value: 'conexao', label: 'Conexão e avisos' },
          ]}
        />
        <div className="wa-bar__deal" ref={setDealSlot} />
      </div>
      {tab === 'conversas' ? (
        // Ainda chegando: o esqueleto já no formato da caixa (lista e conversa), sem pular.
        inbox ? (
          <WaInbox state={inbox} dealSlot={dealSlot} />
        ) : (
          <WaInboxSkeleton />
        )
      ) : !s ? (
        <Skeleton variant="detail" />
      ) : (
        // Tablet (redesenho de 30/11): a conexão e os avisos lado a lado; no notebook e no
        // celular, uma coluna. As mensagens recentes saíram (0.303): agora está tudo na conversa.
        <div className="wa-page">
          <div className="wa-page__conn">
            <ConnectionCard s={s} />
          </div>
          <div className="wa-page__notices">
            <NoticesCard s={s} busy={busy} save={save} error={error} />
          </div>
        </div>
      )}
    </div>
  );
}

type SaveFn = (json: Record<string, unknown>, ok?: string) => Promise<boolean>;

/** O número conectado num cartão: situação, últimas mensagens e as ações da conexão. */
function ConnectionCard({ s }: { s: MessagingSettings }) {
  const toast = useToast();
  const [session, setSession] = useState<WhatsAppSession | null>(null);
  const [qrImg, setQrImg] = useState<string | null>(null);
  const [acting, setActing] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setSession(await api<WhatsAppSession>('/messaging/session'));
    } catch (e) {
      setSession({ status: 'disconnected', error: (e as Error).message });
    }
  }, []);
  useEffect(() => {
    if (s.gatewayConfigured) void refresh();
  }, [refresh, s.gatewayConfigured]);
  // Esperando o QR Code ou a conexão: consulta a cada 3 s. Conectado: a cada 30 s, para a tela
  // não seguir dizendo "Conectado" depois que a conexão cai.
  const status = session?.status;
  const fast = status === 'qr' || status === 'connecting';
  useEffect(() => {
    if (!fast && status !== 'connected') return;
    const t = setInterval(() => !document.hidden && void refresh(), fast ? 3000 : 30_000);
    return () => clearInterval(t);
  }, [status, fast, refresh]);
  useEffect(() => {
    if (session?.status === 'qr' && session.qr)
      QRCode.toDataURL(session.qr, { margin: 1, width: 264 })
        .then(setQrImg)
        .catch(() => setQrImg(null));
    else setQrImg(null);
  }, [session?.status, session?.qr]);

  async function call(what: 'connect' | 'restart' | 'logout', ok: string) {
    setActing(what);
    try {
      setSession(
        await api<WhatsAppSession>(`/messaging/session/${what}`, { method: 'POST', json: {} }),
      );
      toast(ok, 'success');
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setActing(null);
    }
  }

  /** Trocar o número: desconecta este aparelho e já mostra um QR Code novo. */
  async function swap() {
    setActing('swap');
    try {
      await api('/messaging/session/logout', { method: 'POST', json: {} });
      setSession(
        await api<WhatsAppSession>('/messaging/session/connect', { method: 'POST', json: {} }),
      );
      toast('Leia o QR Code com o celular do número novo', 'success');
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setActing(null);
    }
  }

  const connected = session?.status === 'connected';
  const reconnecting = !!session?.reconnecting;
  const tone = connected ? 'on' : reconnecting || fast ? 'wait' : 'off';
  return (
    <Card searchId="secao-qr" title="Número conectado">
      <div className="wa-conn">
        {!s.gatewayConfigured ? (
          <Alert tone="info">O serviço de WhatsApp ainda não está ligado neste servidor.</Alert>
        ) : !session ? (
          <Skeleton variant="detail" />
        ) : (
          <>
            <div className="wa-device" data-tone={tone}>
              <span className="wa-device__icon" aria-hidden>
                <Smartphone size={26} />
                <span className="wa-device__dot" />
              </span>
              <div className="wa-device__info">
                <strong className="wa-device__phone cm-selectable">
                  {session.phone ? phoneText(session.phone) : 'Nenhum número conectado'}
                </strong>
                <span className="wa-device__status">
                  {reconnecting ? 'Reconectando…' : SESSION[session.status]}
                </span>
                <dl className="wa-device__facts">
                  {connected && (
                    <div>
                      <dt>No celular aparece como</dt>
                      <dd>Mac OS (computador)</dd>
                    </div>
                  )}
                  {connected && (
                    <div>
                      <dt>Última mensagem de cliente</dt>
                      <dd>
                        {session.lastInboundAt
                          ? ago(session.lastInboundAt)
                          : 'nenhuma desde a última reconexão'}
                      </dd>
                    </div>
                  )}
                </dl>
              </div>
              <div className="wa-device__actions">
                {connected || reconnecting ? (
                  <>
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={<RotateCw size={15} />}
                      loading={acting === 'restart'}
                      disabled={!!acting}
                      onClick={() => call('restart', 'Reiniciando a conexão')}
                    >
                      Reiniciar conexão
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={<Phone size={15} />}
                      loading={acting === 'swap'}
                      disabled={!!acting}
                      onClick={() => void swap()}
                    >
                      Trocar número
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={<LogOut size={15} />}
                      loading={acting === 'logout'}
                      disabled={!!acting}
                      onClick={() => call('logout', 'WhatsApp desconectado')}
                    >
                      Desconectar
                    </Button>
                  </>
                ) : session.status === 'qr' || session.status === 'connecting' ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<XCircle size={15} />}
                    loading={acting === 'logout'}
                    disabled={!!acting}
                    onClick={() => call('logout', 'Conexão cancelada')}
                  >
                    Cancelar
                  </Button>
                ) : (
                  <>
                    <Button
                      size="sm"
                      icon={<QrCode size={15} />}
                      loading={acting === 'connect'}
                      disabled={!!acting}
                      onClick={() => call('connect', 'Gerando QR Code')}
                    >
                      Conectar WhatsApp
                    </Button>
                    {session.status === 'disconnected' && (
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={<RefreshCw size={15} />}
                        loading={acting === 'restart'}
                        disabled={!!acting}
                        onClick={() => call('restart', 'Tentando reconectar com a sessão salva')}
                      >
                        Reconectar
                      </Button>
                    )}
                  </>
                )}
              </div>
            </div>

            {session.error && !connected && <Alert tone="warning">{session.error}</Alert>}
            {connected && session.inboundOff && (
              <Alert tone="danger">
                Os avisos de pedido saem, mas as mensagens que os clientes mandam não estão chegando
                ao Comandou: o atendimento da IA não responde. Falta um ajuste no servidor; fale com
                o suporte do Comandou.
              </Alert>
            )}
            {connected && !!session.unreadable && (
              <Alert tone="warning">
                {session.unreadable === 1
                  ? 'Uma mensagem de cliente chegou sem abrir neste aparelho.'
                  : `${session.unreadable} mensagens de cliente chegaram sem abrir neste aparelho.`}{' '}
                O WhatsApp pede de novo ao celular do cliente. Se continuar, toque em Reiniciar
                conexão; se ainda assim continuar, Trocar número e leia o QR Code de novo.
              </Alert>
            )}
            {session.status === 'qr' && (
              <div className="wa-qr">
                <div className="wa-qr__code">
                  {qrImg ? (
                    <img
                      src={qrImg}
                      alt="QR Code para conectar o WhatsApp"
                      width={232}
                      height={232}
                    />
                  ) : (
                    <Skeleton variant="qr" size={232} />
                  )}
                </div>
                <ol className="wa-qr__steps">
                  <li>Abra o WhatsApp no celular do restaurante.</li>
                  <li>
                    Toque em <strong>Aparelhos conectados</strong> e depois em{' '}
                    <strong>Conectar um aparelho</strong>.
                  </li>
                  <li>Aponte a câmera para este código.</li>
                  <li>Na lista de aparelhos ele aparece como Mac OS.</li>
                </ol>
              </div>
            )}
          </>
        )}
        {/* O aviso de risco aparece sempre, até com o serviço de WhatsApp desligado. */}
        <p className="cm-hint wa-conn__note">
          Funciona como o WhatsApp Web, mas não é oficial: o WhatsApp pode bloquear o número se
          considerar uso indevido. Prefira um número só da loja e evite mensagens em massa. A IA que
          atende os clientes fica em <Link to="/assistente-ia">Assistente de IA</Link>.
        </p>
      </div>
    </Card>
  );
}

/** Avisos automáticos: liga/desliga cada um e o texto, com a prévia de como o cliente vê. */
function NoticesCard({
  s,
  busy,
  save,
  error,
}: {
  s: MessagingSettings;
  busy: boolean;
  save: SaveFn;
  error: string | null;
}) {
  const [texts, setTexts] = useState(
    () =>
      Object.fromEntries(NOTICE_KEYS.map((k) => [`text${k}`, s[`text${k}`]])) as Record<
        string,
        string
      >,
  );
  const [open, setOpen] = useState<NoticeKey | null>(null);
  const dirty = NOTICE_KEYS.some((k) => texts[`text${k}`] !== s[`text${k}`]);
  const onCount = NOTICE_KEYS.filter((k) => s[`notify${k}`]).length;
  return (
    <Card
      searchId="secao-avisos"
      title="Avisos de pedido"
      actions={
        <label className="wa-master">
          <span>{s.enabled ? `Ligados (${onCount} de ${NOTICE_KEYS.length})` : 'Desligados'}</span>
          <span className="switch">
            <input
              type="checkbox"
              checked={s.enabled}
              disabled={busy}
              aria-label="Avisos de pedido"
              onChange={() =>
                save({ enabled: !s.enabled }, s.enabled ? 'Avisos desligados' : 'Avisos ligados')
              }
            />
            <span className="switch__track" aria-hidden />
          </span>
        </label>
      }
    >
      <p className="cm-hint wa-lead">
        Mensagens automáticas para o cliente a cada passo do pedido. Use {'{cliente}'}, {'{pedido}'}{' '}
        e {'{restaurante}'} no texto e a formatação do WhatsApp (*negrito*, _itálico_). O código de
        “esqueci minha senha” do cardápio também sai por este número.
      </p>
      {error && <Alert tone="danger">{error}</Alert>}
      <form
        className="wa-notices"
        data-off={!s.enabled || undefined}
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void save(texts, 'Textos salvos').then((ok) => ok && setOpen(null));
        }}
      >
        {NOTICE_KEYS.map((k) => {
          const on = s[`notify${k}`];
          const t = texts[`text${k}`] ?? '';
          const editing = open === k;
          return (
            <div key={k} className="wa-notice" data-on={on || undefined}>
              <div className="wa-notice__head">
                <span className="switch">
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={busy || !s.enabled}
                    aria-label={NOTICE[k].label}
                    onChange={(e) => save({ [`notify${k}`]: e.target.checked })}
                  />
                  <span className="switch__track" aria-hidden />
                </span>
                <span className="wa-notice__title">
                  <strong>{NOTICE[k].label}</strong>
                  <small>{NOTICE[k].when}</small>
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setOpen(editing ? null : k)}
                >
                  {editing ? 'Fechar' : 'Editar texto'}
                </Button>
              </div>
              {editing ? (
                <div className="cm-field">
                  <label className="cm-label" htmlFor={`wa-text-${k}`}>
                    {`Texto: ${NOTICE[k].label.toLowerCase()}`}
                  </label>
                  {/* Várias linhas: Enter quebra a linha no WhatsApp também (0.281). */}
                  <textarea
                    data-format="wa"
                    id={`wa-text-${k}`}
                    className="cm-input wa-notice__text"
                    rows={4}
                    value={t}
                    maxLength={1000}
                    autoFocus
                    onChange={(e) => setTexts({ ...texts, [`text${k}`]: e.target.value })}
                  />
                  <span className="cm-hint">
                    *negrito* · _itálico_ · ~riscado~ · {'>'} no começo da linha = citação
                  </span>
                </div>
              ) : null}
              {/* A caixinha é o que o cliente recebe: tocar nela abre o texto para mudar (já vem
                  com o texto atual; pedido do David, 02/12). */}
              {editing ? (
                <div className="wa-notice__preview">
                  <span className="wa-notice__preview-label">Como o cliente recebe</span>
                  <div className="wa-notice__bubble">
                    <WaText text={fillSample(t || '…')} />
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="wa-notice__bubble wa-notice__bubble--edit"
                  title="Tocar para mudar o texto"
                  aria-label={`Mudar o texto: ${NOTICE[k].label.toLowerCase()}`}
                  onClick={() => setOpen(k)}
                >
                  <WaText text={fillSample(t || '…')} />
                  <span className="wa-notice__edit-hint" aria-hidden>
                    <Pencil size={13} /> Toque para editar
                  </span>
                </button>
              )}
            </div>
          );
        })}
        {dirty && (
          <div className="wa-notices__save">
            <span>Textos alterados</span>
            <Button
              type="button"
              variant="ghost"
              onClick={() =>
                setTexts(
                  Object.fromEntries(NOTICE_KEYS.map((k) => [`text${k}`, s[`text${k}`]])) as Record<
                    string,
                    string
                  >,
                )
              }
            >
              Desfazer
            </Button>
            <Button
              type="submit"
              loading={busy}
              disabled={Object.values(texts).some((x) => !x.trim())}
            >
              Salvar textos
            </Button>
          </div>
        )}
      </form>
    </Card>
  );
}
