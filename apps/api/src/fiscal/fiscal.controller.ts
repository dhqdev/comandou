import { Throttle } from '@nestjs/throttler';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { ctxOf } from '../common/context';
import {
  AllowWhenBlocked,
  CurrentTenant,
  CurrentUser,
  RequirePermission,
} from '../common/decorators';
import { cnpjText, optionalAccessKey, optionalCnpj, optionalDocument } from '../common/schemas';
import { ZodPipe } from '../common/zod.pipe';
import type { AuthenticatedUser, ResolvedTenant } from '../tenancy/tenant.types';
import { FiscalExtraService } from './fiscal-extra.service';
import { FiscalRulesService } from './fiscal-rules.service';
import { FiscalService } from './fiscal.service';
import { FiscalOwnService } from './fiscal-own.service';

/** Evento do XML a baixar (cancelamento ou carta de correção) e a sequência dele. */
const OwnXmlQuery = z.object({
  evento: z.enum(['110111', '110110', '110112']).optional(),
  seq: z.coerce.number().int().min(1).max(20).optional(),
});

const digits = (n: string, msg: string) => z.string().regex(new RegExp(`^[0-9]{${n}}$`), msg);

/** Alíquota efetiva do Simples (até 4 casas, abaixo de 100%); vazio apaga. */
const simplesRate = z
  .string()
  .trim()
  .transform((v) => v.replace(',', '.'))
  .pipe(z.string().regex(/^(\d{1,2}(\.\d{1,4})?)?$/, 'Alíquota em %, com até 4 casas (ex.: 3,95)'))
  .nullable()
  .transform((v) => v || null);

const Settings = z
  .object({
    enabled: z.boolean(),
    environment: z.enum(['homologacao', 'producao']),
    cnpj: cnpjText.nullable(),
    token: z.string().trim().min(8).max(200).regex(/^\S+$/, 'token sem espaços').nullable(),
    tokenHomolog: z.string().trim().min(8).max(200).regex(/^\S+$/, 'token sem espaços').nullable(),
    tokenProd: z.string().trim().min(8).max(200).regex(/^\S+$/, 'token sem espaços').nullable(),
    defaultCfop: digits('4', 'CFOP com 4 dígitos'),
    defaultCode: digits('2,3', 'CSOSN/CST com 2 ou 3 dígitos'),
    defaultNcm: digits('8', 'NCM com 8 dígitos').nullable(),
    confirmProduction: z.boolean(),
    mode: z.enum(['own', 'managed']),
    nfeEnabled: z.boolean(),
    nfceNature: z
      .string()
      .trim()
      .min(1)
      .max(60)
      .transform((v) => v.toUpperCase()),
    nfeNature: z
      .string()
      .trim()
      .min(1)
      .max(60)
      .transform((v) => v.toUpperCase()),
    additionalInfo: z
      .string()
      .trim()
      .max(2000)
      .nullable()
      .transform((v) => v || null),
    autoEmitNfce: z.boolean(),
    emailCustomer: z.boolean(),
    printNfce: z.boolean(),
    contingencyOffline: z.boolean(),
    /** CNPJ da credenciadora da maquininha (Stone, Cielo, Rede, PagBank…); null apaga. */
    cardAcquirer: optionalCnpj,
    pixKind: z.enum(['static', 'dynamic']),
    cardDetails: z.boolean(),
    /** Reforma tributária do Simples (NT 2026.005): tpRegimeIBSCBS, cAtivSN, pIBSSN e pCBSSN. */
    ibsCbsRegime: z.enum(['1', '2', '3', '4']).nullable(),
    simplesActivity: z.enum(['01', '02', '03', '04', '90']),
    simplesIbsRate: simplesRate,
    simplesCbsRate: simplesRate,
  })
  .partial();

/** Só os campos da reforma tributária (o contador também salva). */
const TaxReformBody = z
  .object({
    ibsCbsRegime: z.enum(['1', '2', '3', '4']).nullable(),
    simplesActivity: z.enum(['01', '02', '03', '04', '90']),
    simplesIbsRate: simplesRate,
    simplesCbsRate: simplesRate,
  })
  .partial();

/** CNPJ do restaurante (o novo, desde 07/2026, pode ter letras). */
const cnpjField = cnpjText;
const text = (max: number) => z.string().trim().min(1).max(max);
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

