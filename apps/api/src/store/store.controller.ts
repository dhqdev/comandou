import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Logger,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  isValidCpf,
  PIX_CITY_MAX,
  PIX_KEY_TYPES,
  PIX_NAME_MAX,
  roleHas,
  SCHEDULE_DAYS_MAX,
  SCHEDULE_LEAD_MAX_MIN,
} from '@comandou/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { ctxOf } from '../common/context';
import { CurrentTenant, CurrentUser, Public, RequirePermission } from '../common/decorators';
import { requireKey } from '../common/idempotency';
import { money, uuid } from '../common/schemas';
import { one, q } from '../common/sql';
import { sniff } from '../common/file-sniff';
import { ZodPipe } from '../common/zod.pipe';
import { DatabaseService } from '../database/database.service';
import { RealtimeService } from '../realtime/realtime.service';
import type { AuthenticatedUser, ResolvedTenant } from '../tenancy/tenant.types';
import { CepService, isUf } from './cep.service';
import { LoyaltyService } from '../loyalty/loyalty.service';
import { cookieOf, CUSTOMER_COOKIE, CustomersService } from './customers.service';
import { checkReceipt, PixService } from './pix.service';
import { PrivacyFactsService } from './privacy-facts.service';
import { linkPreviewHtml, previewCsp, previewPath } from './link-preview';
import { isThumbWidth, makeThumb, MediaMemory, ThumbQueue, type ThumbWidth } from './media-thumbs';
import { SiteCopy } from '../chat/site-page';
import {
  CORNER_STYLES,
  FONT_STYLES,
  mediaUrl,
  PUBLIC_TOKEN_RE,
  StoreService,
} from './store.service';

/** Cor em #rrggbb (minúsculas); vazio volta para as cores do Comandou. */
const hexColor = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^#[0-9a-f]{6}$/, 'cor inválida (use #rrggbb)')
  .nullable();

const text = (max: number) => z.string().trim().min(1).max(max);
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || undefined);

/** Localização do celular (navigator.geolocation): ponto e precisão em metros. */
const Presence = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracy: z.number().min(0).max(100_000),
});

