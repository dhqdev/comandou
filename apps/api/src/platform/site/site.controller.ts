import {
  Body,
  Controller,
  Get,
  Header,
  NotFoundException,
  Headers,
  Inject,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { z } from 'zod';
import { Public, SkipTenant } from '../../common/decorators';
import { ENV, Env } from '../../config/env';
import { GeocoderService } from '../../delivery/geocoder.service';
import { CepService } from '../../store/cep.service';
import { classifyHost } from '../../tenancy/host';
import { clientIp } from '../../common/throttle-tracker';
import { ZodPipe } from '../../common/zod.pipe';
import { PlatformHostGuard, PlatformSessionGuard } from '../platform-auth';
import type { Actor } from '../platform.service';
import {
  CancelDraftBody,
  ComposeBody,
  PreviewBody,
  SiteSettingsBody,
  TestEmailBody,
  TrialBody,
  WaEarlyBody,
} from './site.schemas';
import { SiteService } from './site.service';
import {
  MENU_FILE_TYPES,
  SiteAiService,
  SiteAiSettingsBody,
  SiteAiSource,
  SiteSession,
  SiteStockBody,
  type SiteAiSettingsInput,
  type SiteAiSourceInput,
} from './site-ai.service';

const actor = (req: Request): Actor => ({ admin: req.platformAdmin!, ip: req.ip });
const mimeOf = (type: string | undefined) => (type ?? '').split(';')[0]!.trim().toLowerCase();

const field = (max: number) => z.string().trim().max(max).optional();
/** Endereço que a pessoa confirmou na conversa de criar (CEP, rua, número, bairro, cidade). */
const LocateQuery = z.object({
  street: field(120),
  number: field(12),
  district: field(80),
  city: field(80),
  state: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/)
    .optional(),
  cep: z
    .string()
    .regex(/^[0-9]{5}-?[0-9]{3}$/)
    .optional(),
});

/** Prévia de e-mail aberta como página no painel: só imagem e estilo, nenhum script. */
const EMAIL_PREVIEW_CSP =
  "default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; font-src https: data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

/**
 * Site público (comandou.com), sem login: configuração da página, prévia do site do restaurante
 * e a criação do teste. Atende em qualquer endereço do Comandou; os limites são por IP.
 */