const Csc = z.object({
  id: z
    .string()
    .trim()
    .regex(/^[0-9]{1,6}$/, 'Identificador do CSC só com números'),
  csc: z.string().trim().min(16, 'CSC com pelo menos 16 caracteres').max(36),
});

const Company = z.object({
  cnpj: cnpjField,
  company: z.object({
    nome: text(120),
    nomeFantasia: optText(120),
    inscricaoEstadual: z
      .string()
      .transform((v) => v.replace(/\D/g, ''))
      .pipe(z.string().regex(/^[0-9]{2,14}$/, 'Inscrição estadual só com números')),
    inscricaoMunicipal: optText(20),
    regimeTributario: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
    logradouro: text(120),
    numero: text(60),
    complemento: optText(60),
    bairro: text(60),
    municipio: text(60),
    uf: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/, 'UF com 2 letras'),
    cep: z
      .string()
      .transform((v) => v.replace(/\D/g, ''))
      .pipe(digits('8', 'CEP com 8 dígitos')),
    email: z.string().trim().email('E-mail inválido').max(120).nullish().or(z.literal('')),
    telefone: optText(20),
    contabilidade: optionalDocument(false),
    numeracao: z
      .object({
        nfceSerie: z.number().int().min(0).max(999).nullish(),
        nfceProximo: z.number().int().min(1).max(999_999_999).nullish(),
        nfeSerie: z.number().int().min(0).max(999).nullish(),
        nfeProximo: z.number().int().min(1).max(999_999_999).nullish(),
      })
      .nullish(),
  }),
  certificate: z
    .object({
      // .pfx de certificado A1 costuma ter de 3 a 10 KB; 120 KB em base64 é folga de sobra.
      base64: z
        .string()
        .max(120_000, 'Arquivo de certificado grande demais')
        .regex(/^[A-Za-z0-9+/=\s]+$/, 'Certificado inválido')
        .transform((v) => v.replace(/\s/g, '')),
      password: z.string().min(1, 'Informe a senha do certificado').max(100),
    })
    .optional(),
  csc: z.object({ homologacao: Csc.optional(), producao: Csc.optional() }).optional(),
});

/** Emissor do Comandou: empresa só no Comandou (sem a Focus), sem certificado nem numeração. */
const OwnCompany = Company.pick({ cnpj: true }).extend({
  company: Company.shape.company.omit({ numeracao: true }),
});
const OwnCertificate = z.object({
  // .pfx de certificado A1 costuma ter de 3 a 10 KB; 120 KB em base64 é folga de sobra.
  base64: z
    .string()
    .min(100, 'Escolha o arquivo do certificado')
    .max(120_000, 'Arquivo de certificado grande demais')
    .regex(/^[A-Za-z0-9+/=\s]+$/, 'Certificado inválido')
    .transform((v) => v.replace(/\s/g, '')),
  password: z.string().min(1, 'Informe a senha do certificado').max(100),
});
const Ambiente = z.enum(['homologacao', 'producao']);
const OwnCsc = z.object({
  environment: Ambiente,
  id: z
    .string()
    .trim()
    .regex(/^[0-9]{1,6}$/, 'Identificador do CSC só com números'),
  code: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9]{16,36}$/, 'O CSC tem de 16 a 36 letras e números'),
});
const OwnCscRemove = z.object({ environment: Ambiente });
const OwnIbge = z.object({
  code: digits('7', 'O código IBGE tem 7 números').nullish(),
});

const STATUSES = [
  'draft',
  'pending',
  'processing',
  'authorized',
  'rejected',
  'error',
  'cancelling',
  'cancelled',
  'discarded',
] as const;
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'data AAAA-MM-DD');
const ListQuery = z.object({
  orderId: z.string().uuid().optional(),
  status: z.enum(STATUSES).optional(),
  kind: z.enum(['nfce', 'nfe']).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(50),
});
const ExportQuery = z.object({
  status: z.enum(['authorized', 'cancelled']).optional(),
  kind: z.enum(['nfce', 'nfe']).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
});
const docDigits = (n: number) =>
  z
    .string()
    .transform((v) => v.replace(/\D/g, ''))
    .pipe(z.string().regex(new RegExp(`^([0-9]{${n}})?$`), `${n} dígitos`))
    .nullish()
    .transform((v) => v || null);