const OnlineOrder = z
  .object({
    /** table = cliente sentado, pelo QR Code da mesa: o pedido vai para a comanda dela. */
    channel: z.enum(['delivery', 'pickup', 'table']),
    tableId: uuid.optional(),
    token: z.string().regex(PUBLIC_TOKEN_RE, 'token inválido'),
    customerName: text(80),
    // Na mesa o telefone é opcional (o garçom leva até ela); na entrega e na retirada, obrigatório.
    customerPhone: z
      .string()
      .trim()
      .regex(/^[0-9()+\s-]{8,20}$/, 'telefone inválido')
      .optional(),
    /** CPF do cliente: obrigatório no pedido da mesa pelo celular (vai para a nota fiscal). */
    customerCpf: z
      .string()
      .trim()
      .transform((v) => v.replace(/\D/g, ''))
      .refine((v) => !v || isValidCpf(v), 'CPF inválido')
      .optional()
      .transform((v) => v || undefined),
    address: z
      .object({
        street: text(120),
        number: text(20),
        district: text(80),
        complement: optText(80),
        reference: optText(120),
        cep: z
          .string()
          .trim()
          .transform((v) => v.replace(/\D/g, ''))
          .refine((v) => !v || v.length === 8, 'CEP com 8 dígitos')
          .optional()
          .transform((v) => v || undefined),
        city: optText(80),
        state: z
          .string()
          .trim()
          .toUpperCase()
          .refine((v) => !v || isUf(v), 'UF inválida')
          .optional()
          .transform((v) => v || undefined),
        lat: z.number().min(-90).max(90).optional(),
        lng: z.number().min(-180).max(180).optional(),
      })
      .optional(),
    notes: optText(300),
    // Na mesa a conta é paga no fim, com o garçom ou no caixa: sem forma de pagamento no pedido.
    paymentMethod: z.enum(['cash', 'credit', 'debit', 'pix', 'voucher']).optional(),
    /** Crédito pago agora pelo app (PagBank), e não na entrega. */
    payInApp: z.boolean().optional(),
    changeFor: money.optional(),
    items: z
      .array(
        z.object({
          productId: uuid,
          // Unidades (1 a 50) ou, no item vendido por peso, o peso em kg (0,1 a 5 kg, até 3 casas).
          // A API confere item a item qual das duas vale.
          quantity: z
            .number()
            .positive()
            .max(50)
            .refine(
              (n) => Math.abs(n * 1000 - Math.round(n * 1000)) < 1e-6,
              'até 3 casas decimais',
            ),
          notes: optText(200),
          optionIds: z.array(uuid).max(50).optional(),
        }),
      )
      .min(1)
      .max(60),
    /** Recompensa do programa de fidelidade (só com a conta aberta). */
    rewardId: uuid.optional(),
    /** Cupom da loja (só com a conta aberta; um por pedido). */
    couponCode: z
      .string()
      .trim()
      .min(3)
      .max(30)
      .optional()
      .transform((v) => v || undefined),
    /** Mesa: onde o celular está (a loja confere se é no restaurante). */
    presence: Presence.optional(),
    /** Encomenda: o horário escolhido (um dos horários que o cardápio recebeu). */
    scheduledFor: z.string().datetime({ offset: true }).optional(),
  })
  .superRefine((o, ctx) => {
    if (o.channel === 'table') {
      if (!o.tableId)
        ctx.addIssue({ code: 'custom', path: ['tableId'], message: 'Informe a mesa' });
      if (!o.customerCpf)
        ctx.addIssue({ code: 'custom', path: ['customerCpf'], message: 'Informe o seu CPF' });
      return;
    }
    if (!o.customerPhone)
      ctx.addIssue({ code: 'custom', path: ['customerPhone'], message: 'telefone inválido' });
    if (!o.paymentMethod)
      ctx.addIssue({
        code: 'custom',
        path: ['paymentMethod'],
        message: 'Escolha a forma de pagamento',
      });
  });

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora no formato HH:MM');

const Settings = z
  .object({
    enabled: z.boolean(),
    isOpen: z.boolean(),
    autoAccept: z.boolean(),
    acceptsDelivery: z.boolean(),
    acceptsPickup: z.boolean(),
    deliveryFee: money,
    minOrder: money,
    etaMin: z.number().int().min(1).max(600),
    etaMax: z.number().int().min(1).max(600),
    about: z.string().trim().max(500).nullable(),
    address: z.string().trim().max(300).nullable(),
    whatsapp: z.string().trim().max(30).nullable(),
    city: z
      .string()
      .trim()
      .max(80)
      .nullable()
      .transform((v) => v || null),
    state: z
      .string()
      .trim()
      .toUpperCase()
      .nullable()
      .refine((v) => !v || isUf(v), 'UF inválida')
      .transform((v) => v || null),
    coverImageId: uuid.nullable(),
    logoImageId: uuid.nullable(),
    theme: z.enum(['auto', 'light', 'dark']),
    headline: z
      .string()
      .trim()
      .max(60)
      .nullable()
      .transform((v) => v || null),
    featuredTitle: z
      .string()
      .trim()
      .max(40)
      .nullable()
      .transform((v) => v || null),
    accountsEnabled: z.boolean(),
    showPopular: z.boolean(),
    chatEnabled: z.boolean(),
    chatGreeting: z
      .string()
      .trim()
      .max(300)
      .nullable()
      .transform((v) => v || null),
    storeLat: z
      .number()
      .min(-90)
      .max(90)
      .nullable()
      .transform((n) => (n === null ? null : n.toFixed(6))),
    storeLng: z
      .number()
      .min(-180)
      .max(180)
      .nullable()
      .transform((n) => (n === null ? null : n.toFixed(6))),
    brandColor: hexColor,
    accentColor: hexColor,
    fontStyle: z.enum(FONT_STYLES),
    cornerStyle: z.enum(CORNER_STYLES),
    faviconImageId: uuid.nullable(),
    brandStaffApp: z.boolean(),
    hoursEnabled: z.boolean(),
    // Encomenda pelo cardápio: até quantos dias para frente e a antecedência mínima (minutos).
    scheduleEnabled: z.boolean(),
    scheduleDays: z.number().int().min(1).max(SCHEDULE_DAYS_MAX),
    scheduleLeadMin: z.number().int().min(0).max(SCHEDULE_LEAD_MAX_MIN),
    hours: z
      .array(
        z
          .object({
            day: z.number().int().min(0).max(6),
            open: hhmm,
            close: hhmm,
          })
          .strict(),
      )
      .max(21),
    // Pix pelo cardápio: a chave é conferida (e posta no formato do Pix) pelo serviço.
    pixEnabled: z.boolean(),
    pixKeyType: z.enum(PIX_KEY_TYPES).nullable(),
    pixKey: z
      .string()
      .trim()
      .max(77)
      .nullable()
      .transform((v) => v || null),
    pixName: z
      .string()
      .trim()
      .max(PIX_NAME_MAX, `Nome de quem recebe com até ${PIX_NAME_MAX} letras`)
      .nullable()
      .transform((v) => v || null),
    pixCity: z
      .string()
      .trim()
      .max(PIX_CITY_MAX, `Cidade com até ${PIX_CITY_MAX} letras (o Pix corta o resto)`)
      .nullable()
      .transform((v) => v || null),
    tableCheckLocation: z.boolean(),
    tableSelfPickup: z.boolean(),
    tableAccount: z.boolean(),
    tableCoupons: z.boolean(),
  })
  .partial()
  .refine((o) => Object.keys(o).length > 0, 'nada para atualizar');