@Controller({ path: 'public/site', version: '1' })
@SkipTenant()
@Public()
export class PublicSiteController {
  constructor(
    private readonly svc: SiteService,
    private readonly ai: SiteAiService,
    private readonly cep: CepService,
    private readonly geocoder: GeocoderService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Get()
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  async config(@Req() req: Request) {
    // A página pergunta se este endereço é o do site (domínio base) ou o de um restaurante com
    // domínio próprio curto (pizzaria.com), que também tem só dois nomes.
    const site = classifyHost(req.hostname, this.env.COMANDOU_BASE_DOMAIN).kind === 'platform';
    return { site, ...(await this.svc.config()) };
  }

  @Post('preview')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  preview(@Body(new ZodPipe(PreviewBody)) b: z.infer<typeof PreviewBody>) {
    return this.svc.preview(b.url);
  }

  /**
   * Monta o site do restaurante com IA (só com Super Admin › Site › Site com IA ligado). Além deste
   * limite por minuto, cada visitante gera poucos sites por dia (painel).
   */
  @Post('ai')
  @HttpCode(200)
  @Throttle({ default: { ttl: 600_000, limit: 6 } })
  generate(@Body(new ZodPipe(SiteAiSource)) b: SiteAiSourceInput, @Req() req: Request) {
    return this.ai.generate(b, clientIp(req) || undefined);
  }

  /**
   * Cardápio enviado na janela de criar (foto ou PDF, até 3 MB, uma página por vez): a IA separa
   * itens e preços. `rascunho`: o token do cardápio já começado (página a mais). Conta no limite
   * de rascunhos por visitante e nos tokens do dia e do mês do site com IA.
   */
  @Post('menu')
  @HttpCode(200)
  @Throttle({ default: { ttl: 600_000, limit: 10 } })
  menu(
    @Body() body: unknown,
    @Headers('content-type') type: string | undefined,
    @Query('rascunho') claim: string | undefined,
    @Query('sessao') session: string | undefined,
    @Req() req: Request,
  ) {
    const mime = (type ?? '').split(';')[0]!.trim().toLowerCase();
    if (!MENU_FILE_TYPES.has(mime) || !Buffer.isBuffer(body))
      throw new UnprocessableEntityException('Envie uma foto (JPG, PNG, WebP) ou um PDF');
    if (claim !== undefined && !/^[A-Za-z0-9_-]{32}$/.test(claim))
      throw new UnprocessableEntityException('Rascunho inválido');
    return this.ai.readMenu(body, mime, clientIp(req) || undefined, {
      claim,
      session: SiteSession.safeParse(session).success ? session : undefined,
    });
  }

  /**
   * Estoque inicial sugerido pela IA para os itens do rascunho (cardápio enviado ou site
   * montado). Só para quem tem o token do rascunho; uma vez por item.
   */
  @Post('stock')
  @HttpCode(200)
  @Throttle({ default: { ttl: 600_000, limit: 12 } })
  stock(@Body(new ZodPipe(SiteStockBody)) b: z.infer<typeof SiteStockBody>) {
    return this.ai.suggestStock(b.claim);
  }

  /**
   * Campo único da criação (0.279): o texto e os links que a pessoa mandou. `claim`: o token do
   * rascunho já começado (a parte nova soma nele).
   */
  @Post('compose')
  @HttpCode(200)
  @Throttle({ default: { ttl: 600_000, limit: 12 } })
  compose(@Body(new ZodPipe(ComposeBody)) b: z.infer<typeof ComposeBody>, @Req() req: Request) {
    return this.ai.compose(b, clientIp(req) || undefined);
  }

  /** Um arquivo do campo único (foto ou PDF, até 3 MB): logo, cardápio, capa ou documento. */
  @Post('compose/file')
  @HttpCode(200)
  @Throttle({ default: { ttl: 600_000, limit: 20 } })
  composeFile(
    @Body() body: unknown,
    @Headers('content-type') type: string | undefined,
    @Query('rascunho') claim: string | undefined,
    @Query('sessao') session: string | undefined,
    @Query('nome') name: string | undefined,
    @Req() req: Request,
  ) {
    const mime = (type ?? '').split(';')[0]!.trim().toLowerCase();
    if (!MENU_FILE_TYPES.has(mime) || !Buffer.isBuffer(body))
      throw new UnprocessableEntityException('Envie uma foto (JPG, PNG, WebP) ou um PDF');
    if (claim !== undefined && !/^[A-Za-z0-9_-]{32}$/.test(claim))
      throw new UnprocessableEntityException('Rascunho inválido');
    return this.ai.composeFile(body, mime, clientIp(req) || undefined, {
      claim,
      session: SiteSession.safeParse(session).success ? session : undefined,
      name: typeof name === 'string' ? name.slice(0, 120) : undefined,
    });
  }

  /**
   * Foto de um item do cardápio escolhida na conversa de criar (0.286; já reduzida pelo
   * navegador, até 600 KB). `rascunho`: o token da conversa; sem ele começa um rascunho vazio.
   */
  @Post('compose/photo')
  @HttpCode(200)
  @Throttle({ default: { ttl: 600_000, limit: 160 } })
  composePhoto(
    @Body() body: unknown,
    @Headers('content-type') type: string | undefined,
    @Query('rascunho') claim: string | undefined,
    @Query('sessao') session: string | undefined,
    @Req() req: Request,
  ) {
    if (claim !== undefined && !/^[A-Za-z0-9_-]{32}$/.test(claim))
      throw new UnprocessableEntityException('Rascunho inválido');
    return this.ai.addPhoto(body, mimeOf(type), clientIp(req) || undefined, {
      claim,
      session: SiteSession.safeParse(session).success ? session : undefined,
    });
  }

  /**
   * Logo da conversa redesenhado pela IA (0.286). Corpo: o logo escolhido agora (foto até 3 MB)
   * ou vazio, para usar o que a IA já tirou do que a pessoa mandou. Até 3 por rascunho.
   */
  @Post('logo')
  @HttpCode(200)
  @Throttle({ default: { ttl: 600_000, limit: 5 } })
  logo(
    @Body() body: unknown,
    @Headers('content-type') type: string | undefined,
    @Query('rascunho') claim: string | undefined,
    @Query('sessao') session: string | undefined,
    @Query('nome') name: string | undefined,
    @Query('de') from: string | undefined,
    @Req() req: Request,
  ) {
    if (claim !== undefined && !/^[A-Za-z0-9_-]{32}$/.test(claim))
      throw new UnprocessableEntityException('Rascunho inválido');
    return this.ai.polishLogo(body, mimeOf(type), clientIp(req) || undefined, {
      claim,
      session: SiteSession.safeParse(session).success ? session : undefined,
      name: typeof name === 'string' ? name.slice(0, 80) : undefined,
      fromMenu: from === 'cardapio',
    });
  }

  /**
   * Logo criado do zero pela IA na conversa de criar (0.326), para quem não tem logo. Uma vez por
   * rascunho. `tipo`: o que o restaurante vende (lanches, pizza…), tirado do cardápio.
   */
  @Post('logo/novo')
  @HttpCode(200)
  @Throttle({ default: { ttl: 600_000, limit: 3 } })
  newLogo(
    @Query('rascunho') claim: string | undefined,
    @Query('sessao') session: string | undefined,
    @Query('nome') name: string | undefined,
    @Query('tipo') kind: string | undefined,
    @Req() req: Request,
  ) {
    if (claim !== undefined && !/^[A-Za-z0-9_-]{32}$/.test(claim))
      throw new UnprocessableEntityException('Rascunho inválido');
    return this.ai.createLogo(clientIp(req) || undefined, {
      claim,
      session: SiteSession.safeParse(session).success ? session : undefined,
      name: typeof name === 'string' ? name.slice(0, 80) : undefined,
      kind: typeof kind === 'string' ? kind.slice(0, 80) : undefined,
    });
  }

  /**
   * Foto profissional de um item na conversa de criar (0.326): a foto do item (o recorte do
   * cardápio ou a enviada, até 600 KB) volta como foto de estúdio. Até 40 por rascunho.
   */
  @Post('compose/enhance')
  @HttpCode(200)
  @Throttle({ default: { ttl: 600_000, limit: 60 } })
  enhance(
    @Body() body: unknown,
    @Headers('content-type') type: string | undefined,
    @Query('rascunho') claim: string | undefined,
    @Query('sessao') session: string | undefined,
    @Query('nome') name: string | undefined,
    @Req() req: Request,
  ) {
    if (claim !== undefined && !/^[A-Za-z0-9_-]{32}$/.test(claim))
      throw new UnprocessableEntityException('Rascunho inválido');
    return this.ai.enhancePhoto(body, mimeOf(type), clientIp(req) || undefined, {
      claim,
      session: SiteSession.safeParse(session).success ? session : undefined,
      name: typeof name === 'string' ? name.slice(0, 80) : undefined,
    });
  }

  /** Endereço pelo CEP na conversa de criar (rua, bairro, cidade e UF). 404 se não existe. */
  @Get('cep/:cep')
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  async cepLookup(@Param('cep') raw: string) {
    if (!/^[0-9]{5}-?[0-9]{3}$/.test(raw))
      throw new UnprocessableEntityException('CEP com 8 dígitos');
    const a = await this.cep.lookup(raw);
    if (!a) throw new NotFoundException('CEP não encontrado');
    return a;
  }

  /**
   * O ponto do restaurante no mapa da conversa de criar (0.286): a casa, a rua, o bairro ou a
   * cidade, o que achar primeiro (null = a pessoa marca no mapa). A pessoa confirma o pino e o
   * primeiro acesso não procura de novo.
   */
  @Get('locate')
  @Throttle({ default: { ttl: 60_000, limit: 12 } })
  async locate(@Query(new ZodPipe(LocateQuery)) q: z.infer<typeof LocateQuery>) {
    if (!q.street && !q.cep) throw new UnprocessableEntityException('Diga a rua ou o CEP');
    const found = await this.geocoder.locate(
      {
        street: q.street ?? '',
        number: q.number,
        district: q.district,
        city: q.city,
        state: q.state,
        cep: q.cep,
      },
      { city: q.city ?? null, state: q.state ?? null },
    );
    return { found };
  }

  /** Cada IP tenta no máximo 6 cadastros por hora (além do limite por dia do painel). */
  @Post('trials')
  @Throttle({ default: { ttl: 3_600_000, limit: 6 } })
  create(@Body(new ZodPipe(TrialBody)) b: z.infer<typeof TrialBody>, @Req() req: Request) {
    if (b.company) throw new UnprocessableEntityException('Cadastro inválido');
    return this.svc.create(b, clientIp(req) || undefined);
  }

  @Get('trials/:token')
  @Throttle({ default: { ttl: 60_000, limit: 90 } })
  status(@Param('token') token: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token))
      throw new UnprocessableEntityException('Token inválido');
    return this.svc.status(token);
  }

  /** WhatsApp por QR Code na criação (0.326): situação e QR, só com o token da criação. */
  @Get('trials/:token/whatsapp')
  @Throttle({ default: { ttl: 60_000, limit: 40 } })
  whatsappState(@Param('token') token: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token))
      throw new UnprocessableEntityException('Token inválido');
    return this.svc.whatsapp(token, false);
  }

  /** Liga a conexão do WhatsApp do restaurante recém-criado (o QR aparece em seguida). */
  @Post('trials/:token/whatsapp')
  @HttpCode(200)
  @Throttle({ default: { ttl: 600_000, limit: 6 } })
  whatsappStart(@Param('token') token: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token))
      throw new UnprocessableEntityException('Token inválido');
    return this.svc.whatsapp(token, true);
  }

  /**
   * WhatsApp na hora, ainda na conversa da criação (0.349): sem token cria a reserva do id do
   * restaurante e liga a conexão (o QR vem em seguida); com token, liga de novo.
   */
  @Post('whatsapp')
  @HttpCode(200)
  @Throttle({ default: { ttl: 600_000, limit: 8 } })
  whatsappEarly(
    @Body(new ZodPipe(WaEarlyBody)) b: z.infer<typeof WaEarlyBody>,
    @Req() req: Request,
  ) {
    return this.svc.whatsappEarly(b.token ?? null, true, clientIp(req) || undefined);
  }

  /** Situação e QR do WhatsApp reservado na conversa (só com o token dele). */
  @Get('whatsapp/:token')
  @Throttle({ default: { ttl: 60_000, limit: 40 } })
  whatsappEarlyState(@Param('token') token: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token))
      throw new UnprocessableEntityException('Token inválido');
    return this.svc.whatsappEarly(token, false, undefined);
  }

  /** Cancelar antes do cadastro (0.349): apaga os rascunhos e desliga o WhatsApp reservado. */
  @Post('cancel')
  @HttpCode(200)
  @Throttle({ default: { ttl: 600_000, limit: 10 } })
  cancelDraft(@Body(new ZodPipe(CancelDraftBody)) b: z.infer<typeof CancelDraftBody>) {
    return this.svc.cancelDraft(b);
  }

  /** Cancelar depois do cadastro (0.349): exclui o restaurante inteiro, sem backup. */
  @Post('trials/:token/cancel')
  @HttpCode(200)
  @Throttle({ default: { ttl: 600_000, limit: 30 } })
  cancelTrial(@Param('token') token: string, @Req() req: Request) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token))
      throw new UnprocessableEntityException('Token inválido');
    return this.svc.cancelTrial(token, clientIp(req) || undefined);
  }

  /**
   * Contrato do restaurante recém-criado: gera (uma vez) e devolve um link novo de assinatura.
   * Só quem tem o token da criação (o mesmo da tela) e nas primeiras 2 horas.
   */
  @Post('trials/:token/contract')
  @HttpCode(200)
  @Throttle({ default: { ttl: 600_000, limit: 6 } })
  contract(@Param('token') token: string, @Req() req: Request) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token))
      throw new UnprocessableEntityException('Token inválido');
    return this.svc.contract(token, clientIp(req) || undefined);
  }
}