const Recipient = z.object({
  name: optText(60),
  cpf: docDigits(11),
  cnpj: optionalCnpj,
  ie: z
    .string()
    .trim()
    .toUpperCase()
    .max(14)
    .nullish()
    .transform((v) => (v ? (v === 'ISENTO' ? v : v.replace(/\D/g, '')) : null)),
  ieIndicator: z.union([z.literal(1), z.literal(2), z.literal(9)]).nullish(),
  email: z
    .string()
    .trim()
    .email('E-mail inválido')
    .max(120)
    .nullish()
    .or(z.literal(''))
    .transform((v) => v || null),
  phone: optText(20),
  street: optText(60),
  number: optText(60),
  complement: optText(60),
  district: optText(60),
  city: optText(60),
  state: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^([A-Z]{2})?$/, 'UF com 2 letras')
    .nullish()
    .transform((v) => v || null),
  cep: docDigits(8),
});
const NfceBody = z
  .object({ cpf: docDigits(11), cnpj: optionalCnpj, name: optText(60) })
  .partial()
  .default({});
const NfeBody = z.object({ customerId: z.string().uuid().nullish() }).default({});
const DocPatch = z
  .object({
    recipient: Recipient.nullable(),
    customerId: z.string().uuid().nullable(),
    operation: z
      .object({
        nature: z
          .string()
          .trim()
          .min(1)
          .max(60)
          .transform((v) => v.toUpperCase()),
        purpose: z.enum(['1', '2', '3', '4']),
        presence: z.enum(['0', '1', '2', '3', '4', '5', '9']),
        finalConsumer: z.boolean(),
        freight: z.enum(['0', '1', '2', '3', '4', '9']),
        info: optText(2000),
        referencedKey: optionalAccessKey,
        lineRules: z.record(z.string().uuid(), z.string().uuid()),
      })
      .partial(),
  })
  .partial()
  .refine((o) => Object.keys(o).length > 0, 'nada para atualizar');
const Discard = z.object({ reason: optText(255) }).default({ reason: null });
const Correction = z.object({
  text: z.string().trim().min(15, 'Carta de correção com pelo menos 15 caracteres').max(1000),
});
const Email = z.object({
  emails: z.array(z.string().trim().email('E-mail inválido')).min(1).max(5),
});
const pctField = (max = 100) =>
  z
    .union([z.string(), z.number()])
    .transform((v) => String(v).replace(',', '.').trim())
    .pipe(z.string().regex(/^(\d{1,3})(\.\d{1,4})?$/, 'percentual inválido'))
    .refine((v) => Number(v) <= max, `até ${max}%`)
    .nullable();
const Rule = z.object({
  code: z
    .string()
    .trim()
    .max(20)
    .nullish()
    .transform((v) => (v ? v.toUpperCase() : undefined)),
  name: text(80),
  scope: z.enum(['all', 'nfce', 'nfe']),
  active: z.boolean(),
  isDefault: z.boolean(),
  cfop: digits('4', 'CFOP com 4 dígitos'),
  cfopInterstate: digits('4', 'CFOP com 4 dígitos').nullable(),
  icmsCst: digits('2,3', 'CST com 2 dígitos ou CSOSN com 3'),
  icmsOrigin: z.number().int().min(0).max(8),
  icmsRate: pctField(),
  icmsBaseReduction: pctField(),
  pisCst: digits('2', 'CST do PIS com 2 dígitos'),
  pisRate: pctField(),
  cofinsCst: digits('2', 'CST da COFINS com 2 dígitos'),
  cofinsRate: pctField(),
  ipiCst: digits('2', 'CST do IPI com 2 dígitos').nullable(),
  ipiRate: pctField(),
  ibsCbsCst: digits('3', 'CST do IBS/CBS com 3 dígitos').nullable(),
  ibsCbsClass: digits('6', 'Classificação tributária com 6 dígitos').nullable(),
  cbsRate: pctField(),
  ibsUfRate: pctField(),
  ibsMunRate: pctField(),
  benefitCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{8,10}$/, 'cBenef com 8 a 10 letras/números')
    .nullable(),
  approxTaxRate: pctField(),
  notes: optText(500),
});
const RuleCreate = Rule.partial().required({ name: true, cfop: true, icmsCst: true });
const RulePatch = Rule.partial().refine((o) => Object.keys(o).length > 0, 'nada para atualizar');
const NcmRule = z.object({ ruleId: z.string().uuid().nullable() });
const RuleLinks = z.object({
  productIds: z.array(z.string().uuid()).max(2000).optional(),
  ncms: z.array(digits('8', 'NCM com 8 dígitos')).max(500).optional(),
});
const ncmParam = z
  .string()
  .transform((v) => v.replace(/\D/g, ''))
  .pipe(digits('8', 'NCM com 8 dígitos'));
