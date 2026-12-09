import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { isUf, type Uf } from '@comandou/shared/sefaz';
import { chatFallbacks } from '../../chat/ai-models';
import { OpenRouterClient } from '../../chat/openrouter';
import { ENV, type Env } from '../../config/env';
import { type KeyRow, recordSystemUsage, systemKey } from '../ai-keys';
import { PlatformDb } from '../platform-db.service';
import { PlatformFiscalPanelService } from '../platform-fiscal-panel.service';
import type { Actor } from '../platform.service';
import {
  ASK_PER_HOUR,
  HISTORY_TURNS,
  QUESTION_MAX,
  type AskSnapshot,
  chatMessages,
  chatTitle,
  cleanCitations,
  plainAnswer,
  maskPersonal,
  needsWeb,
  readAnswer,
  snapshotText,
  ufsIn,
} from './ask';
import { FiscalDailyService } from './fiscal-daily.service';
import { askPrompt } from './prompts';

/** Quantas respostas da pesquisa na internet a IA lê numa pergunta sobre norma. */
const WEB_RESULTS = 3;
/** Estados com restaurante que entram nas regras do retrato (além dos citados na pergunta). */
const RULES_UFS_MAX = 6;

interface QuestionRow {
  id: string;
  chat_id: string | null;
  question: string;
  answer: string | null;
  citations: string[];
  web: boolean;
  error: string | null;
  created_at: Date;
}

interface ChatRow {
  id: string;
  title: string;
  updated_at: Date;
  count: number;
}

const chatView = (r: ChatRow) => ({
  id: r.id,
  title: r.title,
  at: r.updated_at.toISOString(),
  count: r.count,
});

/** Conversas que a lista mostra (as mais recentes). */
const CHATS_LISTED = 40;
/** Mensagens de uma conversa que a tela abre (as últimas). */
const MESSAGES_SHOWN = 100;

const QUESTION_COLS = 'id, chat_id, question, answer, citations, web, error, created_at';

const view = (r: QuestionRow) => ({
  id: r.id,
  chatId: r.chat_id,
  question: r.question,
  // As perguntas antigas foram gravadas antes da limpeza (0.380).
  answer: r.answer && plainAnswer(r.answer),
  citations: r.citations,
  web: r.web,
  error: r.error,
  at: r.created_at.toISOString(),
});

/**
 * Super Admin › Emissor fiscal › Pergunte à IA: responde com o retrato do emissor naquela hora
 * (contagens, recusas agrupadas, SEFAZ por estado, regras da UF, a última leitura diária e o
 * calendário). Chave do sistema, fonte `emissor` em Tokens de IA, até `ASK_PER_HOUR` perguntas por
 * hora por pessoa. Nunca vai para a IA: certificado, senha, token, CSC, CSRT, CNPJ, CPF ou e-mail
 * (o retrato não tem; da pergunta saem e-mail, CPF e telefone por `maskPersonal`).
 */
