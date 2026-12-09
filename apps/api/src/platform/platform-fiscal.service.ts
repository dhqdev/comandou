import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { normalizeDocument } from '@comandou/shared';
import { isUf, regrasDoEstado, type Uf, UFS } from '@comandou/shared/sefaz';
import type { PoolClient } from 'pg';
import { seal } from '../common/secret-box';
import { ENV, type Env } from '../config/env';
import { EmissorDaPlataforma } from '../fiscal/emissor/plataforma';
import { listaDePendencias } from '../fiscal/emissor/pendencias';
import { SEGREDO } from '../fiscal/emissor/segredos';
import { PlatformDb, platformAudit } from './platform-db.service';
import type { Actor } from './platform.service';

export type Provider = 'focus' | 'comandou';
export type Kind = 'nfce' | 'nfe';
const LABEL: Record<Kind, string> = { nfce: 'NFC-e', nfe: 'NF-e' };

export interface EmitterConfigInput {
  enabled: boolean;
  defaultProvider: Provider;
  series: number;
  respTec: { cnpj: string; contact: string; email: string; phone: string } | null;
}

interface SettingsRow {
  provider_nfce: Provider;
  provider_nfe: Provider;
  own_series: number;
  environment: 'homologacao' | 'producao';
  enabled: boolean;
  cnpj: string | null;
  company: Record<string, unknown> | null;
  ibge_code: string | null;
  own_cert_set: boolean;
  own_cert_valid_until: Date | null;
  own_cert_subject: string | null;
  own_csc_homolog_set: boolean;
  own_csc_prod_set: boolean;
  own_paused_until: Date | null;
  contingency_offline: boolean;
}

const SETTINGS = `provider_nfce, provider_nfe, own_series, environment, enabled, cnpj, company, ibge_code,
  own_cert_set, own_cert_valid_until, own_cert_subject, own_csc_homolog_set, own_csc_prod_set,
  own_paused_until, contingency_offline`;

/** Uma parte (NFC-e ou NF-e) do restaurante, como a troca de emissor vê. */
export interface KindState {
  provider: Provider;
  /** Notas sendo enviadas agora (a troca espera). */
  inFlight: number;
  /** Notas em contingência ainda não transmitidas (a troca espera). */
  pendingContingency: number;
  /** Série que a Focus usa (cadastro da empresa). */
  focusSeries: number;
  /** Série e próximo número do emissor do Comandou. */
  ownSeries: number;
  ownNext: number;
  /** Por que a troca para o outro emissor não pode agora (vazio = pode). */
  blockers: string[];
  /** Avisos que não impedem a troca. */
  warnings: string[];
  /** O que muda, em uma frase, para a janela de confirmação. */
  preview: string;
}

/**
 * Super Admin › Emissor fiscal: configuração da plataforma (liga e desliga, provedor dos
 * restaurantes novos, série, responsável técnico e CSRT por estado) e a troca de emissor de cada
 * restaurante. Segredo (CSRT) só entra cifrado e nunca volta à tela.
 */