const VoidBody = z.object({
  kind: z.enum(['nfce', 'nfe']),
  series: z.coerce.number().int().min(0).max(999),
  from: z.coerce.number().int().min(1).max(999_999_999),
  to: z.coerce.number().int().min(1).max(999_999_999),
  reason: z.string().trim().min(15, 'Justificativa com pelo menos 15 caracteres').max(255),
});
const Manifest = z.object({
  tipo: z.enum(['ciencia', 'confirmacao', 'desconhecimento', 'nao_realizada']),
  reason: optText(255),
});
const Cancel = z.object({
  // A SEFAZ exige justificativa de 15 a 255 caracteres.
  reason: z.string().trim().min(15, 'Justificativa com pelo menos 15 caracteres').max(255),
});

/** Nota fiscal ao consumidor (NFC-e). O restaurante vem sempre do Host, nunca do corpo. */
/** Bloqueio por cobrança não trava o que termina a venda já feita (só pedidos novos). */
@AllowWhenBlocked()
@Controller({ version: '1' })
export class FiscalController {
  constructor(
    private readonly fiscal: FiscalService,
    private readonly rules: FiscalRulesService,
    private readonly extra: FiscalExtraService,
    private readonly own: FiscalOwnService,
  ) {}

  /** Reforma tributária do Simples (NT 2026.005) e o IBS/CBS do regime normal: dono e contador. */
  @Get('fiscal/tax-reform')
  @RequirePermission('fiscal:manage', 'fiscal:rules')
  taxReform(@CurrentTenant() t: ResolvedTenant, @CurrentUser() u: AuthenticatedUser) {
    return this.fiscal.taxReform(ctxOf(t, u));
  }

  @Put('fiscal/tax-reform')
  @RequirePermission('fiscal:manage', 'fiscal:rules')
  saveTaxReform(
    @Body(new ZodPipe(TaxReformBody)) b: z.infer<typeof TaxReformBody>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.fiscal.saveTaxReform(ctxOf(t, u, req), b);
  }

  @Get('fiscal/settings')
  @RequirePermission('fiscal:manage')
  settings(@CurrentTenant() t: ResolvedTenant, @CurrentUser() u: AuthenticatedUser) {
    return this.fiscal.getSettings(ctxOf(t, u));
  }

  @Put('fiscal/settings')
  @RequirePermission('fiscal:manage')
  save(
    @Body(new ZodPipe(Settings)) b: z.infer<typeof Settings>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.fiscal.saveSettings(ctxOf(t, u, req), b);
  }

  /** Cadastro guiado: envia empresa, certificado A1 e CSC para a Focus NFe (modo revenda). */
  @Put('fiscal/company')
  @RequirePermission('fiscal:manage')
  company(
    @Body(new ZodPipe(Company)) b: z.infer<typeof Company>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.fiscal.saveCompany(ctxOf(t, u, req), {
      ...b,
      company: { ...b.company, email: b.company.email || null },
    });
  }

  /** Busca a empresa na Focus NFe e atualiza tokens e validade do certificado. */
  @Post('fiscal/company/sync')
  @HttpCode(200)
  @RequirePermission('fiscal:manage')
  syncCompany(
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.fiscal.syncCompany(ctxOf(t, u, req));
  }

  // ---------------------------------------------------------- emissor do Comandou (0.375)
  // Certificado, senha e CSC entram cifrados e nunca voltam: a resposta é a configuração de
  // sempre, que só diz se foram enviados.

  @Put('fiscal/own/company')
  @RequirePermission('fiscal:manage')
  async ownCompany(
    @Body(new ZodPipe(OwnCompany)) b: z.infer<typeof OwnCompany>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    const ctx = ctxOf(t, u, req);
    await this.own.saveCompany(ctx, {
      cnpj: b.cnpj,
      company: { ...b.company, email: b.company.email || null },
    });
    return this.fiscal.getSettings(ctx);
  }

