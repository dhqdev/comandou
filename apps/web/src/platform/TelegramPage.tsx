import {
  BellRing,
  ExternalLink,
  Link2,
  PlugZap,
  RefreshCw,
  Send,
  Trash2,
  Unplug,
} from 'lucide-react';
import QRCode from 'qrcode';
import { Fragment, ReactNode, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Alert, Button, Skeleton, useToast } from '../design-system';
import { SelectField } from '../features/ui/forms';
import { api } from '../lib/api';
import { KeyInUse } from './credentials/KeyInUse';
import { useAutoReload, useLoad } from './OverviewPages';
import { ago, Dot, type Level, Section, Tag } from './ui';
import './telegram-admin.css';

/**
 * Super Admin › Telegram (0.382, no lugar do WhatsApp no menu): o bot do painel. Ligar o bot com o
 * token de Credenciais, o passo a passo do BotFather, quem recebe os avisos, o resumo do dia, a
 * prévia do menu com botões e o registro do que o bot mandou e recebeu.
 */

type Btn = { text: string; callback_data: string } | { text: string; url: string };
interface Topic {
  id: string;
  label: string;
  emoji: string;
}
interface Chat {
  id: string;
  chatId: string;
  adminId: string;
  adminName: string;
  name: string | null;
  username: string | null;
  alerts: boolean;
  summary: boolean;
  topics: string[];
  createdAt: string;
  lastSeenAt: string | null;
  mine: boolean;
}
interface LogRow {
  id: string;
  chatId: string | null;
  direction: 'in' | 'out';
  kind: string;
  summary: string;
  ok: boolean;
  error: string | null;
  at: string;
}
interface Overview {
  token: { saved: false } | { saved: true; last4: string | null; readable: boolean };
  bot: { id: string | null; username: string; name: string | null } | null;
  webhook: {
    connected: boolean;
    connectedAt: string | null;
    mismatch: boolean;
    pending: number | null;
    lastUpdateAt: string | null;
    lastError: string | null;
    lastErrorAt: string | null;
    https: boolean;
  };
  settings: { enabled: boolean; summaryHour: number | null };
  agent: boolean;
  snapshot: { at: number; bad: number; warn: number } | null;
  chats: Chat[];
  topics: Topic[];
  commands: { command: string; description: string }[];
  log: LogRow[];
  preview: { text: string; keyboard: Btn[][] };
}
interface LinkCode {
  code: string;
  url: string;
  expiresAt: string;
}

const URL = '/platform/telegram';

/* ------------------------------------------------------------------ HTML do Telegram */

/**
 * Mostra o HTML que o bot manda (só <b>, <i>, <s>, <code>, montado pela API) sem
 * dangerouslySetInnerHTML: cada marca vira um elemento; qualquer outra coisa fica como texto.
 */
function TgHtml({ html }: { html: string }) {
  const decode = (s: string) =>
    s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const out: ReactNode[] = [];
  const stack: { tag: string; kids: ReactNode[] }[] = [{ tag: '', kids: out }];
  const re = /<(\/?)(b|i|s|code)>/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(html))) {
    if (m.index > last) stack.at(-1)!.kids.push(decode(html.slice(last, m.index)));
    last = re.lastIndex;
    if (!m[1]) stack.push({ tag: m[2]!, kids: [] });
    else if (stack.length > 1 && stack.at(-1)!.tag === m[2]) {
      const done = stack.pop()!;
      const key = k++;
      stack
        .at(-1)!
        .kids.push(
          done.tag === 'b' ? (
            <strong key={key}>{done.kids}</strong>
          ) : done.tag === 'i' ? (
            <em key={key}>{done.kids}</em>
          ) : done.tag === 's' ? (
            <s key={key}>{done.kids}</s>
          ) : (
            <code key={key}>{done.kids}</code>
          ),
        );
    }
  }
  if (last < html.length) stack.at(-1)!.kids.push(decode(html.slice(last)));
  while (stack.length > 1) {
    const done = stack.pop()!;
    stack.at(-1)!.kids.push(<Fragment key={k++}>{done.kids}</Fragment>);
  }
  return <>{out}</>;
}