@Injectable()
export class PlatformFiscalService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly db: PlatformDb,
    private readonly plataforma: EmissorDaPlataforma,
  ) {}

  // ------------------------------------------------------------------ configuração

  async config() {
    const [r] = await this.db.query<{
      enabled: boolean;
      default_provider: Provider;
      series: number;
      resp_cnpj: string | null;
      resp_contact: string | null;
      resp_email: string | null;
      resp_phone: string | null;
      updated_at: Date;
    }>(
      `SELECT enabled, default_provider, series, resp_cnpj, resp_contact, resp_email, resp_phone,
              updated_at
         FROM platform_fiscal_emitter LIMIT 1`,
    );
    const csrt = await this.db.query<{ uf: string; csrt_id: string; updated_at: Date }>(
      `SELECT uf, csrt_id, updated_at FROM platform_fiscal_csrt ORDER BY uf`,
    );
    return {
      enabled: r?.enabled ?? false,
      defaultProvider: r?.default_provider ?? 'focus',
      series: r?.series ?? 2,
      respTec: {
        cnpj: r?.resp_cnpj ?? '',
        contact: r?.resp_contact ?? '',
        email: r?.resp_email ?? '',
        phone: r?.resp_phone ?? '',
      },
      respTecComplete: !!(r?.resp_cnpj && r.resp_contact && r.resp_email && r.resp_phone),
      /** Só o estado, o id e quando: o código nunca volta. */
      csrt: csrt.map((c) => ({ uf: c.uf, id: c.csrt_id, updatedAt: c.updated_at })),
      /** Estados que exigem cada coisa (tabela dos estados). */
      respTecRequired: UFS_RESP_TEC(),
      csrtRequired: UFS_CSRT(),
      keyConfigured: !!this.env.INTEGRATIONS_KEY,
      simulated: !!this.env.SEFAZ_SIMULADA_URL,
      updatedAt: r?.updated_at ?? null,
    };
  }

  async saveConfig(b: EmitterConfigInput, a: Actor) {
    const resp = b.respTec;
    const cnpj = resp?.cnpj ? normalizeDocument(resp.cnpj) : null;
    if (resp && (!cnpj || cnpj.length !== 14))
      throw new UnprocessableEntityException('CNPJ do responsável técnico inválido');
    await this.db.tx(async (c) => {
      await c.query(
        `UPDATE platform_fiscal_emitter
            SET enabled = $1, default_provider = $2, series = $3, resp_cnpj = $4, resp_contact = $5,
                resp_email = $6, resp_phone = $7, updated_at = now(), updated_by = $8`,
        [
          b.enabled,
          b.defaultProvider,
          b.series,
          cnpj,
          resp?.contact || null,
          resp?.email || null,
          resp?.phone ? resp.phone.replace(/\D/g, '') : null,
          a.admin.id,
        ],
      );
      await platformAudit(c, {
        adminId: a.admin.id,
        action: 'fiscal_emitter.config_saved',
        entity: 'fiscal_emitter',
        entityId: 'config',
        data: {
          enabled: b.enabled,
          defaultProvider: b.defaultProvider,
          series: b.series,
          respTec: !!resp,
        },
        ip: a.ip,
      });
    });
    this.plataforma.esquecer();
    return this.config();
  }

  async saveCsrt(uf: string, b: { id: string; code: string }, a: Actor) {
    if (!isUf(uf)) throw new NotFoundException('Estado desconhecido');
    if (!this.env.INTEGRATIONS_KEY)
      throw new UnprocessableEntityException(
        'Servidor sem INTEGRATIONS_KEY: não é possível guardar o CSRT com segurança',
      );
    const enc = seal(this.env.INTEGRATIONS_KEY, b.code, SEGREDO.csrt(uf));
    await this.db.tx(async (c) => {
      await c.query(
        `INSERT INTO platform_fiscal_csrt (uf, csrt_id, csrt_enc, updated_by) VALUES ($1, $2, $3, $4)
         ON CONFLICT (uf) DO UPDATE SET csrt_id = EXCLUDED.csrt_id, csrt_enc = EXCLUDED.csrt_enc,
           updated_at = now(), updated_by = EXCLUDED.updated_by`,
        [uf, b.id, enc, a.admin.id],
      );
      await platformAudit(c, {
        adminId: a.admin.id,
        action: 'fiscal_emitter.csrt_saved',
        entity: 'fiscal_emitter',
        entityId: uf,
        data: { uf, id: b.id },
        ip: a.ip,
      });
    });
    this.plataforma.esquecer();
    return this.config();
  }

  async removeCsrt(uf: string, a: Actor) {
    await this.db.tx(async (c) => {
      await c.query(`DELETE FROM platform_fiscal_csrt WHERE uf = $1`, [uf]);
      await platformAudit(c, {
        adminId: a.admin.id,
        action: 'fiscal_emitter.csrt_removed',
        entity: 'fiscal_emitter',
        entityId: uf,
        ip: a.ip,
      });
    });
    this.plataforma.esquecer();
    return this.config();
  }

  // ------------------------------------------------------------------ troca de emissor

  /** Situação do restaurante para a troca: emissor de cada parte, o que impede e o que muda. */
  async tenant(tenantId: string) {
    const [t] = await this.db.query<{ id: string; name: string }>(
      `SELECT id, name FROM tenants WHERE id = $1`,
      [tenantId],
    );
    if (!t) throw new NotFoundException('Restaurante não encontrado');
    const h = await this.db.tenantDb(tenantId);
    return h.tx(async (c) => this.state(c, tenantId, t.name));
  }

  private async state(c: PoolClient, tenantId: string, name: string) {
    const plat = await this.plataforma.config();
    const csrtRows = await this.db.query<{ uf: string }>(`SELECT uf FROM platform_fiscal_csrt`);
    const csrtUfs = new Set(csrtRows.map((r) => r.uf));
    const s = (
      await c.query<SettingsRow>(
        `SELECT ${SETTINGS} FROM tenant_fiscal_settings WHERE tenant_id = $1`,
        [tenantId],
      )
    ).rows[0];
    const company = (s?.company ?? null) as Record<string, unknown> | null;
    const ufRaw = String(company?.uf ?? '').toUpperCase();
    const uf = isUf(ufRaw) ? (ufRaw as Uf) : null;
    const env = s?.environment ?? 'homologacao';
    const missingItems = listaDePendencias(s ?? null, !!this.env.INTEGRATIONS_KEY);
    const missing = missingItems.map((p) => p.text);
    const certExpired = !!s?.own_cert_valid_until && s.own_cert_valid_until.getTime() < Date.now();
    const numeracao = (company?.numeracao ?? {}) as Record<string, unknown>;

    const kinds = {} as Record<Kind, KindState>;
    for (const kind of ['nfce', 'nfe'] as const) {
      const provider = (kind === 'nfe' ? s?.provider_nfe : s?.provider_nfce) ?? 'focus';
      const ownSeries = provider === 'comandou' ? (s?.own_series ?? plat.series) : plat.series;
      const focusSeries = Number(numeracao[kind === 'nfe' ? 'nfeSerie' : 'nfceSerie'] ?? 1) || 1;
      const [busy] = (
        await c.query<{ flight: number; cont: number }>(
          `SELECT count(*) FILTER (WHERE status IN ('processing','cancelling')
                                    OR (status = 'pending' AND provider_status = 'enviando'))::int AS flight,
                  count(*) FILTER (WHERE status = 'authorized' AND contingency
                                    AND contingency_settled_at IS NULL)::int AS cont
             FROM fiscal_documents WHERE tenant_id = $1 AND kind = $2`,
          [tenantId, kind],
        )
      ).rows;
      const [num] = (
        await c.query<{ next: number | null; pool: number | null }>(
          `SELECT (SELECT next_number FROM fiscal_numbering
                    WHERE tenant_id = $1 AND kind = $2 AND environment = $3 AND series = $4) AS next,
                  (SELECT min(number) FROM fiscal_number_pool
                    WHERE tenant_id = $1 AND kind = $2 AND environment = $3 AND series = $4) AS pool`,
          [tenantId, kind, env, ownSeries],
        )
      ).rows;
      const ownNext = num?.pool ?? num?.next ?? 1;
      const blockers: string[] = [];
      const warnings: string[] = [];
      if (busy!.flight)
        blockers.push(
          `${busy!.flight} ${LABEL[kind]} sendo enviada${busy!.flight > 1 ? 's' : ''} agora: espere terminar.`,
        );
      if (busy!.cont)
        blockers.push(
          `${busy!.cont} ${LABEL[kind]} em contingência esperando a SEFAZ: espere a transmissão.`,
        );
      let preview: string;
      if (provider === 'focus') {
        if (!plat.enabled)
          blockers.push('O emissor do Comandou está desligado em Emissor fiscal › Configuração.');
        if (missing.length) blockers.push(`Falta no restaurante: ${missing.join(', ')}.`);
        if (certExpired)
          blockers.push(
            'O certificado digital do emissor do Comandou venceu: o restaurante envia o novo.',
          );
        if (focusSeries === ownSeries)
          blockers.push(
            `A série ${ownSeries} já é usada pela Focus neste restaurante: mude a série do emissor em Configuração.`,
          );
        if (uf) {
          const r = regrasDoEstado(uf);
          if (r.responsavelTecnico.valor === 'exigido' && !plat.respTec)
            blockers.push(
              `${uf} exige o responsável técnico na nota: preencha em Emissor fiscal › Configuração.`,
            );
          if (r.csrt.valor === 'exigido' && !csrtUfs.has(uf))
            blockers.push(`${uf} exige o CSRT: cadastre em Emissor fiscal › Configuração.`);
        }
        if (kind === 'nfce') {
          const cscOk = env === 'producao' ? s?.own_csc_prod_set : s?.own_csc_homolog_set;
          if (!cscOk)
            warnings.push(
              'Sem o CSC do ambiente atual a NFC-e não sai em contingência off-line quando a SEFAZ cair.',
            );
        }
        preview = `As próximas ${LABEL[kind]} saem pelo emissor do Comandou, série ${ownSeries}, começando no número ${ownNext}.`;
      } else {
        preview = `As próximas ${LABEL[kind]} voltam a sair pela Focus NFe, na série ${focusSeries}, do número em que a Focus parou.`;
      }
      kinds[kind] = {
        provider,
        inFlight: busy!.flight,
        pendingContingency: busy!.cont,
        focusSeries,
        ownSeries,
        ownNext,
        blockers,
        warnings,
        preview,
      };
    }
    return {
      tenantId,
      name,
      configured: !!s,
      fiscalEnabled: s?.enabled ?? false,
      environment: env,
      uf,
      cnpj: s?.cnpj ?? null,
      own: {
        certificate: !!s?.own_cert_set,
        certificateValidUntil: s?.own_cert_valid_until ?? null,
        certificateSubject: s?.own_cert_subject ?? null,
        cscHomolog: !!s?.own_csc_homolog_set,
        cscProd: !!s?.own_csc_prod_set,
        ibgeCode: s?.ibge_code ?? null,
        pausedUntil: s?.own_paused_until ?? null,
        missing,
        missingItems,
      },
      platformEnabled: plat.enabled,
      kinds,
    };
  }

  /**
   * Troca o emissor de uma parte (NFC-e ou NF-e) do restaurante. Recusa com nota em envio ou em
   * contingência, e para o Comandou também com algo faltando. A nota guarda por onde saiu: as
   * que já existem terminam pelo emissor delas. Volta pelo mesmo caminho (desfazer).
   */
  async switchProvider(tenantId: string, b: { kind: Kind; provider: Provider }, a: Actor) {
    const [t] = await this.db.query<{ id: string; name: string }>(
      `SELECT id, name FROM tenants WHERE id = $1`,
      [tenantId],
    );
    if (!t) throw new NotFoundException('Restaurante não encontrado');
    const h = await this.db.tenantDb(tenantId);
    const plat = await this.plataforma.config();
    const out = await h.tx(async (c) => {
      // Trava a configuração: duas trocas ao mesmo tempo não se cruzam.
      const cur = (
        await c.query<{ provider_nfce: Provider; provider_nfe: Provider; own_series: number }>(
          `SELECT provider_nfce, provider_nfe, own_series FROM tenant_fiscal_settings
            WHERE tenant_id = $1 FOR UPDATE`,
          [tenantId],
        )
      ).rows[0];
      if (!cur)
        throw new ConflictException(
          'O restaurante ainda não configurou a nota fiscal: peça para preencher Fiscal › Configuração.',
        );
      const before = await this.state(c, tenantId, t.name);
      const k = before.kinds[b.kind];
      if (k.provider === b.provider) return { state: before, from: b.provider, changed: false };
      if (k.blockers.length) throw new ConflictException(k.blockers.join(' '));
      const col = b.kind === 'nfe' ? 'provider_nfe' : 'provider_nfce';
      // Entrando no emissor do Comandou sem nenhuma parte nele: a série é a da plataforma agora.
      const otherOwn = (b.kind === 'nfe' ? cur.provider_nfce : cur.provider_nfe) === 'comandou';
      const series = b.provider === 'comandou' && !otherOwn ? plat.series : cur.own_series;
      await c.query(
        `UPDATE tenant_fiscal_settings SET ${col} = $2, own_series = $3 WHERE tenant_id = $1`,
        [tenantId, b.provider, series],
      );
      // O histórico do painel mora no banco central (o do restaurante pode ser outro banco):
      // gravado antes do COMMIT daqui, uma falha nele desfaz a troca.
      await this.db.tx((pc) =>
        platformAudit(pc, {
          adminId: a.admin.id,
          tenantId,
          action: 'fiscal_emitter.provider_changed',
          entity: 'tenant',
          entityId: tenantId,
          data: { kind: b.kind, from: k.provider, to: b.provider, series, preview: k.preview },
          ip: a.ip,
        }),
      );
      return { state: await this.state(c, tenantId, t.name), from: k.provider, changed: true };
    });
    return {
      ...out.state,
      changed: out.changed,
      /** Desfazer: o mesmo pedido com o emissor de antes. */
      undo: out.changed ? { kind: b.kind, provider: out.from } : null,
    };
  }
}

function UFS_RESP_TEC(): string[] {
  return UFS.filter((uf) => regrasDoEstado(uf).responsavelTecnico.valor === 'exigido');
}
function UFS_CSRT(): string[] {
  return UFS.filter((uf) => regrasDoEstado(uf).csrt.valor === 'exigido');
}