@Injectable()
export class FiscalAskService {
  private readonly logger = new Logger('FiscalAsk');

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly db: PlatformDb,
    private readonly panel: PlatformFiscalPanelService,
    private readonly daily: FiscalDailyService,
  ) {}

  private need() {
    if (!this.db.enabled) throw new ServiceUnavailableException('Servidor sem banco do painel');
  }

  /** Conversas desta pessoa (as mais recentes) e quantas mensagens ainda cabem nesta hora. */
  async list(a: Actor) {
    this.need();
    const rows = await this.db.query<ChatRow>(
      `SELECT c.id, c.title, c.updated_at,
              (SELECT count(*)::int FROM platform_fiscal_questions q WHERE q.chat_id = c.id) AS count
         FROM platform_fiscal_chats c
        WHERE c.admin_id = $1 AND c.archived_at IS NULL
        ORDER BY c.updated_at DESC LIMIT ${CHATS_LISTED}`,
      [a.admin.id],
    );
    return { chats: rows.map(chatView), ...(await this.quota(a.admin.id)) };
  }

  /** Uma conversa desta pessoa com as mensagens, da mais antiga para a mais nova. */
  async chat(id: string, a: Actor) {
    this.need();
    const chat = await this.ownChat(id, a);
    const rows = await this.db.query<QuestionRow>(
      `SELECT * FROM (
         SELECT ${QUESTION_COLS} FROM platform_fiscal_questions
          WHERE chat_id = $1 ORDER BY created_at DESC LIMIT ${MESSAGES_SHOWN}
       ) x ORDER BY created_at`,
      [chat.id],
    );
    return { chat: chatView(chat), items: rows.map(view) };
  }

  /** "Apagar conversa": some da lista; as mensagens seguem contando no limite da hora. */
  async archive(id: string, a: Actor) {
    this.need();
    const chat = await this.ownChat(id, a);
    await this.db.query(`UPDATE platform_fiscal_chats SET archived_at = now() WHERE id = $1`, [
      chat.id,
    ]);
    return { ok: true };
  }

  private async ownChat(id: string, a: Actor): Promise<ChatRow> {
    const [c] = await this.db.query<ChatRow>(
      `SELECT c.id, c.title, c.updated_at,
              (SELECT count(*)::int FROM platform_fiscal_questions q WHERE q.chat_id = c.id) AS count
         FROM platform_fiscal_chats c
        WHERE c.id = $1 AND c.admin_id = $2 AND c.archived_at IS NULL`,
      [id, a.admin.id],
    );
    if (!c) throw new NotFoundException('Conversa não encontrada');
    return c;
  }

  private async quota(adminId: string) {
    const [r] = await this.db.query<{ n: number; first: Date | null }>(
      `SELECT count(*)::int AS n, min(created_at) AS first FROM platform_fiscal_questions
        WHERE admin_id = $1 AND created_at > now() - interval '1 hour'`,
      [adminId],
    );
    const used = r?.n ?? 0;
    return {
      limit: ASK_PER_HOUR,
      remaining: Math.max(0, ASK_PER_HOUR - used),
      // Quando abre a próxima vaga (a pergunta mais antiga da hora faz uma hora).
      nextAt:
        used >= ASK_PER_HOUR && r?.first
          ? new Date(r.first.getTime() + 3_600_000).toISOString()
          : null,
    };
  }

  /** O retrato do emissor agora, só com contagens, nomes de restaurante e textos padrão. */
  async snapshot(question: string): Promise<AskSnapshot> {
    const [panel, hoje, week, states, calendar, latest] = await Promise.all([
      this.panel.panel(),
      this.panel.rejections('hoje'),
      this.panel.rejections('7d'),
      this.panel.states(),
      this.panel.calendar(),
      this.daily.latest(),
    ]);
    const asked = ufsIn(question);
    const withTenants = [
      ...new Set(
        panel.tenants
          .filter((t) => t.enabled && t.uf)
          .map((t) => t.uf as string)
          .filter(isUf),
      ),
    ];
    const ufs = [...new Set<Uf>([...asked, ...withTenants.slice(0, RULES_UFS_MAX)])];
    const group = (g: (typeof hoje.groups)[number]) => ({
      code: g.code,
      title: g.title,
      total: g.total,
      providers: g.providers,
      tenants: g.tenants.map((t) => t.name),
      hint: g.fixWhere ? `${g.detail} (${g.fixWhere})` : g.detail,
    });
    return {
      at: new Date().toISOString(),
      platform: {
        enabled: panel.platform.enabled,
        defaultProvider: panel.platform.defaultProvider,
        simulated: panel.platform.simulated,
      },
      today: panel.today,
      rejections24h: panel.rejections.last24h,
      rejectionsAvg: panel.rejections.avgPerDay,
      contingency: panel.contingency,
      alerts: panel.alerts.map((x) => x.text),
      tenants: panel.tenants
        .filter((t) => t.enabled)
        .map((t) => ({
          id: t.tenantId,
          name: t.name,
          uf: t.uf,
          environment: t.environment,
          nfce: t.providers.nfce,
          nfe: t.nfeEnabled ? t.providers.nfe : null,
          today: t.docs.today,
          bad: t.docs.badToday,
          contingency: t.docs.contingencyPending,
          pausedUntil: t.own.pausedUntil,
          missing: t.own.missing,
          lastError: t.lastError,
        })),
      rejections: [
        { period: 'hoje', groups: hoje.groups.map(group) },
        { period: '7d', groups: week.groups.map(group) },
      ],
      sefaz: states.states.flatMap((e) =>
        e.status.map((x) => ({
          uf: x.uf,
          model: x.model,
          environment: x.environment,
          state: x.state,
          ms: x.ms,
          checkedAt: x.checkedAt,
          downSince: x.downSince,
        })),
      ),
      ufs,
      daily: latest?.report ?? null,
      dailyAt: latest?.at ?? null,
      calendar: calendar.items.map((c) => ({
        code: c.code,
        title: c.title,
        scope: c.scope,
        homologAt: c.homologAt,
        productionAt: c.productionAt,
        status: c.status,
      })),
    };
  }

  async ask(raw: string, a: Actor, chatId: string | null = null) {
    this.need();
    const question = maskPersonal(raw.trim()).slice(0, QUESTION_MAX);
    // Conversa de outra pessoa ou apagada: 404 antes de gastar a pergunta.
    const chat = chatId ? await this.ownChat(chatId, a) : null;
    const q = await this.quota(a.admin.id);
    if (q.remaining <= 0) {
      const at = q.nextAt ? new Date(q.nextAt) : null;
      const hm = at
        ? at.toLocaleTimeString('pt-BR', {
            timeZone: 'America/Sao_Paulo',
            hour: '2-digit',
            minute: '2-digit',
          })
        : null;
      throw new HttpException(
        `Limite de ${ASK_PER_HOUR} perguntas por hora${hm ? `: dá para perguntar de novo às ${hm}` : ''}.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const [k] = await this.db.query<KeyRow & { model: string }>(
      `SELECT api_key_enc, owner_api_key_enc, model FROM platform_ai_settings WHERE id`,
    );
    const key = k ? systemKey(this.env.INTEGRATIONS_KEY, k) : null;
    if (!key)
      throw new ServiceUnavailableException(
        'Falta a chave do OpenRouter: cadastre em Super Admin › Credenciais.',
      );
    const history = chat
      ? await this.db.query<{ question: string; answer: string | null }>(
          `SELECT question, answer FROM (
             SELECT question, answer, created_at FROM platform_fiscal_questions
              WHERE chat_id = $1 ORDER BY created_at DESC LIMIT ${HISTORY_TURNS}
           ) x ORDER BY created_at`,
          [chat.id],
        )
      : [];
    // Na conversa, "e no Paraná?" depois de falar de SP: os estados das mensagens anteriores
    // também entram nas regras do retrato.
    const context = [...history.map((h) => h.question), question].join('\n');
    const web = needsWeb(question);
    const snapshot = snapshotText(await this.snapshot(context));
    const client = new OpenRouterClient(this.env.OPENROUTER_BASE_URL, key.key);
    let answer: string | null = null;
    let citations: string[] = [];
    let model: string | null = null;
    let error: string | null = null;
    try {
      const res = await client.complete(
        k!.model,
        [{ role: 'system', content: askPrompt() }, ...chatMessages(history, question, snapshot)],
        {
          maxTokens: 1200,
          reasoning: false,
          fallbacks: chatFallbacks(k!.model),
          signal: AbortSignal.timeout(90_000),
          ...(web ? { web: WEB_RESULTS } : {}),
        },
      );
      model = res.model;
      await recordSystemUsage(this.db, {
        source: 'emissor',
        ref: 'pergunta',
        model: res.model,
        usage: res.usage,
        key: key.kind,
        step: 'pergunta',
        adminId: a.admin.id,
      }).catch((e: Error) => this.logger.warn(`uso do Pergunte à IA não registrado: ${e.message}`));
      answer = readAnswer(res.text);
      citations = cleanCitations(res.citations);
      if (!answer) error = 'A IA respondeu vazio. Tente perguntar de outro jeito.';
    } catch (e) {
      this.logger.warn(`Pergunte à IA: ${(e as Error).message}`);
      error = 'A IA não respondeu agora. Tente de novo em instantes.';
    }
    const saved = await this.db.tx(async (c) => {
      let id = chat?.id;
      if (id)
        await c.query(`UPDATE platform_fiscal_chats SET updated_at = now() WHERE id = $1`, [id]);
      else
        id = (
          await c.query<{ id: string }>(
            `INSERT INTO platform_fiscal_chats (admin_id, title) VALUES ($1, $2) RETURNING id`,
            [a.admin.id, chatTitle(question)],
          )
        ).rows[0]!.id;
      const row = (
        await c.query<QuestionRow>(
          `INSERT INTO platform_fiscal_questions
             (admin_id, chat_id, question, answer, citations, web, model, error)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING ${QUESTION_COLS}`,
          [a.admin.id, id, question, answer, citations, web, model, error],
        )
      ).rows[0]!;
      return row;
    });
    const fresh = await this.ownChat(saved.chat_id!, a);
    return { chat: chatView(fresh), item: view(saved), ...(await this.quota(a.admin.id)) };
  }
}
