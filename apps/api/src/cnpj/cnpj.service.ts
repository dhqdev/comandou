import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  type CnpjInfo,
  fromBrasilApi,
  fromCnpja,
  isValidCnpj,
  normalizeDocument,
} from '@comandou/shared';
import { open, seal } from '../common/secret-box';
import { ENV, type Env } from '../config/env';
import { PlatformDb, platformAudit } from '../platform/platform-db.service';
import type { Actor } from '../platform/platform.service';

/** Contexto da cifra da chave do CNPJá em `platform_credentials` (linha `cnpja`). */
export const CNPJA_CONTEXT = 'cnpj:cnpja';
/** Quanto tempo a resposta de um CNPJ fica na memória (a mesma tela pergunta duas vezes). */
const CACHE_MS = 30 * 60_000;
const CACHE_MAX = 500;
/** A Receita muda pouco: o CNPJá pode responder do que já tem guardado até 30 dias (sem gastar). */
const MAX_AGE_DAYS = 30;
/** O site público (criação) gasta a chave paga até este tanto por dia; depois, só a aberta. */
export const PUBLIC_PAID_PER_DAY = 200;
const TIMEOUT_MS = 12_000;

export type CnpjWho = 'restaurante' | 'painel' | 'site';

/**
 * Consulta de CNPJ pelo CNPJá (pedido do David: "aonde precisar de CNPJ vamos usar o cnpja").
 * Com a chave salva em Super Admin › Credenciais usa a API comercial (com Simples, MEI e a
 * inscrição estadual); sem ela, ou se a comercial falhar, a consulta aberta (sem chave, poucas por
 * minuto); se a aberta também não responder, a BrasilAPI (dados abertos da Receita, sem a
 * inscrição estadual). O CNPJ só sai do Comandou para esses serviços; a resposta fica 30 min na
 * memória.
 */