/** Super Admin › Site: cadastro pelo site, e-mail de boas-vindas e os testes criados. */
@Controller({ path: 'platform/site', version: '1' })
@SkipTenant()
@Public()
@UseGuards(PlatformHostGuard, PlatformSessionGuard)
export class PlatformSiteController {
  constructor(private readonly svc: SiteService) {}

  @Get()
  async overview() {
    const [settings, trials] = await Promise.all([this.svc.settings(), this.svc.trials()]);
    return { settings, trials };
  }

  @Put('settings')
  save(
    @Body(new ZodPipe(SiteSettingsBody)) b: z.infer<typeof SiteSettingsBody>,
    @Req() req: Request,
  ) {
    return this.svc.saveSettings(b, actor(req));
  }

  @Post('test-email')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 6 } })
  test(@Body(new ZodPipe(TestEmailBody)) b: z.infer<typeof TestEmailBody>) {
    return this.svc.testEmail(b.to);
  }

  /**
   * Aba Criação do restaurante: quanto a IA gastou em cada etapa da criação pelo site (montar o
   * site, ler o cardápio, sugerir o estoque e os primeiros passos), pela chave do sistema.
   */
  @Get('creation/:tenantId')
  creation(@Param('tenantId', new ParseUUIDPipe()) tenantId: string) {
    return this.svc.creation(tenantId);
  }

  /** Aba Criações: cada criação pelo site (virou restaurante ou não), gasto de IA e contrato. */
  @Get('creations')
  creations() {
    return this.svc.creations();
  }

  @Get('creations/session/:session')
  creationSession(@Param('session') session: string) {
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(session))
      throw new UnprocessableEntityException('Sessão inválida');
    return this.svc.creationSession(session);
  }

  @Get('email-preview')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  @Header('Content-Security-Policy', EMAIL_PREVIEW_CSP)
  emailPreview() {
    return this.svc.emailPreview();
  }

  @Post('customer-test-email')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 6 } })
  testCustomer(@Body(new ZodPipe(TestEmailBody)) b: z.infer<typeof TestEmailBody>) {
    return this.svc.testCustomerEmail(b.to);
  }

  @Get('customer-email-preview')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  @Header('Content-Security-Policy', EMAIL_PREVIEW_CSP)
  customerEmailPreview() {
    return this.svc.customerEmailPreview();
  }
}

/** Super Admin › Site › Site com IA: chave, modelo, limites de tokens e o consumo de cada site. */
@Controller({ path: 'platform/site-ai', version: '1' })
@SkipTenant()
@Public()
@UseGuards(PlatformHostGuard, PlatformSessionGuard)
export class PlatformSiteAiController {
  constructor(private readonly ai: SiteAiService) {}

  @Get()
  overview() {
    return this.ai.overview();
  }

  @Put('settings')
  save(@Body(new ZodPipe(SiteAiSettingsBody)) b: SiteAiSettingsInput, @Req() req: Request) {
    return this.ai.save(b, actor(req));
  }

  /** Gera um site de teste pelo painel (conta nos limites de tokens, não no do visitante). */
  @Post('try')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 6 } })
  try(@Body(new ZodPipe(SiteAiSource)) b: SiteAiSourceInput, @Req() req: Request) {
    return this.ai.generate(b, req.ip, actor(req));
  }

  @Get('generations/:id')
  draft(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.ai.draft(id);
  }
}
