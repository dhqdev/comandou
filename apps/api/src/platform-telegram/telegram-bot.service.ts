import { Inject, Injectable, Logger } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { ENV, type Env } from '../config/env';
import { adminUrlOf } from '../mail/templates/urls';
import { PlatformBackupService } from '../platform/platform-backup.service';
import { PlatformCacheService } from '../platform/platform-cache.service';
import { PlatformDb, platformAudit } from '../platform/platform-db.service';
import type { Actor } from '../platform/platform.service';
import { PlatformWaChecks } from '../platform-whatsapp/admin-checks.service';
import { TelegramAlerts } from './telegram-alerts.service';
import { TelegramClient } from './telegram.client';
import { TelegramSender } from './telegram-sender.service';
import { TelegramVm } from './telegram-vm.service';
import {
  Action,
  alertsScreen,
  clock,
  commandRoute,
  CONFIRM_TEXT,
  confirmKeyboard,
  escapeHtml,
  HELP_TEXT,
  mainKeyboard,
  mainText,
  PAGE_SIZE,
  parseRoute,
  Route,
  startCode,
  TenantOpt,
  tenantDot,
  tenantKeyboard,
  tenantsKeyboard,
  TgScreen,
  View,
  viewKeyboard,
  waToHtml,
} from './tg-menu';

/** Partes de uma atualização do Telegram que o bot usa (o resto é ignorado). */
export interface TgUpdate {
  update_id: number;
  message?: {
    message_id: number;
    chat: { id: number; type: string };
    from?: { id: number; first_name?: string; last_name?: string; username?: string };
    text?: string;
  };
  callback_query?: {
    id: string;
    from: { id: number };
    data?: string;
    message?: { message_id: number; chat: { id: number; type: string } };
  };
}

/** Conversa ligada a um Super Admin ativo. */
export interface TgChat {
  id: string;
  chatId: string;
  adminId: string;
  adminName: string;
  adminEmail: string;
  name: string | null;
  username: string | null;
  alerts: boolean;
  summary: boolean;
  topics: string[];
}

export const CHAT_COLS = `c.id, c.chat_id::text AS "chatId", c.admin_id AS "adminId", a.name AS "adminName",
  a.email::text AS "adminEmail", c.name, c.username, c.alerts, c.summary, c.topics`;

const TENANT_STATUS: Record<string, string> = {
  provisioned: 'no ar',
  suspended: 'suspenso',
  failed: 'falhou ao criar',
  provisioning: 'sendo criado',
  requested: 'pedido',
  recovering: 'recuperando',
  moving: 'mudando de banco',
  deleting: 'sendo excluído',
  migrated: 'foi para outro servidor',
};

const VIEW_TITLE: Record<View, string> = {
  sum: '📊 Resumo geral',
  issues: '🚨 Problemas agora',
  vm: '🖥️ Servidor (VM)',
  svc: '🐳 Serviços',
  health: '🩺 Saúde do sistema',
  backups: '💾 Backups',
  servers: '🗄️ Bancos e servidores',
  new: '🎉 Novos e testes',
  billing: '💰 Cobrança',
  alerts: '🔔 Meus avisos',
  help: '❓ Ajuda',
};

/**
 * O bot do Telegram do Super Admin: menu em botões, uma tela por parte do sistema, busca de
 * restaurante pelo nome e as ações que pedem confirmação (backup agora, teste de restauração,
 * limpar o cache de um restaurante). Só responde às conversas ligadas a um Super Admin ativo pelo
 * código de uso único do painel; qualquer outra pessoa recebe só a frase de que o bot é privado.
 */