@Injectable()
export class CnpjService {
  private readonly logger = new Logger('Cnpj');
  private keyCache: { at: number; value: string | null } | null = null;
  private readonly cache = new Map<string, { at: number; info: CnpjInfo }>();
  private publicPaid = { day: '', n: 0 };

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly db: PlatformDb,
  ) {}

  /** A chave comercial salva no painel (30 s na memória). */
  async apiKey(): Promise<string | null> {
    if (this.keyCache && Date.now() - this.keyCache.at < 30_000) return this.keyCache.value;
    let value: string | null = null;
    if (this.db.enabled && this.env.INTEGRATIONS_KEY) {
      const [row] = await this.db
        .query<{ v: Buffer }>(
          `SELECT value_enc AS v FROM platform_credentials WHERE name = 'cnpja'`,
        )
        .catch(() => []);
      if (row) {
        try {
          value = open(this.env.INTEGRATIONS_KEY, row.v, CNPJA_CONTEXT);
        } catch {
          value = null;
        }
      }
    }
    this.keyCache = { at: Date.now(), value };
    return value;
  }

  /** Situação para Super Admin › Credenciais (só o final da chave). */
  async status(): Promise<{ last4: string; at: string } | null> {
    if (!this.db.enabled) return null;
    const [row] = await this.db
      .query<{ last4: string; at: string }>(
        `SELECT last4, updated_at AS at FROM platform_credentials WHERE name = 'cnpja'`,
      )
      .catch(() => []);
    return row ?? null;
  }

  /** Dados da empresa pelo CNPJ. 422 se o CNPJ é inválido, 404 se a Receita não conhece. */
  async lookup(raw: string, who: CnpjWho): Promise<CnpjInfo> {
    const cnpj = normalizeDocument(raw);
    if (!isValidCnpj(cnpj)) throw new UnprocessableEntityException('CNPJ inválido');
    const hit = this.cache.get(cnpj);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.info;
    const key = (await this.apiKey()) && this.mayPay(who) ? await this.apiKey() : null;
    let info: CnpjInfo | null = null;
    if (key) {
      try {
        info = await this.paid(cnpj, key);
      } catch (e) {
        // 404 é a resposta; erro do serviço tenta a consulta aberta antes de desistir.
        if (e instanceof NotFoundException) throw e;
        this.logger.warn(`CNPJá comercial falhou: ${(e as Error).message}; tentando a aberta`);
      }
    }
    info ??= await this.openLookup(cnpj).catch(async (e: unknown) => {
      // A aberta parada ou no limite: a BrasilAPI (dados abertos da Receita) responde no lugar.
      // 404 é a resposta; se a reserva também falhar, vale o erro da aberta.
      if (e instanceof NotFoundException) throw e;
      return this.brasilApi(cnpj).catch((e2: unknown) => {
        if (e2 instanceof NotFoundException) throw e2;
        throw e;
      });
    });
    this.remember(cnpj, info);
    return info;
  }

  /** Testar (Credenciais): consulta um CNPJ conhecido com a chave nova ou a salva. */
  async test(token?: string): Promise<{ ok: boolean; error?: string; name?: string }> {
    const key = token || (await this.apiKey());
    if (!key) return { ok: false, error: 'nenhuma chave salva' };
    try {
      // CNPJ do Banco do Brasil: público e sempre na Receita.
      const r = await this.paid('00000000000191', key);
      return { ok: true, name: r.razaoSocial };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  async save(token: string, a: Actor) {
    if (!this.env.INTEGRATIONS_KEY)
      throw new UnprocessableEntityException(
        'Servidor sem INTEGRATIONS_KEY: não é possível guardar a chave com segurança',
      );
    const enc = seal(this.env.INTEGRATIONS_KEY, token, CNPJA_CONTEXT);
    await this.db.tx(async (c) => {
      await c.query(
        `INSERT INTO platform_credentials (name, value_enc, last4, updated_by)
         VALUES ('cnpja', $1, $2, $3)
         ON CONFLICT (name) DO UPDATE
           SET value_enc = EXCLUDED.value_enc, last4 = EXCLUDED.last4,
               updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [enc, token.slice(-4), a.admin.id],
      );
      await platformAudit(c, {
        adminId: a.admin.id,
        action: 'credentials.save',
        entity: 'credential',
        entityId: 'cnpja',
        ip: a.ip,
      });
    });
    this.keyCache = null;
  }

  async remove(a: Actor) {
    await this.db.tx(async (c) => {
      await c.query(`DELETE FROM platform_credentials WHERE name = 'cnpja'`);
      await platformAudit(c, {
        adminId: a.admin.id,
        action: 'credentials.remove',
        entity: 'credential',
        entityId: 'cnpja',
        ip: a.ip,
      });
    });
    this.keyCache = null;
  }

  /** O site público gasta a chave paga só até `PUBLIC_PAID_PER_DAY` consultas por dia. */
  private mayPay(who: CnpjWho): boolean {
    if (who !== 'site') return true;
    const day = new Date().toISOString().slice(0, 10);
    if (this.publicPaid.day !== day) this.publicPaid = { day, n: 0 };
    if (this.publicPaid.n >= PUBLIC_PAID_PER_DAY) return false;
    this.publicPaid.n += 1;
    return true;
  }

  private remember(cnpj: string, info: CnpjInfo) {
    if (this.cache.size >= CACHE_MAX) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(cnpj, { at: Date.now(), info });
  }

  private async paid(cnpj: string, key: string): Promise<CnpjInfo> {
    const url = new URL(`/office/${encodeURIComponent(cnpj)}`, this.env.CNPJA_API_URL);
    url.searchParams.set('simples', 'true');
    url.searchParams.set('registrations', 'BR');
    url.searchParams.set('maxAge', String(MAX_AGE_DAYS));
    const body = await this.get(url, { Authorization: key }, true);
    return fromCnpja(body, 'cnpja');
  }

  private async openLookup(cnpj: string): Promise<CnpjInfo> {
    const url = new URL(`/office/${encodeURIComponent(cnpj)}`, this.env.CNPJA_OPEN_URL);
    const body = await this.get(url, {}, false);
    return fromCnpja(body, 'cnpja_aberta');
  }

  private async brasilApi(cnpj: string): Promise<CnpjInfo> {
    // Os dados abertos da Receita só têm o CNPJ numérico (o com letras ainda não sai lá).
    if (!/^\d{14}$/.test(cnpj)) throw new ServiceUnavailableException('Sem reserva para este CNPJ');
    const url = new URL(`/api/cnpj/v1/${cnpj}`, this.env.BRASILAPI_URL);
    const body = await this.get(url, {}, false);
    const info = fromBrasilApi(body);
    if (!info.razaoSocial)
      throw new ServiceUnavailableException('Resposta da BrasilAPI sem a empresa');
    return info;
  }

  private async get(url: URL, headers: Record<string, string>, paid: boolean): Promise<unknown> {
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { Accept: 'application/json', ...headers },
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (e) {
      throw new ServiceUnavailableException(
        `A consulta de CNPJ não respondeu agora (${(e as Error).name === 'TimeoutError' ? 'demorou demais' : 'sem conexão'}). Preencha à mão ou tente de novo.`,
      );
    }
    if (res.status === 404 || res.status === 400)
      throw new NotFoundException('CNPJ não encontrado na Receita');
    if (res.status === 401 || res.status === 403)
      throw new ServiceUnavailableException(
        paid
          ? 'O CNPJá recusou a chave (Super Admin › Credenciais › CNPJá).'
          : 'O CNPJá recusou a consulta aberta agora.',
      );
    if (res.status === 429)
      throw new HttpException(
        paid
          ? 'A chave do CNPJá está sem créditos ou no limite agora.'
          : 'Muitas consultas de CNPJ agora. Espere um minuto ou preencha à mão.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    if (!res.ok)
      throw new ServiceUnavailableException(
        `A consulta de CNPJ falhou agora (HTTP ${res.status}). Preencha à mão ou tente de novo.`,
      );
    const text = await res.text();
    if (text.length > 512_000) throw new ServiceUnavailableException('Resposta grande demais');
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new ServiceUnavailableException('Resposta da consulta de CNPJ ilegível');
    }
  }
}
