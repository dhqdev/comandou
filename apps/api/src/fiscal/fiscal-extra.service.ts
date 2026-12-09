import {
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  ACCESS_KEY_PATTERN,
  COMMON_NCMS,
  explainFiscalError,
  normalizeDocument,
} from '@comandou/shared';
import { AuditService } from '../audit/audit.service';
import type { Ctx } from '../common/context';
import { one, q } from '../common/sql';
import { DatabaseService, Tx } from '../database/database.service';
import {
  EmissorIndisponivel,
  EmissorNaoConfigurado,
  EmissorProprioService,
} from './emissor/emissor.service';
import { SERIE_PROPRIA } from './emissor/guarda';
import {
  type DocDistribuido,
  ESPERA_DIST_MS,
  LOTES_POR_RODADA,
  lerDocumento,
  MANIFESTACAO,
} from './emissor/distribuicao';
import { EventoInvalido } from './emissor/mensagens';
import { SefazServicoDesativado } from './emissor/transporte';
import { danfeDoXml } from './danfe/danfe-pdf';
import { FiscalService, type SettingsRow } from './fiscal.service';
import { NcmService } from './ncm.service';
import { FiscalKind, FocusClient, FocusReceived, FocusResponse } from './focus.client';

interface VoidResult {
  status: 'authorized' | 'rejected' | 'error';
  sefazStatus: string | null;
  msg: string;
  protocol: string | null;
  xmlPath: string | null;
  /** XML da inutilização homologada (emissor do Comandou). */
  proc: string | null;
}

/** Hora de Brasília (HH:MM) para as mensagens de espera da SEFAZ. */
const horaBr = (d: Date) =>
  d.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  });