/** Celular com a conversa do bot: a mensagem do menu e os botões embaixo, como no Telegram. */
function BotPreview({ o }: { o: Overview }) {
  const name = o.bot?.name ?? 'Seu bot';
  return (
    <figure className="tg-phone" aria-label="Prévia do menu do bot">
      <div className="tg-phone__top">
        <span className="tg-phone__avatar" aria-hidden>
          {name.slice(0, 1).toUpperCase()}
        </span>
        <span className="tg-phone__who">
          <strong>{name}</strong>
          <small>bot</small>
        </span>
      </div>
      <div className="tg-phone__chat">
        <span className="tg-phone__me">/menu</span>
        <div className="tg-phone__msg">
          <TgHtml html={o.preview.text} />
        </div>
        <div className="tg-phone__kb">
          {o.preview.keyboard.map((row, i) => (
            <div key={i} className="tg-phone__row">
              {row.map((b) => (
                <span key={b.text} className="tg-phone__btn">
                  {b.text}
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
      <figcaption>
        Prévia: é o menu que aparece no seu Telegram. Cada botão abre uma tela.
      </figcaption>
    </figure>
  );
}

/* ------------------------------------------------------------------ passo a passo */

function Steps({ o }: { o: Overview }) {
  const saved = o.token.saved;
  const linked = o.chats.length > 0;
  const done = [true, true, true, saved, saved, o.webhook.connected, linked];
  const steps: ReactNode[] = [
    <>
      No Telegram, abra o{' '}
      <a href="https://t.me/BotFather" target="_blank" rel="noreferrer">
        @BotFather
      </a>{' '}
      (o oficial tem o selo azul) e toque em <strong>Começar</strong>.
    </>,
    <>
      Mande <code className="cm-selectable">/newbot</code> e escolha o nome que aparece nas
      conversas (ex.: <em>Comandou Painel</em>).
    </>,
    <>
      Escolha o usuário do bot, terminando em <strong>bot</strong> (ex.:{' '}
      <em>comandou_painel_bot</em>).
    </>,
    <>
      O BotFather responde com o token (<code>123456789:AAH…</code>). Copie e cole em{' '}
      <Link to="/credenciais#cred-telegram">Credenciais › Telegram</Link>.
    </>,
    <>Ao salvar, o painel testa o token e já liga o bot a este painel.</>,
    <>
      Se não ligou sozinho, toque em <strong>Conectar</strong> aqui em cima (o painel precisa estar
      em https).
    </>,
    <>
      Toque em <strong>Ligar meu Telegram</strong>, abra o link e toque em <strong>Começar</strong>{' '}
      no bot. Pronto: o menu aparece e os avisos começam a chegar.
    </>,
  ];
  return (
    <ol className="tg-steps">
      {steps.map((s, i) => (
        <li key={i} data-done={done[i] && i >= 3 ? '' : undefined}>
          <span className="tg-steps__n" aria-hidden>
            {i + 1}
          </span>
          <span>{s}</span>
        </li>
      ))}
      <li className="tg-steps__tip">
        Dicas: <code>/setuserpic</code> no BotFather põe a foto do bot. Se o token vazar, mande{' '}
        <code>/revoke</code> para o BotFather e cole o novo em Credenciais. O bot só responde a quem
        foi ligado por aqui; qualquer outra pessoa que achar o bot não vê nada.
      </li>
    </ol>
  );
}

/* ------------------------------------------------------------------ ligar meu Telegram */

function LinkBox({ onClose }: { onClose(): void }) {
  const toast = useToast();
  const [code, setCode] = useState<LinkCode | null>(null);
  const [img, setImg] = useState<string | null>(null);
  const [left, setLeft] = useState(0);

  async function make() {
    try {
      const c = await api<LinkCode>(`${URL}/link`, { method: 'POST', json: {} });
      setCode(c);
      setImg(await QRCode.toDataURL(c.url, { margin: 1, width: 200 }).catch(() => null));
    } catch (e) {
      toast((e as Error).message, 'danger');
      onClose();
    }
  }
  useEffect(() => {
    void make();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!code) return;
    const tick = () => setLeft(Math.max(0, new Date(code.expiresAt).getTime() - Date.now()));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [code]);

  if (!code) return <Skeleton variant="qr" size={224} />;
  const min = Math.floor(left / 60_000);
  const sec = Math.floor((left % 60_000) / 1000);
  return (
    <div className="tg-link">
      <div className="tg-link__qr">
        {img ? (
          <img src={img} alt="QR Code que abre o bot no Telegram" width={200} height={200} />
        ) : (
          <Skeleton variant="qr" size={200} />
        )}
      </div>
      <div className="tg-link__text">
        <p>
          No celular, aponte a câmera para o código. No computador, abra o link (com o Telegram
          instalado ou o Telegram Web). Depois toque em <strong>Começar</strong> no bot.
        </p>
        <a className="tg-link__url cm-selectable" href={code.url} target="_blank" rel="noreferrer">
          {code.url.replace('https://', '')}
        </a>
        <p className="tg-muted">
          {left > 0
            ? `Vale por mais ${min}:${String(sec).padStart(2, '0')} e uma vez só.`
            : 'Este código venceu.'}{' '}
          A lista ao lado atualiza sozinha quando a conversa ligar.
        </p>
        <div className="tg-link__actions">
          <a className="cm-btn cm-btn--secondary" href={code.url} target="_blank" rel="noreferrer">
            <ExternalLink size={16} aria-hidden /> Abrir no Telegram
          </a>
          {left <= 0 && (
            <Button variant="ghost" icon={<RefreshCw size={16} />} onClick={() => void make()}>
              Outro código
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Fechar
          </Button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ conversas */

function Toggle({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange(v: boolean): void;
}) {
  return (
    <label className="tg-toggle">
      <span className="switch">
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span className="switch__track" aria-hidden />
      </span>
      {label}
    </label>
  );
}

function ChatRow({
  c,
  topics,
  busy,
  onPatch,
  onTest,
  onRemove,
}: {
  c: Chat;
  topics: Topic[];
  busy: string | null;
  onPatch(p: Partial<Pick<Chat, 'alerts' | 'summary' | 'topics'>>): void;
  onTest(): void;
  onRemove(): void;
}) {
  const working = busy === `chat-${c.id}`;
  const who = c.name ?? (c.username ? `@${c.username}` : `Conversa ${c.chatId}`);
  return (
    <li className="tg-chat">
      <div className="tg-chat__head">
        <span className="tg-chat__avatar" aria-hidden>
          {who.replace('@', '').slice(0, 1).toUpperCase()}
        </span>
        <span className="tg-chat__who">
          <strong>
            {who}
            {c.mine && <Tag level="info">você</Tag>}
          </strong>
          <small>
            {c.username ? `@${c.username} · ` : ''}
            {c.adminName}
            {c.lastSeenAt ? ` · usou ${ago(c.lastSeenAt)}` : ''}
          </small>
        </span>
        <span className="tg-chat__actions">
          <Button
            size="sm"
            variant="ghost"
            icon={<Send size={15} />}
            loading={busy === `test-${c.id}`}
            onClick={onTest}
          >
            Testar
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon={<Trash2 size={15} />}
            aria-label={`Desligar ${who}`}
            loading={busy === `del-${c.id}`}
            onClick={onRemove}
          />
        </span>
      </div>
      <div className="tg-chat__switches">
        <Toggle
          label="Avisos na hora"
          checked={c.alerts}
          disabled={working}
          onChange={(v) => onPatch({ alerts: v })}
        />
        <Toggle
          label="Resumo do dia"
          checked={c.summary}
          disabled={working}
          onChange={(v) => onPatch({ summary: v })}
        />
      </div>
      {c.alerts && (
        <div className="tg-topics" role="group" aria-label={`Assuntos dos avisos de ${who}`}>
          {topics.map((t) => {
            const on = c.topics.includes(t.id);
            return (
              <button
                key={t.id}
                type="button"
                className="tg-topic"
                aria-pressed={on}
                disabled={working}
                onClick={() =>
                  onPatch({
                    topics: on ? c.topics.filter((x) => x !== t.id) : [...c.topics, t.id],
                  })
                }
              >
                {t.label}
              </button>
            );
          })}
        </div>
      )}
    </li>
  );
}

/* ------------------------------------------------------------------ tela */

const KIND: Record<string, string> = {
  resposta: 'Tela do menu',
  aviso: 'Aviso',
  normal: 'Voltou ao normal',
  resumo: 'Resumo do dia',
  teste: 'Teste',
  ligou: 'Telegram ligado',
  desligou: 'Telegram desligado',
  mensagem: 'Mensagem',
  botão: 'Botão',
  privado: 'Recusou (conversa não ligada)',
};

function hourLabel(h: number) {
  return `Às ${String(h).padStart(2, '0')}:00`;
}

export function TelegramPage() {
  const toast = useToast();
  const { data: o, error, reload, setData } = useLoad<Overview>(URL);
  const [busy, setBusy] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const [showSteps, setShowSteps] = useState<boolean | null>(null);
  useAutoReload(reload, linking ? 4000 : 20_000);

  async function act<T>(key: string, fn: () => Promise<T>, ok?: string) {
    setBusy(key);
    try {
      const r = await fn();
      if (ok) toast(ok, 'success');
      reload();
      return r;
    } catch (e) {
      toast((e as Error).message, 'danger');
      return undefined;
    } finally {
      setBusy(null);
    }
  }

  // Conversa nova ligada enquanto o código estava aberto: fecha o código.
  const count = o?.chats.length ?? 0;
  const [seen, setSeen] = useState<number | null>(null);
  useEffect(() => {
    if (!o) return;
    if (seen !== null && count > seen && linking) {
      setLinking(false);
      toast('Telegram ligado ao painel', 'success');
    }
    setSeen(count);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count]);

  if (error && !o) return <Alert tone="danger">{error}</Alert>;
  if (!o) return <Skeleton variant="page" />;

  const tokenOk = o.token.saved && o.token.readable;
  const level: Level = !tokenOk
    ? 'off'
    : o.webhook.connected
      ? o.webhook.lastError &&
        o.webhook.lastErrorAt &&
        Date.now() - +new Date(o.webhook.lastErrorAt) < 3_600_000
        ? 'warn'
        : 'ok'
      : 'bad';
  const stepsOpen = showSteps ?? !(o.webhook.connected && o.chats.length > 0);
  const patchChat = (c: Chat, p: Partial<Chat>) => {
    setData({ ...o, chats: o.chats.map((x) => (x.id === c.id ? { ...x, ...p } : x)) });
    void act(`chat-${c.id}`, () => api(`${URL}/chats/${c.id}`, { method: 'PATCH', json: p }));
  };
  const saveSettings = (p: Partial<Overview['settings']>) => {
    const next = { ...o.settings, ...p };
    setData({ ...o, settings: next });
    void act('settings', () => api(`${URL}/settings`, { method: 'PUT', json: next }));
  };

  return (
    <div className="tg-page">
      {/* Situação do bot */}
      <section className="tg-bot" aria-label="Bot do Telegram">
        <span className="tg-bot__avatar" aria-hidden>
          <Send size={22} />
        </span>
        <div className="tg-bot__who">
          <strong>
            <Dot level={level} />
            {o.bot ? (o.bot.name ?? o.bot.username) : 'Bot do Telegram'}
          </strong>
          <small>
            {o.bot ? (
              <a href={`https://t.me/${o.bot.username}`} target="_blank" rel="noreferrer">
                @{o.bot.username}
              </a>
            ) : (
              'Nenhum bot ligado ainda'
            )}
            {' · '}
            {!o.token.saved
              ? 'sem token'
              : !o.token.readable
                ? 'token não abre, cole de novo'
                : o.webhook.connected
                  ? o.webhook.lastUpdateAt
                    ? `conectado, última mensagem ${ago(o.webhook.lastUpdateAt)}`
                    : 'conectado'
                  : o.webhook.mismatch
                    ? 'o Telegram está chamando outro endereço'
                    : 'desconectado'}
          </small>
        </div>
        <div className="tg-bot__actions">
          {o.webhook.connected ? (
            <>
              {o.chats.length > 0 && (
                <Button
                  variant="secondary"
                  icon={<Link2 size={16} />}
                  onClick={() => setLinking(true)}
                  disabled={linking}
                >
                  Ligar meu Telegram
                </Button>
              )}
              <Button
                variant="ghost"
                icon={<Unplug size={16} />}
                loading={busy === 'disconnect'}
                onClick={() => {
                  if (!window.confirm('Desconectar o bot? Os avisos param até conectar de novo.'))
                    return;
                  void act(
                    'disconnect',
                    () => api(`${URL}/disconnect`, { method: 'POST', json: {} }),
                    'Bot desconectado',
                  );
                }}
              >
                Desconectar
              </Button>
            </>
          ) : tokenOk ? (
            <Button
              icon={<PlugZap size={16} />}
              loading={busy === 'connect'}
              disabled={!o.webhook.https}
              onClick={() =>
                void act(
                  'connect',
                  () => api(`${URL}/connect`, { method: 'POST', json: {} }),
                  'Bot conectado',
                )
              }
            >
              Conectar
            </Button>
          ) : (
            <Link className="cm-btn cm-btn--primary" to="/credenciais#cred-telegram">
              Cadastrar o token
            </Link>
          )}
        </div>
      </section>

      <KeyInUse ids={['telegram']} label="Token do bot" empty="não cadastrado" />

      {!o.webhook.https && (
        <Alert tone="warning">
          O Telegram só manda as mensagens para endereço com https. Abra o painel pelo domínio com
          certificado para conectar o bot.
        </Alert>
      )}
      {o.webhook.mismatch && (
        <Alert tone="warning">
          O Telegram está mandando as mensagens deste bot para outro endereço (outro sistema usando
          o mesmo token?). Toque em Desconectar e depois em Conectar para trazer de volta.
        </Alert>
      )}
      {o.webhook.connected && o.webhook.lastError && level === 'warn' && (
        <Alert tone="warning">
          O Telegram avisou um erro ao chamar o painel: {o.webhook.lastError}
        </Alert>
      )}
      {!o.agent && (
        <Alert tone="info">
          O agente do servidor não está ligado neste ambiente: o bot mostra o sistema, mas não a VM
          (CPU, memória, disco e serviços).
        </Alert>
      )}

      {/* Ligar meu Telegram */}
      {o.webhook.connected && (linking || o.chats.length === 0) && (
        <Section title="Ligar meu Telegram">
          {linking ? (
            <LinkBox onClose={() => setLinking(false)} />
          ) : (
            <div className="tg-empty">
              <p>
                Nenhum Telegram ligado ainda. Gere um código de uso único: ele abre o bot já ligado
                a você.
              </p>
              <Button icon={<Link2 size={16} />} onClick={() => setLinking(true)}>
                Ligar meu Telegram
              </Button>
            </div>
          )}
        </Section>
      )}

      <div className="tg-grid">
        <div className="tg-col">
          {o.chats.length > 0 && (
            <Section
              title="Quem recebe"
              sub={`${o.chats.length} ${o.chats.length === 1 ? 'conversa' : 'conversas'}`}
            >
              <ul className="tg-chats">
                {o.chats.map((c) => (
                  <ChatRow
                    key={c.id}
                    c={c}
                    topics={o.topics}
                    busy={busy}
                    onPatch={(p) => patchChat(c, p)}
                    onTest={() =>
                      void act(
                        `test-${c.id}`,
                        () => api(`${URL}/chats/${c.id}/test`, { method: 'POST', json: {} }),
                        'Mensagem de teste enviada',
                      )
                    }
                    onRemove={() => {
                      const who = c.name ?? c.username ?? 'esta conversa';
                      if (!window.confirm(`Desligar ${who} do bot? Os avisos param de chegar lá.`))
                        return;
                      void act(
                        `del-${c.id}`,
                        () => api(`${URL}/chats/${c.id}`, { method: 'DELETE' }),
                        'Telegram desligado',
                      );
                    }}
                  />
                ))}
              </ul>
            </Section>
          )}

          <Section title="Avisos e resumo">
            <div className="tg-settings">
              <Toggle
                label="Bot ligado (menu, avisos e resumo)"
                checked={o.settings.enabled}
                disabled={busy === 'settings'}
                onChange={(v) => saveSettings({ enabled: v })}
              />
              <SelectField
                label="Resumo do dia (horário de Brasília)"
                value={o.settings.summaryHour ?? ''}
                disabled={busy === 'settings' || !o.settings.enabled}
                onChange={(e) =>
                  saveSettings({
                    summaryHour: e.target.value === '' ? null : Number(e.target.value),
                  })
                }
              >
                <option value="">Sem resumo</option>
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>
                    {hourLabel(h)}
                  </option>
                ))}
              </SelectField>
              <Button
                variant="secondary"
                icon={<BellRing size={16} />}
                loading={busy === 'summary'}
                disabled={!o.webhook.connected || !o.chats.some((c) => c.summary)}
                onClick={() =>
                  void act('summary', async () => {
                    const r = await api<{ sent: number; total: number }>(`${URL}/summary`, {
                      method: 'POST',
                      json: {},
                    });
                    toast(
                      `Resumo enviado para ${r.sent} de ${r.total}`,
                      r.sent ? 'success' : 'danger',
                    );
                  })
                }
              >
                Mandar o resumo agora
              </Button>
            </div>
            <p className="tg-muted">
              A cada 2 minutos o painel olha a VM, os serviços, os backups, os restaurantes, a
              cobrança, o suporte e a nota fiscal. Problema novo vira aviso na hora; quando resolve,
              chega o “voltou ao normal”. Cada pessoa escolhe os assuntos acima.
              {o.snapshot &&
                ` Agora: ${o.snapshot.bad} ${o.snapshot.bad === 1 ? 'problema' : 'problemas'} e ${o.snapshot.warn} ${o.snapshot.warn === 1 ? 'atenção' : 'atenções'}.`}
            </p>
          </Section>

          <Section
            title="Criar o bot no Telegram"
            actions={
              <Button variant="ghost" size="sm" onClick={() => setShowSteps(!stepsOpen)}>
                {stepsOpen ? 'Esconder' : 'Ver o passo a passo'}
              </Button>
            }
          >
            {stepsOpen && <Steps o={o} />}
          </Section>

          <Section title="Comandos do bot">
            <dl className="tg-commands">
              {o.commands.map((c) => (
                <Fragment key={c.command}>
                  <dt>
                    <code>/{c.command}</code>
                  </dt>
                  <dd>{c.description.replace(/^\S+\s/, '')}</dd>
                </Fragment>
              ))}
            </dl>
            <p className="tg-muted">
              Fora dos comandos, escreva o nome de um restaurante para achar e abrir a ficha dele.
            </p>
          </Section>
        </div>

        <div className="tg-col tg-col--side">
          <BotPreview o={o} />
        </div>
      </div>

      <Section title="Registro do bot" sub="últimas 25 mensagens">
        {o.log.length === 0 ? (
          <p className="tg-muted">Nada ainda.</p>
        ) : (
          <ul className="tg-log">
            {o.log.map((l) => (
              <li key={l.id} data-dir={l.direction}>
                <Dot level={l.ok ? (l.direction === 'in' ? 'info' : 'ok') : 'bad'} />
                <span className="tg-log__kind">
                  {l.direction === 'in' ? 'Recebeu' : 'Mandou'} · {KIND[l.kind] ?? l.kind}
                </span>
                <span className="tg-log__text">
                  {l.error ? `${l.summary} (${l.error})` : l.summary}
                </span>
                <time dateTime={l.at}>{ago(l.at)}</time>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <p className="tg-muted">
        As conversas do WhatsApp do painel saíram do menu e seguem em{' '}
        <Link to="/whatsapp">WhatsApp do painel</Link>.
      </p>
    </div>
  );
}
