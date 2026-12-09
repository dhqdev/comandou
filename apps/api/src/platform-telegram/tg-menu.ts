/**
 * Bot do Telegram do Super Admin: partes puras (sem banco nem rede), testadas em tg-menu.test.ts.
 * Texto em HTML do Telegram (<b>, <i>, <s>, <code>); botões em teclado embutido (inline keyboard).
 * Os textos das leituras vêm do menu do WhatsApp (admin-checks.service.ts), escritos com a
 * formatação do WhatsApp (*negrito*, _itálico_), e passam por `waToHtml`.
 */

/** Limite de uma mensagem do Telegram (4096); sobra folga para o rodapé. */
export const TG_MAX = 3900;

/** Botão do teclado embutido: aperta e volta um `callback_data`, ou abre um link. */
export type TgButton = { text: string; callback_data: string } | { text: string; url: string };
export type TgKeyboard = TgButton[][];
export interface TgScreen {
  text: string;
  keyboard: TgKeyboard;
}

const cb = (text: string, data: string): TgButton => ({ text, callback_data: data });

/* ------------------------------------------------------------------ texto */

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Texto com a formatação do WhatsApp → HTML do Telegram. Escapa tudo antes; marca só vale com
 * espaço (ou começo/fim) do lado de fora, como no WhatsApp: `banco_do_restaurante` fica como está.
 */
export function waToHtml(text: string): string {
  const mark = (s: string, ch: string, tag: string) => {
    const c = ch === '*' ? '\\*' : ch === '~' ? '~' : '_';
    const re = new RegExp(
      `(^|[\\s(>"'])${c}([^${c}\\n]*[^\\s${c}])${c}(?=$|[\\s.,:;!?)<"'])`,
      'gm',
    );
    return s.replace(re, (_, pre: string, body: string) => `${pre}<${tag}>${body}</${tag}>`);
  };
  let out = escapeHtml(text);
  out = mark(out, '*', 'b');
  out = mark(out, '_', 'i');
  out = mark(out, '~', 's');
  return out;
}

/** Corta mensagem longa sem deixar uma marca HTML aberta (corta antes da linha que passa). */
export function clipHtml(html: string, max = TG_MAX): string {
  if (html.length <= max) return html;
  const lines = html.split('\n');
  const keep: string[] = [];
  let n = 0;
  for (const l of lines) {
    if (n + l.length + 1 > max - 40) break;
    keep.push(l);
    n += l.length + 1;
  }
  return `${keep.join('\n')}\n\n<i>(lista cortada)</i>`;
}

/** Barrinha de uso: ▰▰▰▱▱▱▱▱▱▱ (10 partes). */
export function bar(pct: number, size = 10): string {
  const p = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0));
  const full = Math.round((p / 100) * size);
  return '▰'.repeat(full) + '▱'.repeat(size - full);
}

/** Bolinha pela gravidade de um uso (disco, memória). */
export const usageDot = (pct: number, warn = 80, bad = 90) =>
  pct >= bad ? '🔴' : pct >= warn ? '🟡' : '🟢';