  @Put('fiscal/own/ibge')
  @RequirePermission('fiscal:manage')
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  async ownIbge(
    @Body(new ZodPipe(OwnIbge)) b: z.infer<typeof OwnIbge>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    const ctx = ctxOf(t, u, req);
    await this.own.saveIbge(ctx, b);
    return this.fiscal.getSettings(ctx);
  }

  @Put('fiscal/own/certificate')
  @RequirePermission('fiscal:manage')
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  async ownCertificate(
    @Body(new ZodPipe(OwnCertificate)) b: z.infer<typeof OwnCertificate>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    const ctx = ctxOf(t, u, req);
    await this.own.saveCertificate(ctx, b);
    return this.fiscal.getSettings(ctx);
  }

  @Post('fiscal/own/certificate/remove')
  @HttpCode(200)
  @RequirePermission('fiscal:manage')
  async ownCertificateRemove(
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    const ctx = ctxOf(t, u, req);
    await this.own.removeCertificate(ctx);
    return this.fiscal.getSettings(ctx);
  }

  @Put('fiscal/own/csc')
  @RequirePermission('fiscal:manage')
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  async ownCsc(
    @Body(new ZodPipe(OwnCsc)) b: z.infer<typeof OwnCsc>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    const ctx = ctxOf(t, u, req);
    await this.own.saveCsc(ctx, b);
    return this.fiscal.getSettings(ctx);
  }

  @Post('fiscal/own/csc/remove')
  @HttpCode(200)
  @RequirePermission('fiscal:manage')
  async ownCscRemove(
    @Body(new ZodPipe(OwnCscRemove)) b: z.infer<typeof OwnCscRemove>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    const ctx = ctxOf(t, u, req);
    await this.own.removeCsc(ctx, b);
    return this.fiscal.getSettings(ctx);
  }

  @Get('fiscal/cnpj/:cnpj')
  @RequirePermission('fiscal:manage')
  cnpj(@Param('cnpj', new ZodPipe(cnpjField)) cnpj: string) {
    return this.fiscal.lookupCnpj(cnpj);
  }

  @Get('fiscal/documents')
  @RequirePermission('fiscal:read', 'fiscal:emit', 'fiscal:manage')
  list(
    @Query(new ZodPipe(ListQuery)) f: z.infer<typeof ListQuery>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.fiscal.list(ctxOf(t, u), f);
  }

  /** XMLs das notas do período num .zip (para o contador). */
  @Get('fiscal/xml-export')
  @RequirePermission('fiscal:read', 'fiscal:emit', 'fiscal:manage')
  @Throttle({ default: { ttl: 60_000, limit: 4 } })
  async exportXml(
    @Query(new ZodPipe(ExportQuery)) f: z.infer<typeof ExportQuery>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const out = await this.fiscal.exportXml(ctxOf(t, u), f);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${out.name}"`);
    res.setHeader('X-Xml-Count', String(out.count));
    res.setHeader('X-Xml-Missing', String(out.missing));
    res.send(out.data);
  }

  @Get('fiscal/documents/:id')
  @RequirePermission('fiscal:read', 'fiscal:emit', 'fiscal:manage')
  get(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('full') full: string | undefined,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return full ? this.fiscal.detail(ctxOf(t, u), id) : this.fiscal.get(ctxOf(t, u), id);
  }

  /** XML de uma nota do emissor próprio (ou de um evento dela), guardado no banco do restaurante. */
  @Get('fiscal/documents/:id/xml')
  @RequirePermission('fiscal:read', 'fiscal:emit', 'fiscal:manage')
  async ownXml(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query(new ZodPipe(OwnXmlQuery)) f: z.infer<typeof OwnXmlQuery>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const out = await this.fiscal.ownXml(
      ctxOf(t, u),
      id,
      f.evento ? { type: f.evento, sequence: f.seq ?? 1 } : undefined,
    );
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${out.name}"`);
    res.send(out.data);
  }

  /** DANFE em PDF de uma NF-e do emissor próprio (montado do XML autorizado guardado). */
  @Get('fiscal/documents/:id/danfe')
  @RequirePermission('fiscal:read', 'fiscal:emit', 'fiscal:manage')
  async ownDanfe(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const out = await this.fiscal.ownDanfe(ctxOf(t, u), id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${out.name}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(out.data);
  }

  /** Pede a NFC-e do pedido (com CPF na nota, se o cliente quiser). Repetir devolve a mesma nota. */
  @Post('orders/:id/nfce')
  @HttpCode(202)
  @RequirePermission('fiscal:emit')
  emit(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(NfceBody)) b: z.infer<typeof NfceBody>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.fiscal.request(ctxOf(t, u, req), id, b ?? {});
  }

