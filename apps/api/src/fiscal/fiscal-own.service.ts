import {
  ConflictException,
  Inject,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { normalizeDocument } from '@comandou/shared';
import { isUf, UF_IBGE, type Uf } from '@comandou/shared/sefaz';
import { AuditService } from '../audit/audit.service';
import type { Ctx } from '../common/context';
import { seal } from '../common/secret-box';
import { one } from '../common/sql';
import { ENV, Env } from '../config/env';
import { DatabaseService, Tx } from '../database/database.service';
import { PlanService } from '../plans/plan.service';
import { CepService } from '../store/cep.service';
import { abrirPfx, CertificadoInvalido } from './emissor/assinatura';
import { type CscGuardado, SEGREDO } from './emissor/segredos';
import type { FiscalCompany } from './fiscal.service';

type Ambiente = 'homologacao' | 'producao';

interface Row {
  cnpj: string | null;
  company: Partial<FiscalCompany> | null;
  mode: 'own' | 'managed';
  focus_company_id: string | null;
  provider_nfce: 'focus' | 'comandou';
  provider_nfe: 'focus' | 'comandou';
}

/**
 * Configuração do emissor do Comandou pelo restaurante (Fiscal › Configuração › Emissor do
 * Comandou): empresa sem a Focus, código IBGE, certificado A1 e CSC. Certificado, senha e CSC
 * entram cifrados com a INTEGRATIONS_KEY (contexto preso ao restaurante) e nunca voltam: a tela
 * só sabe se foram enviados. Nada disso vai para log, auditoria ou IA.
 */
@Injectable()
export class FiscalOwnService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly plans: PlanService,
    private readonly cep: CepService,
  ) {}

  private key() {
    if (!this.env.INTEGRATIONS_KEY)
      throw new UnprocessableEntityException(
        'Servidor sem INTEGRATIONS_KEY: não é possível guardar o certificado com segurança',
      );
    return this.env.INTEGRATIONS_KEY;
  }

  /** Abre (ou cria) a linha travada para mudar. */
  private async row(tx: Tx, tenantId: string): Promise<Row> {
    await this.plans.assertFeature(tx, 'fiscal');
    await tx.$client.query(
      `INSERT INTO tenant_fiscal_settings (tenant_id) VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING`,
      [tenantId],
    );
    return (await one<Row>(
      tx,
      `SELECT cnpj, company, mode, focus_company_id, provider_nfce, provider_nfe
         FROM tenant_fiscal_settings FOR UPDATE`,
    ))!;
  }

  private async record(tx: Tx, ctx: Ctx, action: string, data: Record<string, unknown> = {}) {
    await this.audit.record(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action,
      entity: 'tenant_fiscal_settings',
      entityId: ctx.tenantId,
      data,
      ip: ctx.ip,
    });
  }

  /**
   * Dados da empresa guardados só no Comandou (sem cadastrar na Focus). Empresa cadastrada na
   * Focus pelo Comandou muda pela aba Empresa, para os dois lados não ficarem diferentes.
   */
  async saveCompany(ctx: Ctx, b: { cnpj: string; company: FiscalCompany }) {
    await this.db.withTenant(ctx, async (tx) => {
      const r = await this.row(tx, ctx.tenantId);
      if (r.mode === 'managed' && r.focus_company_id)
        throw new ConflictException(
          'Os dados da empresa vêm do cadastro na Focus NFe: mude pela aba Empresa',
        );
      const company = { ...(r.company ?? {}), ...b.company, numeracao: r.company?.numeracao };
      await tx.$client.query(
        `UPDATE tenant_fiscal_settings SET cnpj = $1, company = $2, updated_by = $3, updated_at = now()`,
        [b.cnpj, JSON.stringify(company), ctx.userId],
      );
      await this.record(tx, ctx, 'fiscal.own_company_saved', {
        cnpj: b.cnpj,
        uf: b.company.uf,
        municipio: b.company.municipio,
      });
    });
  }

  /** Código IBGE do município: o informado, ou achado pelo CEP da empresa. */
  async saveIbge(ctx: Ctx, b: { code?: string | null }) {
    const cur = await this.db.withTenant(ctx, async (tx) => {
      await this.plans.assertFeature(tx, 'fiscal');
      return one<{ company: Partial<FiscalCompany> | null }>(
        tx,
        `SELECT company FROM tenant_fiscal_settings`,
      );
    });
    let code = b.code ?? null;
    if (!code) {
      const cepRaw = String(cur?.company?.cep ?? '');
      if (!cepRaw)
        throw new UnprocessableEntityException(
          'Salve o CEP da empresa antes de buscar o município',
        );
      code = await this.cep.ibgeOf(cepRaw).catch(() => null);
      if (!code)
        throw new UnprocessableEntityException(
          'Não achamos o município pelo CEP agora: digite o código IBGE (7 números)',
        );
    }
    const uf = String(cur?.company?.uf ?? '').toUpperCase();
    if (isUf(uf) && Number(code.slice(0, 2)) !== UF_IBGE[uf as Uf])
      throw new UnprocessableEntityException(
        `O código ${code} não é de um município de ${uf}: confira o código IBGE`,
      );
    await this.db.withTenant(ctx, async (tx) => {
      await this.row(tx, ctx.tenantId);
      await tx.$client.query(
        `UPDATE tenant_fiscal_settings SET ibge_code = $1, updated_by = $2, updated_at = now()`,
        [code, ctx.userId],
      );
      await this.record(tx, ctx, 'fiscal.own_ibge_saved', { ibge: code, byCep: !b.code });
    });
  }

  /**
   * Certificado A1: abre na memória para conferir a senha, o CNPJ e a validade, e guarda o
   * arquivo e a senha cifrados. Nada do certificado sai daqui além da validade e do titular.
   */
  async saveCertificate(ctx: Ctx, b: { base64: string; password: string }) {
    const key = this.key();
    let cert: ReturnType<typeof abrirPfx>;
    try {
      cert = abrirPfx(Buffer.from(b.base64, 'base64'), b.password);
    } catch (err) {
      throw new UnprocessableEntityException(
        err instanceof CertificadoInvalido
          ? err.message
          : 'Não foi possível abrir o certificado: confira o arquivo e a senha.',
      );
    }
    if (cert.validoAte.getTime() < Date.now())
      throw new UnprocessableEntityException(
        `Este certificado venceu em ${cert.validoAte.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}: envie o certificado novo`,
      );
    await this.db.withTenant(ctx, async (tx) => {
      const r = await this.row(tx, ctx.tenantId);
      if (!r.cnpj)
        throw new UnprocessableEntityException(
          'Salve o CNPJ da empresa antes de enviar o certificado',
        );
      if (cert.cnpj && cert.cnpj !== normalizeDocument(r.cnpj))
        throw new UnprocessableEntityException(
          'Este certificado é de outro CNPJ: envie o certificado da empresa que emite a nota',
        );
      await tx.$client.query(
        `UPDATE tenant_fiscal_settings
            SET own_cert_enc = $1, own_cert_password_enc = $2, own_cert_valid_until = $3,
                own_cert_subject = $4, own_cert_updated_at = now(), updated_by = $5, updated_at = now()`,
        [
          seal(key, b.base64, SEGREDO.certificado(ctx.tenantId)),
          seal(key, b.password, SEGREDO.senha(ctx.tenantId)),
          cert.validoAte,
          cert.titular.slice(0, 200) || null,
          ctx.userId,
        ],
      );
      await this.record(tx, ctx, 'fiscal.own_certificate_saved', {
        validUntil: cert.validoAte.toISOString(),
      });
    });
  }

  /** Tira o certificado (nunca com o emissor do Comandou em uso: as notas parariam). */
  async removeCertificate(ctx: Ctx) {
    await this.db.withTenant(ctx, async (tx) => {
      const r = await this.row(tx, ctx.tenantId);
      if (r.provider_nfce === 'comandou' || r.provider_nfe === 'comandou')
        throw new ConflictException(
          'As notas saem pelo emissor do Comandou: envie o certificado novo em vez de remover',
        );
      await tx.$client.query(
        `UPDATE tenant_fiscal_settings
            SET own_cert_enc = NULL, own_cert_password_enc = NULL, own_cert_valid_until = NULL,
                own_cert_subject = NULL, own_cert_updated_at = now(), updated_by = $1, updated_at = now()`,
        [ctx.userId],
      );
      await this.record(tx, ctx, 'fiscal.own_certificate_removed');
    });
  }

  /** CSC da NFC-e de um ambiente (id e código), cifrado. */
  async saveCsc(ctx: Ctx, b: { environment: Ambiente; id: string; code: string }) {
    const key = this.key();
    const value: CscGuardado = { id: b.id, csc: b.code };
    const col = b.environment === 'producao' ? 'own_csc_prod_enc' : 'own_csc_homolog_enc';
    await this.db.withTenant(ctx, async (tx) => {
      await this.row(tx, ctx.tenantId);
      await tx.$client.query(
        `UPDATE tenant_fiscal_settings SET ${col} = $1, updated_by = $2, updated_at = now()`,
        [seal(key, JSON.stringify(value), SEGREDO.csc(ctx.tenantId, b.environment)), ctx.userId],
      );
      await this.record(tx, ctx, 'fiscal.own_csc_saved', { environment: b.environment });
    });
  }

  async removeCsc(ctx: Ctx, b: { environment: Ambiente }) {
    const col = b.environment === 'producao' ? 'own_csc_prod_enc' : 'own_csc_homolog_enc';
    await this.db.withTenant(ctx, async (tx) => {
      await this.row(tx, ctx.tenantId);
      await tx.$client.query(
        `UPDATE tenant_fiscal_settings SET ${col} = NULL, updated_by = $1, updated_at = now()`,
        [ctx.userId],
      );
      await this.record(tx, ctx, 'fiscal.own_csc_removed', { environment: b.environment });
    });
  }
}