@Injectable()
export class TelegramBot {
  private readonly logger = new Logger('TelegramBot');

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly pdb: PlatformDb,
    private readonly tg: TelegramClient,
    private readonly out: TelegramSender,
    private readonly checks: PlatformWaChecks,
    private readonly vm: TelegramVm,
    private readonly alerts: TelegramAlerts,
    private readonly backup: PlatformBackupService,
    private readonly cache: PlatformCacheService,
  ) {}

  async chatOf(chatId: number | string): Promise<TgChat | null> {
    const [c] = await this.pdb.query<TgChat>(
      `SELECT ${CHAT_COLS} FROM platform_tg_chats c
         JOIN platform_admins a ON a.id = c.admin_id AND a.disabled_at IS NULL
        WHERE c.chat_id = $1`,
      [String(chatId)],
    );
    return c ?? null;
  }

  private async enabled() {
    const [s] = await this.pdb.query<{ enabled: boolean }>(
      `SELECT enabled FROM platform_tg_settings WHERE id`,
    );
    return !!s?.enabled;
  }

  /** Uma atualização do webhook (já reservada: chega aqui uma vez só). */
  async handle(u: TgUpdate) {
    try {
      if (u.callback_query) await this.onButton(u.callback_query);
      else if (u.message?.text && u.message.chat.type === 'private') await this.onText(u.message);
    } catch (e) {
      this.logger.warn(`atualização ${u.update_id}: ${(e as Error).message}`);
    }
  }

  /* ------------------------------------------------------------------ mensagens */

  private async onText(m: NonNullable<TgUpdate['message']>) {
    const chatId = m.chat.id;
    const text = m.text!.trim().slice(0, 200);
    const code = startCode(text);
    if (code) return this.link(m, code);
    const chat = await this.chatOf(chatId);
    if (!chat) {
      // Só o /start de quem não está ligado ganha resposta (o resto é ignorado).
      if (/^\/start\b/.test(text))
        await this.out.send(
          chatId,
          '🔒 <b>Este bot é do painel do Comandou.</b>\n\nPara usar, entre no Super Admin › Telegram e toque em <b>Ligar meu Telegram</b>.',
          undefined,
          'privado',
        );
      return;
    }
    await this.seen(chat);
    await this.out.log(
      chatId,
      'in',
      'mensagem',
      text.startsWith('/') ? text.split(/\s/)[0] : 'busca',
    );
    if (!(await this.enabled())) {
      await this.out.send(chatId, '⏸️ O bot está pausado no painel (Super Admin › Telegram).');
      return;
    }
    void this.tg.typing(chatId).catch(() => 0);
    const route = commandRoute(text);
    let screen: TgScreen;
    try {
      screen = route
        ? await this.screen(chat, route)
        : text.startsWith('/')
          ? { text: 'Não conheço esse comando. Veja os botões 👇', keyboard: mainKeyboard() }
          : await this.search(text);
    } catch (e) {
      screen = this.failed(e);
    }
    await this.out.send(chatId, screen.text, screen.keyboard);
  }

  /** /start <código>: liga esta conversa ao Super Admin que gerou o código. */
  private async link(m: NonNullable<TgUpdate['message']>, code: string) {
    const from = m.from;
    const name =
      [from?.first_name, from?.last_name].filter(Boolean).join(' ').slice(0, 128) || null;
    const linked = await this.pdb.tx(async (c) => {
      const [k] = (
        await c.query<{ adminId: string }>(
          `UPDATE platform_tg_link_codes SET used_at = now()
            WHERE code = $1 AND used_at IS NULL AND expires_at > now()
              AND admin_id IN (SELECT id FROM platform_admins WHERE disabled_at IS NULL)
            RETURNING admin_id AS "adminId"`,
          [code],
        )
      ).rows;
      if (!k) return null;
      const [row] = (
        await c.query<{ id: string }>(
          `INSERT INTO platform_tg_chats (chat_id, admin_id, name, username, last_seen_at)
           VALUES ($1, $2, $3, $4, now())
           ON CONFLICT (chat_id) DO UPDATE SET admin_id = EXCLUDED.admin_id, name = EXCLUDED.name,
             username = EXCLUDED.username, last_seen_at = now()
           RETURNING id`,
          [String(m.chat.id), k.adminId, name, from?.username?.slice(0, 64) ?? null],
        )
      ).rows;
      await platformAudit(c, {
        adminId: k.adminId,
        action: 'telegram.chat_linked',
        entity: 'telegram',
        entityId: row.id,
        data: { name, username: from?.username ?? null },
      });
      return row.id;
    });
    if (!linked) {
      await this.out.send(
        m.chat.id,
        '⌛ <b>Esse código não vale mais.</b>\n\nGere outro no Super Admin › Telegram (cada código vale 15 minutos e uma vez só).',
        undefined,
        'privado',
      );
      return;
    }
    const chat = await this.chatOf(m.chat.id);
    if (!chat) return;
    await this.out.log(m.chat.id, 'in', 'ligou', `Conversa ligada a ${chat.adminName}`);
    await this.out.send(
      m.chat.id,
      `🎉 <b>Pronto, Telegram ligado!</b>\n\nA partir de agora os avisos do Comandou chegam aqui: servidor, serviços, backups, sites, restaurantes novos, suporte e o resumo do dia.`,
      undefined,
      'ligou',
    );
    const home = await this.screen(chat, { kind: 'home' });
    await this.out.send(m.chat.id, home.text, home.keyboard);
  }

  private async seen(chat: TgChat) {
    await this.pdb
      .query(`UPDATE platform_tg_chats SET last_seen_at = now() WHERE id = $1`, [chat.id])
      .catch(() => 0);
  }

  /* ------------------------------------------------------------------ botões */

  private async onButton(q: NonNullable<TgUpdate['callback_query']>) {
    const chatId = q.message?.chat.id ?? q.from.id;
    const chat = await this.chatOf(chatId);
    const route = parseRoute(q.data);
    if (!chat || !route) {
      await this.tg.answer(q.id, chat ? 'Botão antigo: abra o /menu' : 'Sem acesso').catch(() => 0);
      return;
    }
    await this.seen(chat);
    if (!(await this.enabled())) {
      await this.tg.answer(q.id, 'O bot está pausado no painel').catch(() => 0);
      return;
    }
    if (route.kind === 'toggle') {
      const r = await this.toggle(chat, route.what);
      await this.tg.answer(q.id, r.toast).catch(() => 0);
      await this.out.show(chatId, q.message?.message_id ?? null, r.screen.text, r.screen.keyboard);
      return;
    }
    // Responde logo (o relógio do botão para) e depois troca a tela.
    await this.tg.answer(q.id, route.kind === 'ok' ? '⏳ Fazendo…' : undefined).catch(() => 0);
    await this.out.log(chatId, 'in', 'botão', q.data ?? '');
    let screen: TgScreen;
    try {
      screen = await this.screen(chat, route);
    } catch (e) {
      screen = this.failed(e);
    }
    await this.out.show(chatId, q.message?.message_id ?? null, screen.text, screen.keyboard);
  }

  private failed(e: unknown): TgScreen {
    const msg = escapeHtml((e as Error).message.slice(0, 200));
    return {
      text: `🔴 Não consegui ler isso agora: ${msg}`,
      keyboard: [[{ text: '🏠 Menu', callback_data: 'm' }]],
    };
  }

  /* ------------------------------------------------------------------ telas */

  private stamp(title: string, body: string) {
    return `<b>${title}</b>\n\n${body}\n\n<i>🕒 atualizado às ${clock()}</i>`;
  }

  /** Corpo do texto do WhatsApp sem o título (o Telegram tem o próprio) e sem as opções numeradas. */
  private body(wa: string) {
    const lines = wa.split('\n');
    if (/^\*[^*]+\*$/.test(lines[0] ?? '')) lines.shift();
    while (lines[0] === '') lines.shift();
    return waToHtml(
      lines
        .join('\n')
        .replace(/\n\n1\. Fazer backup agora[\s\S]*$/, '')
        .replace(/ \(opção \d para ver\)/g, ''),
    );
  }

  async screen(chat: TgChat, route: Route): Promise<TgScreen> {
    switch (route.kind) {
      case 'home':
        return this.home(chat);
      case 'search':
        return {
          text: '🔎 <b>Buscar restaurante</b>\n\nEscreva aqui na conversa o nome (ou parte dele), a cidade ou o endereço do restaurante.',
          keyboard: [
            [
              { text: '🏪 Ver a lista', callback_data: 'pg:0' },
              { text: '🏠 Menu', callback_data: 'm' },
            ],
          ],
        };
      case 'view':
        return this.view(chat, route.view);
      case 'tenants':
        return this.tenants(route.page);
      case 'tenant':
        return this.tenant(route.id, route.opt);
      case 'ask':
        return this.ask(route.action, route.id);
      case 'ok':
        return this.run(chat, route.action, route.id);
      case 'toggle':
        return (await this.toggle(chat, route.what)).screen;
    }
  }

  private async home(chat: TgChat): Promise<TgScreen> {
    const snap = this.alerts.snapshot();
    const vm = await this.vm.line().catch(() => null);
    const status = [
      snap
        ? !snap.bad && !snap.warn
          ? '✅ <b>Tudo certo agora</b>'
          : [
              snap.bad ? `🔴 <b>${snap.bad} ${snap.bad === 1 ? 'problema' : 'problemas'}</b>` : '',
              snap.warn
                ? `⚠️ ${snap.warn} ${snap.warn === 1 ? 'ponto de atenção' : 'pontos de atenção'}`
                : '',
            ]
              .filter(Boolean)
              .join(' · ')
        : null,
      vm,
    ]
      .filter(Boolean)
      .join('\n');
    return { text: mainText(chat.adminName, status || null), keyboard: mainKeyboard() };
  }

  private async view(chat: TgChat, v: View): Promise<TgScreen> {
    const kb = viewKeyboard(v);
    const t = VIEW_TITLE[v];
    switch (v) {
      case 'sum': {
        const [s, vm] = await Promise.all([
          this.checks.summary(),
          this.vm.line().catch(() => null),
        ]);
        return { text: this.stamp(t, `${this.body(s)}${vm ? `\n\n${vm}` : ''}`), keyboard: kb };
      }
      case 'issues': {
        const [list, vm] = await Promise.all([
          this.checks.issues(),
          this.vm.findings().catch(() => []),
        ]);
        const all = [...vm, ...list.filter((i) => i.key !== 'ok' || !vm.length)];
        const icon = { ok: '✅', bad: '🔴', warn: '⚠️', info: 'ℹ️' } as const;
        const order = ['bad', 'warn', 'info', 'ok'];
        const bad = all.filter((i) => i.level === 'bad').length;
        const warn = all.filter((i) => i.level === 'warn').length;
        const head =
          !bad && !warn
            ? '✅ <b>Tudo certo</b>'
            : [
                bad && `🔴 <b>${bad}</b> ${bad === 1 ? 'problema' : 'problemas'}`,
                warn && `⚠️ <b>${warn}</b> ${warn === 1 ? 'atenção' : 'atenções'}`,
              ]
                .filter(Boolean)
                .join(' · ');
        const lines = [...all]
          .sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level))
          .map((i) => `${icon[i.level]} ${waToHtml(i.text)}`);
        return { text: this.stamp(t, `${head}\n\n${lines.join('\n')}`), keyboard: kb };
      }
      case 'vm':
        return {
          text: `${await this.vm.text()}\n\n<i>🕒 atualizado às ${clock()}</i>`,
          keyboard: kb,
        };
      case 'svc':
        return {
          text: `${await this.vm.services()}\n\n<i>🕒 atualizado às ${clock()}</i>`,
          keyboard: kb,
        };
      case 'health':
        return { text: this.stamp(t, this.body(await this.checks.health())), keyboard: kb };
      case 'backups':
        return { text: this.stamp(t, this.body(await this.checks.backups())), keyboard: kb };
      case 'servers':
        return { text: this.stamp(t, this.body(await this.checks.servers())), keyboard: kb };
      case 'new':
        return { text: this.stamp(t, waToHtml(await this.checks.newcomers())), keyboard: kb };
      case 'billing':
        return { text: this.stamp(t, this.body(await this.checks.billing())), keyboard: kb };
      case 'alerts':
        return alertsScreen({ ...chat, summaryHour: await this.summaryHour() });
      case 'help':
        return { text: HELP_TEXT, keyboard: kb };
    }
  }

  private async summaryHour() {
    const [s] = await this.pdb.query<{ h: number | null }>(
      `SELECT summary_hour AS h FROM platform_tg_settings WHERE id`,
    );
    return s?.h ?? null;
  }

  private async tenants(page: number): Promise<TgScreen> {
    const all = await this.checks.findTenants(null, 50);
    const p = Math.min(page, Math.max(0, Math.ceil(all.length / PAGE_SIZE) - 1));
    const list = all.slice(p * PAGE_SIZE, (p + 1) * PAGE_SIZE);
    const pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
    return {
      text: all.length
        ? `🏪 <b>Restaurantes</b> · página ${p + 1} de ${pages}\n\n🟢 no ar · 🟡 em andamento · ⏸️ suspenso · 🔴 falhou\n\nToque num restaurante ou escreva o nome dele.`
        : '🏪 <b>Restaurantes</b>\n\nNenhum restaurante ainda.',
      keyboard: tenantsKeyboard(list, p, all.length > (p + 1) * PAGE_SIZE),
    };
  }

  async search(q: string): Promise<TgScreen> {
    if (q.length < 2)
      return {
        text: 'Escreva pelo menos 2 letras do nome do restaurante.',
        keyboard: mainKeyboard(),
      };
    const list = await this.checks.findTenants(q, PAGE_SIZE);
    if (list.length === 1) return this.tenant(list[0].id, null);
    return {
      text: list.length
        ? `🔎 <b>Restaurantes com “${escapeHtml(q.slice(0, 40))}”</b>\n\nToque para abrir.`
        : `🔎 Nada com “${escapeHtml(q.slice(0, 40))}”. Tente outra parte do nome.`,
      keyboard: tenantsKeyboard(list, 0, false),
    };
  }

  private panelUrl(id: string) {
    const base = adminUrlOf(this.env);
    return base.startsWith('https://') ? `${base}/restaurantes/${id}` : null;
  }

  private async tenant(id: string, opt: TenantOpt | null): Promise<TgScreen> {
    const t = await this.checks.tenantHead(id);
    if (!t)
      return {
        text: 'Esse restaurante não existe mais.',
        keyboard: [
          [
            { text: '🏪 Restaurantes', callback_data: 'pg:0' },
            { text: '🏠 Menu', callback_data: 'm' },
          ],
        ],
      };
    const head = `🏪 <b>${escapeHtml(t.name)}</b> <code>${escapeHtml(t.slug)}</code>\n${tenantDot(t.status)} ${TENANT_STATUS[t.status] ?? escapeHtml(t.status)}`;
    const kb = tenantKeyboard(id, this.panelUrl(id), opt);
    if (!opt) return { text: `${head}\n\nO que você quer ver?`, keyboard: kb };
    const read: Record<TenantOpt, () => Promise<string>> = {
      ov: () => this.checks.tenantOverview(id),
      mov: () => this.checks.tenantMovement(id),
      scan: async () => (await this.checks.tenantScan(id)).text,
      team: () => this.checks.tenantTeam(id),
      hist: () => this.checks.tenantHistory(id),
      db: () => this.checks.tenantDatabase(id),
    };
    const body = this.body(await read[opt]());
    return { text: `${head}\n\n${body}\n\n<i>🕒 atualizado às ${clock()}</i>`, keyboard: kb };
  }

  private async ask(action: Action, id: string | null): Promise<TgScreen> {
    let text = CONFIRM_TEXT[action];
    if (action === 'cache' && id) {
      const t = await this.checks.tenantHead(id);
      if (t) text = text.replace('deste restaurante', `de <b>${escapeHtml(t.name)}</b>`);
    }
    return { text, keyboard: confirmKeyboard(action, id) };
  }

  /** Ação confirmada. Entra no histórico do painel no nome do Super Admin dono da conversa. */
  private async run(chat: TgChat, action: Action, id: string | null): Promise<TgScreen> {
    const actor: Actor = {
      admin: { id: chat.adminId, email: chat.adminEmail, name: chat.adminName, sessionId: '' },
    };
    const note = (c: PoolClient) =>
      platformAudit(c, {
        adminId: chat.adminId,
        action: 'telegram.menu_action',
        entity: 'telegram',
        entityId: chat.id,
        tenantId: action === 'cache' ? id : null,
        data: { action },
      });
    try {
      if (action === 'backup' || action === 'restore') {
        await this.backup.request(action === 'backup' ? 'backup' : 'restore_test', actor);
        await this.pdb.tx(note);
        return {
          text:
            action === 'backup'
              ? '⏳ <b>Backup pedido.</b>\n\nO serviço de backup começa em até 1 minuto. Se falhar, aviso aqui.'
              : '⏳ <b>Teste de restauração pedido.</b>\n\nSe falhar, aviso aqui.',
          keyboard: viewKeyboard('backups').slice(-1),
        };
      }
      if (!id) return { text: 'Escolha um restaurante antes.', keyboard: mainKeyboard() };
      const r = await this.cache.clear(id, actor);
      await this.pdb.tx(note);
      return {
        text: `✅ <b>Cache limpo.</b>\n\n${r.screens} tela(s) aberta(s) recarregaram; as fechadas limpam quando abrirem.`,
        keyboard: tenantKeyboard(id, this.panelUrl(id), null),
      };
    } catch (e) {
      return this.failed(e);
    }
  }

  private async toggle(
    chat: TgChat,
    what: 'alerts' | 'summary' | string,
  ): Promise<{ screen: TgScreen; toast: string }> {
    let toast: string;
    if (what === 'alerts' || what === 'summary') {
      const [r] = await this.pdb.query<{ v: boolean }>(
        `UPDATE platform_tg_chats SET ${what} = NOT ${what} WHERE id = $1 RETURNING ${what} AS v`,
        [chat.id],
      );
      chat[what] = r.v;
      toast = `${what === 'alerts' ? 'Avisos' : 'Resumo do dia'} ${r.v ? 'ligado(s) ✅' : 'desligado(s)'}`;
    } else {
      const [r] = await this.pdb.query<{ topics: string[] }>(
        `UPDATE platform_tg_chats
            SET topics = CASE WHEN $2 = ANY(topics) THEN array_remove(topics, $2)
                              ELSE array_append(topics, $2) END
          WHERE id = $1 RETURNING topics`,
        [chat.id, what],
      );
      chat.topics = r.topics;
      toast = r.topics.includes(what) ? 'Assunto ligado ✅' : 'Assunto desligado';
    }
    return { screen: alertsScreen({ ...chat, summaryHour: await this.summaryHour() }), toast };
  }
}