const nullText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((v) => v || null);
const BannerFields = z.object({
  title: text(60),
  subtitle: nullText(120),
  tag: nullText(24),
  cta: nullText(24),
  imageId: uuid.nullable(),
  targetType: z.enum(['none', 'product', 'category']),
  targetId: uuid.nullable(),
  active: z.boolean(),
  position: z.number().int().min(0).max(10_000),
  videoId: uuid.nullable(),
  startsAt: z.string().datetime({ offset: true }).nullable(),
  endsAt: z.string().datetime({ offset: true }).nullable(),
  audience: z.enum(['all', 'salao', 'delivery']),
});
const BannerCreate = BannerFields.partial().required({ title: true });
const BannerUpdate = BannerFields.partial().refine(
  (o) => Object.keys(o).length > 0,
  'nada para atualizar',
);

/** Tamanho da foto do comprovante (já reduzida pelo navegador). */
export const ReceiptDim = z.coerce.number().int().min(1).max(8192).optional();

/** Campos que a operação (caixa/atendente) pode mudar direto da tela de pedidos. */
const OPERATIONAL = new Set(['isOpen', 'autoAccept']);

/** Cardápio online: rotas públicas (cliente final, sem login) no host do restaurante. */
@Controller({ path: 'store', version: '1' })
export class StoreController {
  constructor(
    private readonly store: StoreService,
    private readonly customers: CustomersService,
    private readonly cep: CepService,
    private readonly loyalty: LoyaltyService,
    private readonly pix: PixService,
    private readonly privacy: PrivacyFactsService,
  ) {}

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 120 } })
  @Get()
  menu(@CurrentTenant() t: ResolvedTenant, @Query('mesa') mesa: string | undefined) {
    // ?mesa=<id>: cliente que leu o QR Code da mesa (preços do salão e a mesa escolhida).
    return this.store.publicMenu(t.id, t.name, t.slug, typeof mesa === 'string' ? mesa : undefined);
  }

  /**
   * Política de privacidade do cardápio (LGPD, art. 9º): quem é a loja (razão social e CNPJ do
   * cadastro; CPF de dono pessoa física nunca sai) e quais partes que tratam dado pessoal ela usa.
   * Sem dado de cliente; vale com a loja online desligada (a política continua no ar).
   */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @Get('privacy')
  privacyFacts(@CurrentTenant() t: ResolvedTenant) {
    return this.privacy.facts(t);
  }

  /** Situação da loja (aberta/fechada): leve, para o cardápio aberto se atualizar sozinho. */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @Get('status')
  status(@CurrentTenant() t: ResolvedTenant) {
    return this.store.publicStatus(t.id);
  }

  /**
   * Cores, fonte, cantos e ícone do restaurante. Pública e separada do cardápio: vale também
   * com a loja online desligada (login e sistema da equipe usam).
   */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 120 } })
  @Get('branding')
  branding(@CurrentTenant() t: ResolvedTenant, @Res({ passthrough: true }) res: Response) {
    // Cor salva tem de valer na hora em todas as telas: nada de cache no navegador/proxy.
    res.setHeader('Cache-Control', 'no-store');
    return this.store.branding(t.id);
  }

  /** Manifesto do app instalado: nome, cor e ícone da loja (cada restaurante tem o seu). */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @Get('manifest')
  async manifest(
    @CurrentTenant() t: ResolvedTenant,
    @Query('start') start: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    // Atalho do link do entregador abre direto nas corridas dele; o do cardápio abre no cardápio
    // (outro app instalado, separado do sistema da equipe). Só esses endereços são aceitos.
    const own =
      start && (start === '/pedir' || /^\/entregador\/[A-Za-z0-9_-]{20,64}$/.test(start))
        ? start
        : null;
    return this.store.manifest(t.id, t.name, own);
  }

  /**
   * Prévia do link do cardápio para os robôs do WhatsApp, Instagram, Telegram e afins (o Nginx
   * manda só eles para cá): HTML com o nome, o texto e a capa da loja (sem capa, a logo). Quem
   * abrir no navegador volta para o cardápio.
   */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @Get('preview')
  async preview(
    @CurrentTenant() t: ResolvedTenant,
    @Query('p') p: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const host = /^[a-z0-9.-]{1,253}(:\d{1,5})?$/i.test(req.get('host') ?? '')
      ? req.hostname
      : null;
    const origin = host ? `${req.protocol === 'http' ? 'http' : 'https'}://${host}` : '';
    const data = await this.store.linkPreview(t.id, t.name, previewPath(p), origin);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    // Logo e texto trocados aparecem no próximo compartilhamento (o próprio app guarda a prévia).
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('X-Robots-Tag', 'noindex');
    res.setHeader('Content-Security-Policy', previewCsp(data.target));
    res.end(linkPreviewHtml(data));
  }

  /** Cidade e UF do restaurante (ponto de partida para achar o CEP pela rua). */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @Get('region')
  region(@CurrentTenant() t: ResolvedTenant) {
    return this.store.region(t.id);
  }

  /** Endereço pelo CEP (rua, bairro, cidade e UF). 404 se o CEP não existe. */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 40 } })
  @Get('cep/:cep')
  async cepLookup(@Param('cep') raw: string) {
    if (!/^[0-9]{5}-?[0-9]{3}$/.test(raw))
      throw new UnprocessableEntityException('CEP com 8 dígitos');
    const a = await this.cep.lookup(raw);
    if (!a) throw new NotFoundException('CEP não encontrado');
    return a;
  }

  /** CEPs de uma rua (o cardápio sugere enquanto o cliente digita o nome da rua). */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 40 } })
  @Get('cep')
  cepSearch(@Query('street') street = '', @Query('city') city = '', @Query('state') state = '') {
    return this.cep.search(String(state).slice(0, 2), String(city), String(street));
  }

  /** Cria o pedido do cliente. Exige `Idempotency-Key` (reenvio não duplica o pedido). */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 15 } })
  @Post('orders')
  async place(
    @Body(new ZodPipe(OnlineOrder)) b: z.infer<typeof OnlineOrder>,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentTenant() t: ResolvedTenant,
    @Req() req: Request,
  ) {
    // Com a conta aberta, o pedido entra no histórico do cliente.
    const c = await this.customers.resolve(t.id, cookieOf(req, CUSTOMER_COOKIE));
    const order = await this.store.placeOrder(
      t.id,
      { ...b, customerId: c?.id },
      requireKey(key),
      req.ip,
    );
    // Pedido feito: a sacola guardada na conta esvazia (o aparelho também limpa a dele).
    if (c) await this.customers.saveCart(t.id, c, []).catch(() => undefined);
    return order;
  }

  /**
   * Mesa: o cliente confirma que está no restaurante antes de pedir (o celular manda onde está e a
   * API compara com o ponto da loja). O pedido confere de novo.
   */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @Post('table-presence')
  @HttpCode(200)
  presence(
    @Body(new ZodPipe(Presence)) b: z.infer<typeof Presence>,
    @CurrentTenant() t: ResolvedTenant,
  ) {
    return this.store.tablePresence(t.id, b);
  }

  /** Programa de fidelidade: regra e recompensas; com a conta aberta, saldo e extrato. */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 120 } })
  @Get('loyalty')
  async loyaltyView(@CurrentTenant() t: ResolvedTenant, @Req() req: Request) {
    const c = await this.customers.resolve(t.id, cookieOf(req, CUSTOMER_COOKIE));
    return this.loyalty.publicView(t.id, c?.id ?? null);
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @Get('orders/:token')
  order(@Param('token') token: string, @CurrentTenant() t: ResolvedTenant) {
    return this.store.publicOrder(t.id, t.name, token);
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post('orders/:token/cancel')
  @HttpCode(200)
  cancel(@Param('token') token: string, @CurrentTenant() t: ResolvedTenant, @Req() req: Request) {
    return this.store.cancelByCustomer(t.id, token, req.ip);
  }

  /** Mesa com o cliente buscando no balcão: ele avisa que pegou o pedido ("Já peguei"). */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post('orders/:token/picked-up')
  @HttpCode(200)
  pickedUp(@Param('token') token: string, @CurrentTenant() t: ResolvedTenant, @Req() req: Request) {
    return this.store.pickedUpByCustomer(t.id, token, req.ip);
  }

  /**
   * Comprovante do Pix do pedido (foto ou PDF no corpo). O link do pedido é a senha: só quem fez o
   * pedido manda. Pode mandar outro enquanto a loja não aprovou.
   */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post('orders/:token/pix-receipt')
  @HttpCode(200)
  pixReceipt(
    @Param('token') token: string,
    @Body() body: unknown,
    @Headers('content-type') type: string | undefined,
    @Query('w', new ZodPipe(ReceiptDim)) width: number | undefined,
    @Query('h', new ZodPipe(ReceiptDim)) height: number | undefined,
    @CurrentTenant() t: ResolvedTenant,
    @Req() req: Request,
  ) {
    const f = checkReceipt(body, type);
    return this.pix.submit(t.id, { token }, { ...f, width, height }, req.ip);
  }

  /** Página do restaurante (<endereço>/site): pública, mesmo com o cardápio online desligado. */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 120 } })
  @Get('site')
  site(@CurrentTenant() t: ResolvedTenant) {
    return this.store.publicSite(t.id, t.name);
  }

  @Put('site')
  @RequirePermission('settings:manage')
  saveSite(
    @Body(new ZodPipe(SiteCopy)) b: SiteCopy,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.store.saveSite(ctxOf(t, u, req), b);
  }

  @Get('settings')
  @RequirePermission('orders:read', 'settings:manage')
  settings(@CurrentTenant() t: ResolvedTenant, @CurrentUser() u: AuthenticatedUser) {
    return this.store.settings(ctxOf(t, u));
  }

  @Patch('settings')
  @RequirePermission('orders:manage', 'settings:manage')
  update(
    @Body(new ZodPipe(Settings)) b: z.infer<typeof Settings>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    const onlyOperational = Object.keys(b).every((k) => OPERATIONAL.has(k));
    if (!onlyOperational && !roleHas(u.role, 'settings:manage'))
      throw new ForbiddenException('Só quem gerencia as configurações altera a loja online');
    return this.store.updateSettings(ctxOf(t, u, req), b);
  }

  @Get('banners')
  @RequirePermission('settings:manage')
  banners(@CurrentTenant() t: ResolvedTenant, @CurrentUser() u: AuthenticatedUser) {
    return this.store.listBanners(ctxOf(t, u));
  }

  @Post('banners')
  @RequirePermission('settings:manage')
  createBanner(
    @Body(new ZodPipe(BannerCreate)) b: z.infer<typeof BannerCreate>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.store.createBanner(ctxOf(t, u, req), b);
  }

  @Patch('banners/:id')
  @RequirePermission('settings:manage')
  updateBanner(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(BannerUpdate)) b: z.infer<typeof BannerUpdate>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.store.updateBanner(ctxOf(t, u, req), id, b);
  }

  @Delete('banners/:id')
  @RequirePermission('settings:manage')
  deleteBanner(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.store.deleteBanner(ctxOf(t, u, req), id);
  }
}