/** Erro do caminho direto na SEFAZ (notas recebidas) em resposta da API. */
function sefazErro(err: unknown): never {
  if (
    err instanceof EmissorNaoConfigurado ||
    err instanceof EventoInvalido ||
    err instanceof SefazServicoDesativado
  )
    throw new UnprocessableEntityException(err.message);
  throw new ServiceUnavailableException(
    'A SEFAZ não respondeu agora: tente de novo em alguns minutos',
  );
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Situação de manifestação aceita pela SEFAZ. */
export type ManifestType = 'ciencia' | 'confirmacao' | 'desconhecimento' | 'nao_realizada';

/**
 * Inutilização de numeração, notas recebidas (NF-e de fornecedores, com manifestação) e busca de
 * NCM. Quem tem o certificado no Comandou faz tudo direto na SEFAZ pelo `EmissorProprioService`
 * (inutilização da série própria, Distribuição de DF-e e manifestação no Ambiente Nacional) e a
 * busca de NCM usa a tabela oficial guardada (`NcmService`); a Focus NFe, com o token do ambiente
 * atual, fica para quem emite por ela.
 */
@Injectable()
export class FiscalExtraService {
  constructor(
    private readonly db: DatabaseService,
    private readonly focus: FocusClient,
    private readonly fiscal: FiscalService,
    private readonly audit: AuditService,
    private readonly emissor: EmissorProprioService,
    private readonly ncm: NcmService,
  ) {}

  private async creds(ctx: Ctx) {
    const s = await this.db.withTenant(ctx, (tx) => this.fiscal.settingsRow(tx));
    if (!s?.cnpj)
      throw new UnprocessableEntityException('Configure o CNPJ em Fiscal > Configuração');
    const token = this.fiscal.token(ctx.tenantId, s, s.environment);
    if (!token)
      throw new UnprocessableEntityException(
        'Sem token da Focus NFe para o ambiente atual: configure em Fiscal > Configuração',
      );
    return { s, token, env: s.environment, cnpj: s.cnpj };
  }

  // ------------------------------------------------------------------ inutilização
  listVoids(ctx: Ctx) {
    return this.db.withTenant(ctx, (tx) =>
      q(
        tx,
        `SELECT v.id, v.kind, v.environment, v.series, v.number_from AS "numberFrom", v.number_to AS "numberTo",
                v.reason, v.status, v.sefaz_status AS "sefazStatus", v.sefaz_message AS "sefazMessage",
                v.protocol, v.xml_path AS "xmlPath", v.created_at AS "createdAt", u.name AS "createdByName"
           FROM fiscal_voids v LEFT JOIN users u ON u.id = v.created_by
          ORDER BY v.created_at DESC LIMIT 500`,
      ),
    );
  }

  /**
   * Números pulados: entre o menor e o maior número usado de cada série, os que não têm nota
   * autorizada/cancelada nem inutilização. São os candidatos a inutilizar.
   */
  gaps(ctx: Ctx) {
    return this.db.withTenant(ctx, async (tx) => {
      const env = (await this.fiscal.settingsRow(tx))?.environment ?? 'homologacao';
      return q<{ kind: FiscalKind; series: number; number: number }>(
        tx,
        `WITH used AS (
           SELECT kind, series::int AS series, number::int AS n FROM fiscal_documents
            WHERE environment = $1 AND number ~ '^[0-9]{1,9}$' AND series ~ '^[0-9]{1,3}$'
              AND (status IN ('authorized','cancelling','cancelled')
                   OR (status = 'rejected' AND provider_status = 'denegado'))
         ), bounds AS (
           SELECT kind, series, min(n) AS lo, max(n) AS hi FROM used GROUP BY kind, series
         )
         SELECT b.kind, b.series, g AS number
           FROM bounds b, generate_series(b.lo, b.hi) g
          WHERE b.hi - b.lo < 20000
            AND NOT EXISTS (SELECT 1 FROM used u WHERE u.kind = b.kind AND u.series = b.series AND u.n = g)
            AND NOT EXISTS (SELECT 1 FROM fiscal_voids v WHERE v.kind = b.kind AND v.series = b.series
                              AND v.environment = $1 AND v.status = 'authorized' AND g BETWEEN v.number_from AND v.number_to)
          ORDER BY b.kind, b.series, g LIMIT 300`,
        [env],
      );
    });
  }

  /**
   * A faixa é da série do emissor do Comandou? A série do restaurante no emissor próprio, do
   * modelo que hoje sai por ele, ou uma série que já teve nota dele no ambiente (voltou para a
   * Focus depois, ou o Super Admin deu outra série).
   */
  private async ownSeries(ctx: Ctx, kind: FiscalKind, series: number) {
    return this.db.withTenant(ctx, async (tx) => {
      const s = await this.fiscal.settingsRow(tx);
      if (!s?.own_cert_set) return null;
      const via = kind === 'nfe' ? s.provider_nfe : s.provider_nfce;
      if (via === 'comandou' && series === (s.own_series ?? SERIE_PROPRIA)) return s;
      const had = await one(
        tx,
        `SELECT 1 FROM fiscal_documents
          WHERE provider = 'comandou' AND kind = $1 AND environment = $2 AND series = $3 LIMIT 1`,
        [kind, s.environment, String(series)],
      );
      return had ? s : null;
    });
  }

  async createVoid(
    ctx: Ctx,
    b: { kind: FiscalKind; series: number; from: number; to: number; reason: string },
  ) {
    if (b.to < b.from)
      throw new UnprocessableEntityException('O número final é menor que o inicial');
    const ownSettings = await this.ownSeries(ctx, b.kind, b.series);
    const focusCreds = ownSettings ? null : await this.creds(ctx);
    const env = ownSettings?.environment ?? focusCreds!.env;
    const used = await this.db.withTenant(ctx, (tx) =>
      one<{ number: string }>(
        tx,
        `SELECT number FROM fiscal_documents
          WHERE kind = $1 AND environment = $2 AND series = $3::text AND number ~ '^[0-9]+$'
            AND number::int BETWEEN $4 AND $5
            AND (status IN ('authorized','cancelling','cancelled','processing')
                 OR (status = 'rejected' AND provider_status = 'denegado')
                 OR (provider = 'comandou' AND status = 'pending' AND access_key IS NOT NULL))
          LIMIT 1`,
        [b.kind, env, String(b.series), b.from, b.to],
      ),
    );
    if (used)
      throw new ConflictException(
        `O número ${used.number} já é de uma nota emitida: só números que nunca viraram nota podem ser inutilizados`,
      );
    const r = ownSettings ? await this.voidOwn(ctx, b) : await this.voidFocus(focusCreds!, b);
    const row = await this.db.withTenant(ctx, async (tx) => {
      const v = await one(
        tx,
        `INSERT INTO fiscal_voids (tenant_id, kind, environment, series, number_from, number_to, reason, status,
            sefaz_status, sefaz_message, protocol, xml_path, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
        [
          ctx.tenantId,
          b.kind,
          env,
          b.series,
          b.from,
          b.to,
          b.reason,
          r.status,
          r.sefazStatus,
          r.msg,
          r.protocol,
          r.xmlPath,
          ctx.userId,
        ],
      );
      if (r.proc) await this.emissor.guardarInutilizacao(tx, ctx.tenantId, v!.id as string, r.proc);
      await this.audit.record(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: r.status === 'authorized' ? 'fiscal.numbers_voided' : 'fiscal.void_rejected',
        entity: 'fiscal_void',
        entityId: v!.id as string,
        data: {
          ...b,
          environment: env,
          message: r.msg,
          provider: ownSettings ? 'comandou' : 'focus',
        },
        ip: ctx.ip,
      });
      return v!;
    });
    if (r.status !== 'authorized') {
      const why = explainFiscalError(r.sefazStatus, r.msg);
      throw new UnprocessableEntityException(`Inutilização recusada: ${why.title}. ${r.msg}`);
    }
    return { id: row.id, status: r.status };
  }

  private async voidFocus(
    c: Awaited<ReturnType<FiscalExtraService['creds']>>,
    b: { kind: FiscalKind; series: number; from: number; to: number; reason: string },
  ): Promise<VoidResult> {
    let res: FocusResponse;
    try {
      res = await this.focus.voidRange(c.env, c.token, b.kind, {
        cnpj: c.cnpj,
        serie: String(b.series),
        numero_inicial: String(b.from),
        numero_final: String(b.to),
        justificativa: b.reason,
      });
    } catch (err) {
      throw new ServiceUnavailableException((err as Error).message);
    }
    const r = res.body;
    return {
      status:
        r.status === 'autorizado'
          ? 'authorized'
          : r.status === 'erro_autorizacao'
            ? 'rejected'
            : 'error',
      sefazStatus: r.status_sefaz != null ? String(r.status_sefaz) : null,
      msg:
        r.mensagem_sefaz ??
        ([r.mensagem, ...(r.erros ?? []).map((e) => e.mensagem)].filter(Boolean).join('; ') ||
          `HTTP ${res.http}`),
      protocol: r.protocolo_sefaz != null ? String(r.protocolo_sefaz) : (r.protocolo ?? null),
      xmlPath: r.caminho_xml ?? null,
      proc: null,
    };
  }

  /** Inutilização da série do emissor do Comandou, direto na SEFAZ (XML guardado aqui). */
  private async voidOwn(
    ctx: Ctx,
    b: { kind: FiscalKind; series: number; from: number; to: number; reason: string },
  ): Promise<VoidResult> {
    try {
      const r = await this.emissor.inutilizar(ctx.tenantId, {
        kind: b.kind,
        serie: b.series,
        inicio: b.from,
        fim: b.to,
        motivo: b.reason,
      });
      // Estado sem o serviço (AC, BA e SP): nada a fazer na SEFAZ, o número fica só registrado.
      if (!r.cStat)
        throw new UnprocessableEntityException(
          `${r.xMotivo} Não precisa inutilizar: o número pulado já fica registrado no Comandou.`,
        );
      return {
        status: r.cStat === '102' ? 'authorized' : 'rejected',
        sefazStatus: r.cStat,
        msg: r.xMotivo,
        protocol: r.nProt,
        xmlPath: null,
        proc: r.proc,
      };
    } catch (err) {
      if (err instanceof UnprocessableEntityException) throw err;
      if (err instanceof EmissorNaoConfigurado) throw new UnprocessableEntityException(err.message);
      if (err instanceof EmissorIndisponivel)
        throw new ServiceUnavailableException(
          'A SEFAZ não respondeu agora. Tente de novo em alguns minutos.',
        );
      throw err;
    }
  }

  // ------------------------------------------------------------------ notas recebidas
  /**
   * As notas recebidas vêm direto da SEFAZ (Distribuição de DF-e do Ambiente Nacional) quando o
   * restaurante tem o certificado no Comandou e emite por ele, ou não tem token da Focus. Senão,
   * pela Focus, como sempre.
   */
  private viaSefaz(tenantId: string, s: SettingsRow | undefined): boolean {
    if (!s?.own_cert_set) return false;
    if (s.provider_nfce === 'comandou' || s.provider_nfe === 'comandou') return true;
    return !this.fiscal.token(tenantId, s, s.environment);
  }

  listReceived(ctx: Ctx) {
    return this.db.withTenant(ctx, async (tx) => {
      const rows = await q(
        tx,
        `SELECT id, access_key AS "accessKey", issuer_name AS "issuerName", issuer_document AS "issuerDocument",
                total::text, issued_at AS "issuedAt", situation, manifestation, manifested_at AS "manifestedAt",
                manifest_reason AS "manifestReason", complete OR xml_gz IS NOT NULL AS complete,
                correction_text AS "correctionText", cancelled_at AS "cancelledAt",
                cancel_reason AS "cancelReason", source, created_at AS "createdAt"
           FROM fiscal_received ORDER BY issued_at DESC NULLS LAST LIMIT 1000`,
      );
      const s = await this.fiscal.settingsRow(tx);
      const sefaz = this.viaSefaz(ctx.tenantId, s);
      return {
        rows,
        syncedAt: s?.received_synced_at ?? null,
        environment: s?.environment ?? null,
        via: sefaz ? 'sefaz' : 'focus',
        nextAt:
          sefaz && s?.received_next_at && s.received_next_at.getTime() > Date.now()
            ? s.received_next_at
            : null,
      };
    });
  }

  /** Busca as NF-e novas emitidas contra o CNPJ: na SEFAZ ou na Focus (de 100 em 100). */
  async syncReceived(ctx: Ctx) {
    const own = await this.db.withTenant(ctx, (tx) => this.fiscal.settingsRow(tx));
    if (own && this.viaSefaz(ctx.tenantId, own)) return this.syncSefaz(ctx, own);
    const { s, token, env, cnpj } = await this.creds(ctx);
    let version = Number(s.received_version ?? 0);
    let fetched = 0;
    for (let page = 0; page < 20; page++) {
      let r: Awaited<ReturnType<FocusClient['received']>>;
      try {
        r = await this.focus.received(env, token, cnpj, version);
      } catch (err) {
        throw new ServiceUnavailableException((err as Error).message);
      }
      if (r.http === 401 || r.http === 403)
        throw new UnprocessableEntityException(
          'A Focus NFe recusou o token: a consulta de notas recebidas precisa estar habilitada para a empresa',
        );
      if (r.http >= 400)
        throw new UnprocessableEntityException(
          `A Focus NFe recusou a consulta: ${r.error?.mensagem ?? `HTTP ${r.http}`}`,
        );
      if (!r.rows.length) break;
      await this.db.withTenant(ctx, async (tx) => {
        for (const n of r.rows) await this.upsertReceived(tx, ctx.tenantId, n);
      });
      fetched += r.rows.length;
      const max = r.maxVersion || Math.max(...r.rows.map((n) => n.versao ?? 0));
      if (!max || max <= version) break;
      version = max;
      if (r.rows.length < 100) break;
    }
    await this.db.withTenant(ctx, (tx) =>
      tx.$client.query(
        `UPDATE tenant_fiscal_settings SET received_version = $1, received_synced_at = now()`,
        [version],
      ),
    );
    return { fetched, version, via: 'focus' as const, nextAt: null, message: null };
  }

  /**
   * Distribuição de DF-e: lotes de até 50 documentos a partir do último NSU. Sem documento novo
   * (137), no fim da fila (ultNSU = maxNSU) ou com "consumo indevido" (656), a SEFAZ pede uma hora
   * até a próxima busca: a espera fica gravada e o botão explica até quando.
   */
  private async syncSefaz(ctx: Ctx, s: SettingsRow) {
    const waitUntil = s.received_next_at;
    if (waitUntil && waitUntil.getTime() > Date.now())
      return {
        fetched: 0,
        version: Number(s.received_nsu ?? 0),
        via: 'sefaz' as const,
        nextAt: waitUntil,
        message: `A SEFAZ só deixa buscar de novo depois das ${horaBr(waitUntil)} (sem nota nova, uma busca por hora).`,
      };
    const key = `${s.environment}:${normalizeDocument(s.cnpj ?? '')}`;
    let nsu = s.received_nsu_key === key ? String(s.received_nsu ?? '0') : '0';
    let fetched = 0;
    let nextAt: Date | null = null;
    let message: string | null = null;
    for (let i = 0; i < LOTES_POR_RODADA; i++) {
      let r: Awaited<ReturnType<EmissorProprioService['distribuicao']>>;
      try {
        r = await this.emissor.distribuicao(ctx.tenantId, { ultNSU: nsu });
      } catch (err) {
        sefazErro(err);
      }
      if (r.cStat === '656') {
        nextAt = new Date(Date.now() + ESPERA_DIST_MS);
        message = `A SEFAZ pediu uma pausa nas buscas (consumo indevido): tente depois das ${horaBr(nextAt)}.`;
        break;
      }
      if (r.cStat !== '137' && r.cStat !== '138')
        throw new UnprocessableEntityException(
          `A SEFAZ recusou a busca de notas recebidas: ${r.xMotivo || r.cStat} (${r.cStat})`,
        );
      if (r.docs.length) {
        const docs = r.docs;
        fetched += await this.db.withTenant(ctx, async (tx) => {
          let n = 0;
          for (const d of docs) n += await this.gravarDistribuido(tx, ctx.tenantId, d);
          return n;
        });
      }
      if (BigInt(r.ultNSU) > BigInt(nsu)) nsu = String(BigInt(r.ultNSU));
      if (r.cStat === '137' || BigInt(r.ultNSU) >= BigInt(r.maxNSU)) {
        nextAt = new Date(Date.now() + ESPERA_DIST_MS);
        break;
      }
    }
    await this.db.withTenant(ctx, (tx) =>
      tx.$client.query(
        `UPDATE tenant_fiscal_settings SET received_nsu = $1, received_nsu_key = $2,
                received_next_at = $3, received_synced_at = now()`,
        [nsu, key, nextAt],
      ),
    );
    return { fetched, version: Number(nsu), via: 'sefaz' as const, nextAt, message };
  }

  /** Grava um documento da distribuição (resumo, nota completa ou evento). 1 = mexeu numa nota. */
  private async gravarDistribuido(tx: Tx, tenantId: string, d: DocDistribuido): Promise<number> {
    const lido = lerDocumento(d);
    if (!lido) return 0;
    const nsu = Number(d.nsu) || null;
    if ('nota' in lido) {
      const n = lido.nota;
      await tx.$client.query(
        `INSERT INTO fiscal_received (tenant_id, access_key, issuer_name, issuer_document, total, issued_at,
            situation, complete, nfe_type, source, nsu, xml_gz)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'sefaz',$10,$11)
         ON CONFLICT (tenant_id, access_key) DO UPDATE SET
            issuer_name = coalesce(EXCLUDED.issuer_name, fiscal_received.issuer_name),
            issuer_document = coalesce(EXCLUDED.issuer_document, fiscal_received.issuer_document),
            total = coalesce(EXCLUDED.total, fiscal_received.total),
            issued_at = coalesce(EXCLUDED.issued_at, fiscal_received.issued_at),
            situation = CASE WHEN fiscal_received.situation = 'cancelada' THEN 'cancelada'
                             ELSE EXCLUDED.situation END,
            complete = fiscal_received.complete OR EXCLUDED.complete,
            nfe_type = coalesce(EXCLUDED.nfe_type, fiscal_received.nfe_type),
            source = 'sefaz',
            nsu = greatest(coalesce(fiscal_received.nsu, 0), coalesce(EXCLUDED.nsu, 0)),
            xml_gz = coalesce(EXCLUDED.xml_gz, fiscal_received.xml_gz)`,
        [
          tenantId,
          n.chave,
          n.emitenteNome?.slice(0, 200) ?? null,
          n.emitenteDoc,
          n.vNF && /^\d+(\.\d+)?$/.test(n.vNF) ? n.vNF : null,
          n.dhEmi,
          n.situacao,
          n.completa,
          n.tpNF,
          nsu,
          n.xml ? gzipSync(Buffer.from(n.xml, 'utf8')) : null,
        ],
      );
      return 1;
    }
    const e = lido.evento;
    if (e.tpEvento === '110111' || e.tpEvento === '110112') {
      const r = await tx.$client.query(
        `UPDATE fiscal_received SET situation = 'cancelada', cancelled_at = coalesce($2::timestamptz, now()),
                cancel_reason = coalesce($3, cancel_reason)
          WHERE access_key = $1`,
        [e.chave, e.dhEvento, e.texto?.slice(0, 255) ?? null],
      );
      return r.rowCount ?? 0;
    }
    if (e.tpEvento === '110110') {
      const r = await tx.$client.query(
        `UPDATE fiscal_received SET correction_text = $2 WHERE access_key = $1`,
        [e.chave, e.texto],
      );
      return r.rowCount ?? 0;
    }
    // Manifestação feita em outro sistema: a tela mostra a que a SEFAZ registrou.
    const tipo = (Object.keys(MANIFESTACAO) as ManifestType[]).find(
      (k) => MANIFESTACAO[k].tp === e.tpEvento,
    );
    if (tipo) {
      const r = await tx.$client.query(
        `UPDATE fiscal_received SET manifestation = $2, manifested_at = coalesce($3::timestamptz, now())
          WHERE access_key = $1 AND manifestation IS DISTINCT FROM $2`,
        [e.chave, tipo, e.dhEvento],
      );
      return r.rowCount ?? 0;
    }
    return 0;
  }

  /**
   * Nota completa de uma chave (consChNFe), depois da ciência ou da confirmação. Melhor esforço:
   * sem resposta, a nota fica só com o resumo e a próxima busca traz o XML.
   */
  private async buscarCompleta(ctx: Ctx, chave: string): Promise<string | null> {
    try {
      const r = await this.emissor.distribuicao(ctx.tenantId, { chave });
      if (r.cStat !== '138' || !r.docs.length) return null;
      await this.db.withTenant(ctx, async (tx) => {
        for (const d of r.docs) await this.gravarDistribuido(tx, ctx.tenantId, d);
      });
      return r.docs.find((d) => d.tipo === 'nota')?.xml ?? null;
    } catch {
      return null;
    }
  }

  private async upsertReceived(tx: Tx, tenantId: string, n: FocusReceived) {
    // A chave pode ter letras no lugar do CNPJ do fornecedor (CNPJ alfanumérico).
    if (!ACCESS_KEY_PATTERN.test(n.chave_nfe ?? '')) return;
    const situation = ['autorizada', 'cancelada', 'denegada'].includes(n.situacao ?? '')
      ? n.situacao
      : 'autorizada';
    const manif = ['ciencia', 'confirmacao', 'desconhecimento', 'nao_realizada'].includes(
      n.manifestacao_destinatario ?? '',
    )
      ? n.manifestacao_destinatario
      : null;
    await tx.$client.query(
      `INSERT INTO fiscal_received (tenant_id, access_key, issuer_name, issuer_document, total, issued_at, situation,
          manifestation, complete, version, nfe_type, correction_text, cancelled_at, cancel_reason)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       ON CONFLICT (tenant_id, access_key) DO UPDATE SET
          issuer_name = EXCLUDED.issuer_name, issuer_document = EXCLUDED.issuer_document,
          total = EXCLUDED.total, issued_at = EXCLUDED.issued_at, situation = EXCLUDED.situation,
          manifestation = coalesce(EXCLUDED.manifestation, fiscal_received.manifestation),
          complete = EXCLUDED.complete, version = EXCLUDED.version, nfe_type = EXCLUDED.nfe_type,
          correction_text = EXCLUDED.correction_text, cancelled_at = EXCLUDED.cancelled_at,
          cancel_reason = EXCLUDED.cancel_reason`,
      [
        tenantId,
        n.chave_nfe,
        n.nome_emitente ?? null,
        n.documento_emitente ?? null,
        n.valor_total ?? null,
        n.data_emissao ?? null,
        situation,
        manif,
        n.nfe_completa === true || n.nfe_completa === 'true',
        n.versao ?? 0,
        n.tipo_nfe ?? null,
        n.carta_correcao ?? null,
        n.data_cancelamento ?? null,
        n.justificativa_cancelamento ?? null,
      ],
    );
  }

  async manifest(ctx: Ctx, id: string, tipo: ManifestType, reason: string | null) {
    if (tipo === 'nao_realizada' && (!reason || reason.length < 15))
      throw new UnprocessableEntityException(
        'Para "operação não realizada" escreva a justificativa (15 caracteres ou mais)',
      );
    const { n, s } = await this.db.withTenant(ctx, async (tx) => ({
      n: await one<{ access_key: string; complete: boolean }>(
        tx,
        `SELECT access_key, complete OR xml_gz IS NOT NULL AS complete FROM fiscal_received WHERE id = $1`,
        [id],
      ),
      s: await this.fiscal.settingsRow(tx),
    }));
    if (!n) throw new NotFoundException('Nota recebida não encontrada');
    let protocol: string | null = null;
    let procXml: string | null = null;
    const sefaz = this.viaSefaz(ctx.tenantId, s);
    if (sefaz) {
      // Direto no Ambiente Nacional, assinado com o certificado do restaurante.
      let r: Awaited<ReturnType<EmissorProprioService['manifestar']>>;
      try {
        r = await this.emissor.manifestar(ctx.tenantId, n.access_key, tipo, reason);
      } catch (err) {
        sefazErro(err);
      }
      if (!r.ok)
        throw new UnprocessableEntityException(
          `Manifestação recusada pela SEFAZ: ${r.xMotivo || r.cStat} (${r.cStat})`,
        );
      protocol = r.nProt;
      procXml = r.procXml;
    } else {
      const { token, env } = await this.creds(ctx);
      let res: FocusResponse;
      try {
        res = await this.focus.manifest(env, token, n.access_key, tipo, reason ?? undefined);
      } catch (err) {
        throw new ServiceUnavailableException((err as Error).message);
      }
      const msg = res.body.mensagem_sefaz ?? res.body.mensagem ?? '';
      const ok =
        res.http < 300 &&
        (res.body.status === 'evento_registrado' ||
          res.body.status_sefaz == 135 ||
          /registrad|duplicidade/i.test(msg) ||
          !res.body.status);
      if (!ok)
        throw new UnprocessableEntityException(
          `Manifestação recusada: ${msg || res.body.mensagem || `HTTP ${res.http}`}`,
        );
    }
    await this.db.withTenant(ctx, async (tx) => {
      await tx.$client.query(
        `UPDATE fiscal_received SET manifestation = $2, manifested_at = now(), manifest_reason = $3,
                manifest_protocol = coalesce($4, manifest_protocol),
                manifest_xml_gz = coalesce($5, manifest_xml_gz)
          WHERE id = $1`,
        [
          id,
          tipo,
          reason,
          protocol && /^[0-9]{1,20}$/.test(protocol) ? protocol : null,
          procXml ? gzipSync(Buffer.from(procXml, 'utf8')) : null,
        ],
      );
      await this.audit.record(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'fiscal.received_manifested',
        entity: 'fiscal_received',
        entityId: id,
        data: { tipo, reason, via: sefaz ? 'sefaz' : 'focus' },
        ip: ctx.ip,
      });
    });
    // Ciência ou confirmação liberam a nota completa: já tenta baixar (falha não atrapalha).
    if (sefaz && !n.complete && (tipo === 'ciencia' || tipo === 'confirmacao'))
      await this.buscarCompleta(ctx, n.access_key);
    return { ok: true, manifestation: tipo };
  }

  /**
   * XML ou DANFE (PDF) de uma nota recebida. Da SEFAZ: o nfeProc guardado (ou baixado agora pela
   * chave) e o DANFE montado dele; da Focus, baixado com o token do restaurante.
   */
  async receivedFile(ctx: Ctx, id: string, ext: 'xml' | 'pdf') {
    const { n, s } = await this.db.withTenant(ctx, async (tx) => ({
      n: await one<{ access_key: string; situation: string; xml_gz: Buffer | null }>(
        tx,
        `SELECT access_key, situation, xml_gz FROM fiscal_received WHERE id = $1`,
        [id],
      ),
      s: await this.fiscal.settingsRow(tx),
    }));
    if (!n) throw new NotFoundException('Nota recebida não encontrada');
    const sefaz = this.viaSefaz(ctx.tenantId, s);
    let xml = n.xml_gz ? gunzipSync(n.xml_gz).toString('utf8') : null;
    if (!xml && sefaz) xml = await this.buscarCompleta(ctx, n.access_key);
    if (xml) {
      if (ext === 'xml')
        return {
          type: 'application/xml; charset=utf-8',
          data: Buffer.from(xml, 'utf8'),
          name: `${n.access_key}.xml`,
        };
      try {
        const pdf = await danfeDoXml(xml, { cancelada: n.situation === 'cancelada' });
        return { type: 'application/pdf', data: Buffer.from(pdf), name: `${n.access_key}.pdf` };
      } catch {
        throw new UnprocessableEntityException('O XML desta nota não deu para virar DANFE');
      }
    }
    if (sefaz)
      throw new NotFoundException(
        'A SEFAZ ainda não liberou a nota completa: dê "ciência" na nota e tente de novo em alguns minutos',
      );
    const { token, env } = await this.creds(ctx);
    const f = await this.focus.receivedFile(env, token, n.access_key, ext).catch(() => null);
    if (!f)
      throw new NotFoundException(
        'Arquivo ainda não disponível: dê "ciência" na nota para a SEFAZ liberar o XML completo',
      );
    return { ...f, name: `${n.access_key}.${ext}` };
  }

  // ------------------------------------------------------------------ NCM
  /**
   * NCMs comuns do cardápio e a tabela oficial guardada no Comandou (baixada do Siscomex). A Focus
   * só entra se a tabela ainda não chegou e o restaurante tem token dela.
   */
  async ncms(ctx: Ctx, query: string) {
    const term = fold(query.trim());
    const local = COMMON_NCMS.filter(
      ([c, l]) => !term || c.startsWith(term.replace(/\D/g, '') || '#') || fold(l).includes(term),
    ).map(([code, label]) => ({ code, description: label.split(' · ')[1] ?? label }));
    if (term.length < 3) return local;
    const seen = new Set(local.map((l) => l.code));
    const extra = (rows: { code: string; description: string }[]) =>
      rows.filter((r) => /^[0-9]{8}$/.test(r.code) && !seen.has(r.code)).slice(0, 40);
    const oficial = await this.ncm.search(query.trim()).catch(() => []);
    if (oficial.length) return [...local, ...extra(oficial)];
    try {
      const s = await this.db.withTenant(ctx, (tx) => this.fiscal.settingsRow(tx));
      const token = s ? this.fiscal.token(ctx.tenantId, s, s.environment) : null;
      if (!token || !s) return local;
      const remote = await this.focus.ncms(s.environment, token, query.trim());
      return [
        ...local,
        ...extra(
          remote.map((r) => ({
            code: r.codigo ?? '',
            description: r.descricao_completa ?? r.descricao ?? '',
          })),
        ),
      ];
    } catch {
      return local;
    }
  }
}