  /** Abre a NF-e do pedido como rascunho (destinatário e operação editáveis antes de emitir). */
  @Post('orders/:id/nfe')
  @HttpCode(201)
  @RequirePermission('fiscal:emit')
  createNfe(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(NfeBody)) b: z.infer<typeof NfeBody>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.fiscal.createNfe(ctxOf(t, u, req), id, b ?? {});
  }

  /** Corrige destinatário/operação de uma nota em rascunho, rejeitada ou com erro. */
  @Patch('fiscal/documents/:id')
  @RequirePermission('fiscal:emit')
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(DocPatch)) b: z.infer<typeof DocPatch>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.fiscal.update(ctxOf(t, u, req), id, b);
  }

  /** Emite o rascunho ou reemite a nota rejeitada/com erro (mesma referência, mesmo número). */
  @Post('fiscal/documents/:id/reissue')
  @HttpCode(202)
  @RequirePermission('fiscal:emit')
  reissue(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.fiscal.reissue(ctxOf(t, u), id);
  }

  /** Prévia do cupom da NFC-e autorizada (o texto da bobina, para mostrar na tela). */
  @Get('fiscal/documents/:id/receipt')
  @RequirePermission('fiscal:read', 'fiscal:emit', 'fiscal:manage')
  receipt(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.fiscal.receiptPreview(ctxOf(t, u), id);
  }

  /** Devolução do cliente: NF-e de entrada da nota autorizada, em rascunho para conferir. */
  @Post('fiscal/documents/:id/return')
  @HttpCode(201)
  @RequirePermission('fiscal:emit')
  createReturn(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.fiscal.createReturn(ctxOf(t, u), id);
  }

  /** Reimprime o cupom (DANFE) da NFC-e autorizada na impressora do caixa. */
  @Post('fiscal/documents/:id/print')
  @RequirePermission('fiscal:emit')
  print(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.fiscal.print(ctxOf(t, u), id);
  }

  /** Apaga (descarta) nota não autorizada. Autorizada só se cancela. */
  @Post('fiscal/documents/:id/discard')
  @HttpCode(200)
  @RequirePermission('fiscal:emit')
  discard(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(Discard)) b: z.infer<typeof Discard>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.fiscal.discard(ctxOf(t, u, req), id, b?.reason ?? null);
  }

  @Post('fiscal/documents/:id/correction')
  @HttpCode(200)
  @RequirePermission('fiscal:emit')
  correction(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(Correction)) b: z.infer<typeof Correction>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.fiscal.correction(ctxOf(t, u, req), id, b.text);
  }

  @Post('fiscal/documents/:id/email')
  @HttpCode(200)
  @RequirePermission('fiscal:emit')
  email(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(Email)) b: z.infer<typeof Email>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.fiscal.email(ctxOf(t, u), id, b.emails);
  }

  // ---------------------------------------------------------------- padrões fiscais
  @Get('fiscal/rules')
  @RequirePermission('fiscal:read', 'fiscal:emit', 'fiscal:manage', 'catalog:read')
  listRules(@CurrentTenant() t: ResolvedTenant, @CurrentUser() u: AuthenticatedUser) {
    return this.rules.list(ctxOf(t, u));
  }

  @Post('fiscal/rules')
  @RequirePermission('fiscal:manage', 'fiscal:rules')
  createRule(
    @Body(new ZodPipe(RuleCreate)) b: z.infer<typeof RuleCreate>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.rules.save(ctxOf(t, u, req), null, b);
  }

  /** Cria os padrões sugeridos para o regime da empresa. */
  @Post('fiscal/rules/suggested')
  @HttpCode(200)
  @RequirePermission('fiscal:manage', 'fiscal:rules')
  async suggested(
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    const s = await this.fiscal.getSettings(ctxOf(t, u));
    return this.rules.createSuggested(ctxOf(t, u, req), s.regime);
  }

  @Patch('fiscal/rules/:id')
  @RequirePermission('fiscal:manage', 'fiscal:rules')
  updateRule(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(RulePatch)) b: z.infer<typeof RulePatch>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.rules.save(ctxOf(t, u, req), id, b);
  }

  @Delete('fiscal/rules/:id')
  @RequirePermission('fiscal:manage', 'fiscal:rules')
  deleteRule(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.rules.remove(ctxOf(t, u, req), id);
  }

  /** Onde o padrão vale: a lista inteira de itens e de NCMs ligados a ele. */
  @Put('fiscal/rules/:id/links')
  @RequirePermission('fiscal:manage', 'fiscal:rules')
  setLinks(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(RuleLinks)) b: z.infer<typeof RuleLinks>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.rules.setLinks(ctxOf(t, u, req), id, b);
  }

  @Put('fiscal/ncm-rules/:ncm')
  @RequirePermission('fiscal:manage', 'fiscal:rules')
  setNcm(
    @Param('ncm', new ZodPipe(ncmParam)) ncm: string,
    @Body(new ZodPipe(NcmRule)) b: z.infer<typeof NcmRule>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.rules.setNcm(ctxOf(t, u, req), ncm, b.ruleId);
  }

  @Get('fiscal/ncm')
  @RequirePermission('fiscal:read', 'fiscal:emit', 'fiscal:manage', 'catalog:read')
  ncms(
    @Query('q') query: string | undefined,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.extra.ncms(ctxOf(t, u), (query ?? '').slice(0, 60));
  }

  // ---------------------------------------------------------------- inutilização
  @Get('fiscal/voids')
  @RequirePermission('fiscal:read', 'fiscal:emit', 'fiscal:manage')
  voids(@CurrentTenant() t: ResolvedTenant, @CurrentUser() u: AuthenticatedUser) {
    return this.extra.listVoids(ctxOf(t, u));
  }

  @Get('fiscal/voids/gaps')
  @RequirePermission('fiscal:read', 'fiscal:emit', 'fiscal:manage')
  gaps(@CurrentTenant() t: ResolvedTenant, @CurrentUser() u: AuthenticatedUser) {
    return this.extra.gaps(ctxOf(t, u));
  }

  @Post('fiscal/voids')
  @RequirePermission('fiscal:manage')
  createVoid(
    @Body(new ZodPipe(VoidBody)) b: z.infer<typeof VoidBody>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.extra.createVoid(ctxOf(t, u, req), b);
  }

  // ---------------------------------------------------------------- notas recebidas
  @Get('fiscal/received')
  @RequirePermission('fiscal:read', 'fiscal:emit', 'fiscal:manage', 'stock:read')
  received(@CurrentTenant() t: ResolvedTenant, @CurrentUser() u: AuthenticatedUser) {
    return this.extra.listReceived(ctxOf(t, u));
  }

  @Post('fiscal/received/sync')
  @HttpCode(200)
  @RequirePermission('fiscal:emit', 'fiscal:manage')
  syncReceived(@CurrentTenant() t: ResolvedTenant, @CurrentUser() u: AuthenticatedUser) {
    return this.extra.syncReceived(ctxOf(t, u));
  }

  @Post('fiscal/received/:id/manifest')
  @HttpCode(200)
  @RequirePermission('fiscal:manage')
  manifest(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(Manifest)) b: z.infer<typeof Manifest>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.extra.manifest(ctxOf(t, u, req), id, b.tipo, b.reason ?? null);
  }

  @Get('fiscal/received/:id/file')
  @RequirePermission('fiscal:read', 'fiscal:emit', 'fiscal:manage', 'stock:read')
  async receivedFile(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('ext', new ZodPipe(z.enum(['xml', 'pdf']))) ext: 'xml' | 'pdf',
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const f = await this.extra.receivedFile(ctxOf(t, u), id, ext);
    res.setHeader('Content-Type', f.type);
    res.setHeader('Content-Disposition', `inline; filename="${f.name}"`);
    res.send(f.data);
  }

  @Post('fiscal/documents/:id/sync')
  @HttpCode(202)
  @RequirePermission('fiscal:emit')
  sync(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.fiscal.sync(ctxOf(t, u), id);
  }

  @Post('fiscal/documents/:id/cancel')
  @HttpCode(200)
  @RequirePermission('fiscal:emit')
  cancel(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(Cancel)) b: z.infer<typeof Cancel>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.fiscal.cancel(ctxOf(t, u, req), id, b.reason);
  }
}