export const IMAGE_TYPES = new Set(['image/webp', 'image/jpeg', 'image/png']);
export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
export const MAX_IMAGES_PER_TENANT = 3000;

// A assinatura do arquivo fica em common/file-sniff (o comprovante do Pix usa a mesma).
export { sniff };

const Dim = z.coerce.number().int().min(1).max(4096).optional();
/** Miniatura pedida (lado maior). Sem `w`, a foto original. */
const ThumbW = z.coerce
  .number()
  .int()
  .refine(isThumbWidth, 'Tamanho de miniatura inválido')
  .optional() as unknown as z.ZodType<ThumbWidth | undefined>;

/**
 * Fotos do restaurante. O navegador reduz a imagem (WebP, até 1600 px) antes de enviar; aqui só
 * conferimos tipo e tamanho e guardamos no banco. A leitura é pública (o cardápio online usa) e
 * imutável: trocar a foto gera outro id.
 */
@Controller({ path: 'media', version: '1' })
export class MediaController {
  private readonly log = new Logger('Media');
  private readonly memory = new MediaMemory();
  private readonly thumbs = new ThumbQueue();

  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    realtime: RealtimeService,
  ) {
    realtime.onCacheClear((tenantId) => this.memory.forgetTenant(tenantId));
  }

  @Post()
  @RequirePermission('catalog:write', 'settings:manage')
  async upload(
    @Body() body: unknown,
    @Headers('content-type') type: string | undefined,
    @Query('w', new ZodPipe(Dim)) width: number | undefined,
    @Query('h', new ZodPipe(Dim)) height: number | undefined,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    const mime = (type ?? '').split(';')[0].trim().toLowerCase();
    if (!IMAGE_TYPES.has(mime) || !Buffer.isBuffer(body))
      throw new UnprocessableEntityException('Envie a imagem em WebP, JPEG ou PNG');
    if (body.length === 0 || body.length > MAX_IMAGE_BYTES)
      throw new UnprocessableEntityException('Imagem vazia ou maior que 3 MB');
    if (sniff(body) !== mime)
      throw new UnprocessableEntityException('O arquivo não é uma imagem válida');
    const row = await this.db.withTenant({ tenantId: t.id, userId: u.id }, async (tx) => {
      // Fotos dos clientes (posts da comunidade) não contam no limite da loja.
      const n = await one<{ n: number }>(
        tx,
        `SELECT count(*)::int AS n FROM media WHERE customer_id IS NULL`,
      );
      if (n!.n >= MAX_IMAGES_PER_TENANT)
        throw new UnprocessableEntityException('Limite de imagens atingido; apague fotos antigas');
      const m = await one<{ id: string }>(
        tx,
        `INSERT INTO media (tenant_id, content_type, bytes, size, width, height, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [t.id, mime, body, body.length, width ?? null, height ?? null, u.id],
      );
      await this.audit.record(tx, {
        tenantId: t.id,
        actorUserId: u.id,
        action: 'media.uploaded',
        entity: 'media',
        entityId: m!.id,
        data: { size: body.length, type: mime },
        ip: req.ip,
      });
      return m!;
    });
    return { id: row.id, url: mediaUrl(row.id) };
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 600 } })
  @Get(':id')
  async get(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('w', new ZodPipe(ThumbW)) w: ThumbWidth | undefined,
    @CurrentTenant() t: ResolvedTenant,
    @Res() res: Response,
  ) {
    const key = `${t.id}:${id}:${w ?? 0}`;
    let m = this.memory.get(key);
    let immutable = true;
    if (!m) {
      const found = await this.load(t.id, id, w);
      if (!found) throw new NotFoundException('Imagem não encontrada');
      ({ media: m, immutable } = found);
      // Foto de cliente (post da comunidade) não fica na memória: apagada, some na hora.
      if (immutable && !found.community) this.memory.set(key, m);
    }
    res.setHeader('Content-Type', m.type);
    // A original no lugar da miniatura (fila cheia) vale só por pouco tempo: na próxima visita
    // o aparelho já pega a miniatura pronta.
    res.setHeader(
      'Cache-Control',
      immutable ? 'public, max-age=31536000, immutable' : 'public, max-age=300',
    );
    res.setHeader('Content-Length', String(m.bytes.length));
    res.end(m.bytes);
  }

  /** Lê a foto (ou a miniatura) no banco; a miniatura que falta é montada e guardada uma vez. */
  private async load(tenantId: string, id: string, w: ThumbWidth | undefined) {
    type Row = {
      type: string;
      bytes: Buffer;
      thumb_type: string | null;
      thumb: Buffer | null;
      community: boolean;
    };
    const row = await this.db.withTenant({ tenantId }, (tx) =>
      w
        ? one<Row>(
            tx,
            // A original só vem quando a miniatura ainda não existe.
            `SELECT m.content_type AS type,
                    CASE WHEN t.bytes IS NULL THEN m.bytes END AS bytes,
                    t.content_type AS thumb_type, t.bytes AS thumb,
                    m.customer_id IS NOT NULL AS community
               FROM media m
               LEFT JOIN media_thumbs t ON t.media_id = m.id AND t.width = $2
              WHERE m.id = $1`,
            [id, w],
          )
        : one<Row>(
            tx,
            `SELECT content_type AS type, bytes, NULL AS thumb_type, NULL AS thumb,
                    customer_id IS NOT NULL AS community
               FROM media WHERE id = $1`,
            [id],
          ),
    );
    if (!row) return null;
    const community = row.community;
    if (row.thumb)
      return { media: { type: row.thumb_type!, bytes: row.thumb }, immutable: true, community };
    const original = { type: row.type, bytes: row.bytes! };
    if (!w) return { media: original, immutable: true, community };
    const job = () =>
      this.thumbs.run(`${tenantId}:${id}:${w}`, async () => {
        const made = await makeThumb(original, w);
        await this.db.withTenant({ tenantId }, (tx) =>
          q(
            tx,
            `INSERT INTO media_thumbs (tenant_id, media_id, width, content_type, bytes, size)
             VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
            [tenantId, id, w, made.type, made.bytes, made.bytes.length],
          ),
        );
        return made;
      });
    if (this.thumbs.busy) {
      // Fila cheia: a original agora, a miniatura fica pronta para a próxima.
      job().catch((e: unknown) => this.log.warn(`Miniatura ${id}: ${String(e)}`));
      return { media: original, immutable: false, community };
    }
    try {
      return { media: await job(), immutable: true, community };
    } catch (e) {
      // Foto que o decodificador não abre: segue a original, como sempre foi.
      this.log.warn(`Miniatura ${id}: ${String(e)}`);
      return { media: original, immutable: false, community };
    }
  }
}