/** "14:32" no horário de Brasília (rodapé "atualizado às"). */
export function clock(now = new Date()): string {
  return now.toLocaleTimeString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/* ------------------------------------------------------------------ assuntos dos avisos */

export const TG_TOPICS = [
  { id: 'servidor', label: 'Servidor e serviços', emoji: '🖥️' },
  { id: 'backups', label: 'Backups', emoji: '💾' },
  { id: 'restaurantes', label: 'Restaurantes e sites', emoji: '🏪' },
  { id: 'novos', label: 'Restaurantes novos', emoji: '🎉' },
  { id: 'cobranca', label: 'Cobrança', emoji: '💰' },
  { id: 'suporte', label: 'Suporte e chamados', emoji: '💬' },
  { id: 'fiscal', label: 'Nota fiscal', emoji: '🧾' },
  { id: 'versoes', label: 'Versões novas', emoji: '🚀' },
] as const;
export type TgTopic = (typeof TG_TOPICS)[number]['id'];
export const TOPIC_IDS = TG_TOPICS.map((t) => t.id) as TgTopic[];
export const isTopic = (s: string): s is TgTopic => (TOPIC_IDS as string[]).includes(s);

/** Assunto de um aviso pela chave (as chaves da varredura geral, da VM e da versão). */
export function topicOf(key: string): TgTopic {
  if (key.startsWith('tenant:new:')) return 'novos';
  if (key.startsWith('app:')) return 'versoes';
  if (/^(backup|restore|tbackup):/.test(key)) return 'backups';
  if (/^(health|worker|vm|dbserver|disk):/.test(key)) return 'servidor';
  if (/^(tenant|prov|db|job|move|site|wa|msg):/.test(key)) return 'restaurantes';
  if (key.startsWith('pastdue:')) return 'cobranca';
  if (/^(support|ticket):/.test(key)) return 'suporte';
  if (/^(sefaz|fiscal)/.test(key)) return 'fiscal';
  return 'servidor';
}

/* ------------------------------------------------------------------ botões (callback_data) */

/**
 * O que cada botão manda de volta (até 64 bytes). `v:<tela>` abre uma tela, `t:<id>` um
 * restaurante, `t:<id>:<opção>` uma leitura dele, `ask:`/`ok:` pedem e confirmam uma ação,
 * `tg:` liga e desliga avisos, `pg:<n>` pagina a lista de restaurantes.
 */
export type Route =
  | { kind: 'home' }
  | { kind: 'view'; view: View }
  | { kind: 'tenants'; page: number }
  | { kind: 'tenant'; id: string; opt: TenantOpt | null }
  | { kind: 'ask'; action: Action; id: string | null }
  | { kind: 'ok'; action: Action; id: string | null }
  | { kind: 'toggle'; what: 'alerts' | 'summary' | TgTopic }
  | { kind: 'search' };

export const VIEWS = [
  'sum',
  'issues',
  'vm',
  'svc',
  'health',
  'backups',
  'servers',
  'new',
  'billing',
  'alerts',
  'help',
] as const;
export type View = (typeof VIEWS)[number];
export const TENANT_OPTS = ['ov', 'mov', 'scan', 'team', 'hist', 'db'] as const;
export type TenantOpt = (typeof TENANT_OPTS)[number];
export const ACTIONS = ['backup', 'restore', 'cache'] as const;
export type Action = (typeof ACTIONS)[number];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Lê o `callback_data` de um botão. Qualquer coisa fora do formato vira null (ignorado). */
export function parseRoute(data: string | undefined | null): Route | null {
  if (!data || data.length > 64) return null;
  if (data === 'm') return { kind: 'home' };
  if (data === 's') return { kind: 'search' };
  const [a, b, c] = data.split(':');
  if (a === 'v' && (VIEWS as readonly string[]).includes(b))
    return { kind: 'view', view: b as View };
  if (a === 'pg' && /^\d{1,3}$/.test(b ?? '')) return { kind: 'tenants', page: Number(b) };
  if (a === 't' && UUID.test(b ?? '')) {
    if (c === undefined) return { kind: 'tenant', id: b, opt: null };
    if ((TENANT_OPTS as readonly string[]).includes(c))
      return { kind: 'tenant', id: b, opt: c as TenantOpt };
    return null;
  }
  if ((a === 'ask' || a === 'ok') && (ACTIONS as readonly string[]).includes(b)) {
    const action = b as Action;
    if (action === 'cache') {
      if (!UUID.test(c ?? '')) return null;
      return { kind: a, action, id: c };
    }
    return c === undefined ? { kind: a, action, id: null } : null;
  }
  if (a === 'tg' && (b === 'alerts' || b === 'summary' || isTopic(b ?? '')))
    return { kind: 'toggle', what: b as 'alerts' | 'summary' | TgTopic };
  return null;
}

/* ------------------------------------------------------------------ teclados */

const HOME = cb('🏠 Menu', 'm');
const refresh = (data: string) => cb('🔄 Atualizar', data);

/** Menu principal: um botão por assunto, dois por linha. */
export function mainKeyboard(): TgKeyboard {
  return [
    [cb('📊 Resumo geral', 'v:sum'), cb('🚨 Problemas agora', 'v:issues')],
    [cb('🖥️ Servidor (VM)', 'v:vm'), cb('🐳 Serviços', 'v:svc')],
    [cb('🩺 Saúde do sistema', 'v:health'), cb('🗄️ Bancos', 'v:servers')],
    [cb('🏪 Restaurantes', 'pg:0'), cb('🔎 Buscar', 's')],
    [cb('💾 Backups', 'v:backups'), cb('🎉 Novos e testes', 'v:new')],
    [cb('💰 Cobrança', 'v:billing'), cb('🔔 Meus avisos', 'v:alerts')],
    [cb('❓ Ajuda', 'v:help')],
  ];
}

/** Rodapé de uma tela de leitura: atualizar e voltar ao menu (mais botões próprios em cima). */
export function viewKeyboard(view: View): TgKeyboard {
  const extra: TgKeyboard = {
    sum: [[cb('🚨 Problemas agora', 'v:issues'), cb('🖥️ Servidor', 'v:vm')]],
    issues: [[cb('🖥️ Servidor', 'v:vm'), cb('💾 Backups', 'v:backups')]],
    vm: [[cb('🐳 Serviços', 'v:svc'), cb('🩺 Saúde do sistema', 'v:health')]],
    svc: [[cb('🖥️ Voltar à VM', 'v:vm')]],
    health: [[cb('🖥️ Servidor', 'v:vm'), cb('🐳 Serviços', 'v:svc')]],
    backups: [
      [cb('💾 Fazer backup agora', 'ask:backup'), cb('🧪 Testar restauração', 'ask:restore')],
    ],
    servers: [],
    new: [[cb('🏪 Restaurantes', 'pg:0')]],
    billing: [],
    alerts: [],
    help: [],
  }[view];
  return [...extra, [refresh(`v:${view}`), HOME]];
}

/** Ícone da situação de um restaurante na lista. */
export const tenantDot = (status: string) =>
  status === 'provisioned'
    ? '🟢'
    : status === 'suspended'
      ? '⏸️'
      : status === 'failed'
        ? '🔴'
        : '🟡';

export const PAGE_SIZE = 8;

/** Lista de restaurantes em botões (um por linha) com setas de página. */
export function tenantsKeyboard(
  list: { id: string; name: string; status: string }[],
  page: number,
  hasMore: boolean,
): TgKeyboard {
  const rows: TgKeyboard = list.map((t) => [
    cb(`${tenantDot(t.status)} ${t.name}`.slice(0, 60), `t:${t.id}`),
  ]);
  const nav: TgButton[] = [];
  if (page > 0) nav.push(cb('◀️ Anteriores', `pg:${page - 1}`));
  if (hasMore) nav.push(cb('Próximos ▶️', `pg:${page + 1}`));
  if (nav.length) rows.push(nav);
  rows.push([cb('🔎 Buscar', 's'), HOME]);
  return rows;
}

/** Botões de um restaurante. `panelUrl`: link para abrir no painel (só com https). */
export function tenantKeyboard(
  id: string,
  panelUrl: string | null,
  opt: TenantOpt | null,
): TgKeyboard {
  const rows: TgKeyboard = [
    [cb('📋 Visão geral', `t:${id}:ov`), cb('📈 Movimento 30 dias', `t:${id}:mov`)],
    [cb('🔍 Varredura', `t:${id}:scan`), cb('👥 Equipe', `t:${id}:team`)],
    [cb('📜 Histórico', `t:${id}:hist`), cb('🗄️ Banco e backup', `t:${id}:db`)],
    [cb('🧹 Limpar cache', `ask:cache:${id}`)],
  ];
  if (panelUrl) rows.push([{ text: '🌐 Abrir no painel', url: panelUrl }]);
  rows.push([
    opt ? cb('🔄 Atualizar', `t:${id}:${opt}`) : cb('🔄 Atualizar', `t:${id}`),
    cb('⬅️ Restaurantes', 'pg:0'),
    HOME,
  ]);
  return rows;
}

export const CONFIRM_TEXT: Record<Action, string> = {
  backup:
    '💾 <b>Fazer um backup agora?</b>\n\nO serviço de backup copia o banco central para o destino configurado. Começa em até 1 minuto.',
  restore:
    '🧪 <b>Rodar o teste de restauração?</b>\n\nRestaura o último backup num banco à parte e confere se está tudo lá. Não mexe no sistema no ar.',
  cache:
    '🧹 <b>Limpar o cache deste restaurante?</b>\n\nTodas as telas abertas dele recarregam do servidor.',
};

export function confirmKeyboard(action: Action, id: string | null): TgKeyboard {
  const tail = id ? `:${id}` : '';
  const back = action === 'cache' && id ? `t:${id}` : 'v:backups';
  return [[cb('✅ Sim, pode fazer', `ok:${action}${tail}`), cb('❌ Cancelar', back)]];
}

/** Tela "Meus avisos": liga e desliga avisos, resumo e cada assunto. */
export function alertsScreen(c: {
  alerts: boolean;
  summary: boolean;
  topics: string[];
  summaryHour: number | null;
}): TgScreen {
  const on = new Set(c.topics);
  const text = [
    '🔔 <b>Meus avisos neste Telegram</b>',
    '',
    `Avisos automáticos: ${c.alerts ? '✅ ligados' : '⚪ desligados'}`,
    `Resumo do dia: ${c.summary ? '✅ ligado' : '⚪ desligado'}${c.summaryHour != null ? ` (às ${c.summaryHour}h)` : ' (horário desligado no painel)'}`,
    '',
    '<i>Toque num assunto para ligar ou desligar. Problema que some manda um "voltou ao normal".</i>',
  ].join('\n');
  const topics = TG_TOPICS.map((t) =>
    cb(`${on.has(t.id) ? '✅' : '⬜'} ${t.emoji} ${t.label}`, `tg:${t.id}`),
  );
  const pairs: TgKeyboard = [];
  for (let i = 0; i < topics.length; i += 2) pairs.push(topics.slice(i, i + 2));
  return {
    text,
    keyboard: [
      [
        cb(c.alerts ? '🔔 Avisos: ligados' : '🔕 Avisos: desligados', 'tg:alerts'),
        cb(c.summary ? '☀️ Resumo: ligado' : '🌙 Resumo: desligado', 'tg:summary'),
      ],
      ...pairs,
      [HOME],
    ],
  };
}

/* ------------------------------------------------------------------ telas fixas */

export function mainText(name: string, status: string | null): string {
  const first = escapeHtml(name.split(' ')[0] || name);
  return [
    '🐼 <b>Comandou · Super Admin</b>',
    `Olá, ${first}! 👋`,
    ...(status ? ['', status] : []),
    '',
    'O que você quer ver? Toque num botão ou escreva o nome de um restaurante.',
  ].join('\n');
}

export const HELP_TEXT = [
  '❓ <b>Como usar</b>',
  '',
  '• Toque nos botões: cada um é uma parte do sistema.',
  '• Escreva o <b>nome</b> (ou parte) de um restaurante para abrir direto.',
  '• 🔄 <b>Atualizar</b> lê de novo na hora.',
  '• O que muda algo (backup agora, limpar cache) pede confirmação.',
  '',
  '<b>Comandos</b>',
  '/menu · menu principal',
  '/status · resumo geral',
  '/vm · servidor (CPU, memória, disco)',
  '/servicos · serviços do Docker',
  '/problemas · varredura geral',
  '/backups · backups do banco central',
  '/restaurantes · lista de restaurantes',
  '/avisos · ligar e desligar avisos',
  '',
  'Os avisos chegam sozinhos: VM com disco ou memória no limite, serviço parado, backup que falhou, site fora do ar, restaurante novo, chamado novo, versão nova no ar e o resumo do dia.',
].join('\n');

/** Comandos que aparecem no menu "/" do Telegram (setMyCommands). */
export const BOT_COMMANDS = [
  { command: 'menu', description: '🏠 Menu principal' },
  { command: 'status', description: '📊 Resumo geral do sistema' },
  { command: 'vm', description: '🖥️ Servidor: CPU, memória e disco' },
  { command: 'servicos', description: '🐳 Serviços do Docker' },
  { command: 'problemas', description: '🚨 Problemas agora' },
  { command: 'backups', description: '💾 Backups' },
  { command: 'restaurantes', description: '🏪 Restaurantes' },
  { command: 'avisos', description: '🔔 Meus avisos' },
  { command: 'ajuda', description: '❓ Como usar' },
] as const;

/** Comando digitado (/vm, /vm@MeuBot) → rota. Texto que não é comando: null. */
export function commandRoute(text: string): Route | null {
  const m = /^\/([a-z_]+)(?:@\w+)?(?:\s|$)/i.exec(text.trim());
  if (!m) return null;
  const c = m[1].toLowerCase();
  const view = (v: View): Route => ({ kind: 'view', view: v });
  switch (c) {
    case 'start':
    case 'menu':
      return { kind: 'home' };
    case 'status':
    case 'resumo':
      return view('sum');
    case 'vm':
    case 'servidor':
      return view('vm');
    case 'servicos':
      return view('svc');
    case 'saude':
      return view('health');
    case 'problemas':
      return view('issues');
    case 'backups':
      return view('backups');
    case 'bancos':
      return view('servers');
    case 'cobranca':
      return view('billing');
    case 'novos':
      return view('new');
    case 'restaurantes':
      return { kind: 'tenants', page: 0 };
    case 'avisos':
      return view('alerts');
    case 'ajuda':
    case 'help':
      return view('help');
    default:
      return null;
  }
}

/** Parâmetro do /start (código de ligar a conversa). */
export function startCode(text: string): string | null {
  const m = /^\/start(?:@\w+)?\s+([A-Za-z0-9]{8,32})\s*$/.exec(text.trim());
  return m ? m[1] : null;
}

/** Primeira linha sem HTML, para o registro do painel. */
export function logLine(html: string, max = 160): string {
  const plain = html
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .split('\n')
    .find((l) => l.trim())
    ?.trim();
  const t = plain ?? '';
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}
