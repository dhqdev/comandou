import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { z } from 'zod';
import { Public, SkipTenant } from '../common/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { PlatformHostGuard, PlatformSessionGuard } from './platform-auth';
import { PlatformFiscalPanelService } from './platform-fiscal-panel.service';
import { PlatformFiscalService } from './platform-fiscal.service';
import type { Actor } from './platform.service';

const actor = (req: Request): Actor => ({ admin: req.platformAdmin!, ip: req.ip });

const ConfigBody = z.object({
  enabled: z.boolean(),
  defaultProvider: z.enum(['focus', 'comandou']),
  // 890 a 899 são da nota avulsa e 900 a 999 da contingência antiga: ficam de fora.
  series: z.number().int().min(1, 'Série de 1 a 889').max(889, 'Série de 1 a 889'),
  respTec: z
    .object({
      cnpj: z.string().trim().min(14).max(18),
      contact: z.string().trim().min(2, 'Informe o nome do contato').max(60),
      email: z.string().trim().toLowerCase().email('E-mail inválido').max(60),
      phone: z
        .string()
        .trim()
        .max(20)
        .refine((v) => /^\d{6,14}$/.test(v.replace(/\D/g, '')), 'Telefone inválido'),
    })
    .nullable(),
});

const UfParam = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, 'Estado inválido');

const CsrtBody = z.object({
  id: z
    .string()
    .trim()
    .regex(/^\d{1,2}$/, 'O id do CSRT tem 1 ou 2 números'),
  code: z
    .string()
    .trim()
    .min(16, 'CSRT curto demais')
    .max(64, 'CSRT longo demais')
    .regex(/^[A-Za-z0-9]+$/, 'O CSRT tem só letras e números'),
});

const PeriodQuery = z.enum(['hoje', '7d', '30d']).catch('7d');

const NotifyBody = z.object({ where: z.enum(['focus', 'comandou']) });

const Day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida')
  .refine((v) => !Number.isNaN(Date.parse(`${v}T12:00:00Z`)), 'Data inválida')
  .nullable();

const CalendarBody = z
  .object({
    homologAt: Day.optional(),
    productionAt: Day.optional(),
    status: z.enum(['acompanhando', 'pendente', 'pronto', 'nao_afeta']).optional(),
    ticketNumber: z.number().int().min(1).max(99_999_999).nullable().optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), 'Nada para mudar');

const SwitchBody = z.object({
  kind: z.enum(['nfce', 'nfe']),
  provider: z.enum(['focus', 'comandou']),
});

/**
 * Super Admin › Emissor fiscal: configuração do emissor do Comandou e a troca de emissor de
 * cada restaurante (com motivo do bloqueio, prévia do que muda e desfazer).
 */
@Controller({ path: 'platform/fiscal-emitter', version: '1' })
@SkipTenant()
@Public()
@UseGuards(PlatformHostGuard, PlatformSessionGuard)
export class PlatformFiscalController {
  constructor(
    private readonly svc: PlatformFiscalService,
    private readonly panel: PlatformFiscalPanelService,
  ) {}

  /** Visão geral, Restaurantes e Certificados (um retrato só, guardado 30 s). */
  @Get('panel')
  overview() {
    return this.panel.panel();
  }

  @Get('rejections')
  rejections(@Query('period', new ZodPipe(PeriodQuery)) period: z.infer<typeof PeriodQuery>) {
    return this.panel.rejections(period);
  }

  @Get('states')
  states() {
    return this.panel.states();
  }

  @Post('states/check')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 4 } })
  checkStates(@Req() req: Request) {
    return this.panel.checkStates(actor(req));
  }

  @Post('certificates/:id/notify')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  notify(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(NotifyBody)) b: z.infer<typeof NotifyBody>,
    @Req() req: Request,
  ) {
    return this.panel.notifyCertificate(id, b.where, actor(req));
  }

  @Post('tenants/:id/unpause')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  unpause(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: Request) {
    return this.panel.unpause(id, actor(req));
  }

  @Get('calendar')
  calendar() {
    return this.panel.calendar();
  }

  @Patch('calendar/:id')
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  updateCalendar(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(CalendarBody)) b: z.infer<typeof CalendarBody>,
    @Req() req: Request,
  ) {
    return this.panel.updateCalendar(id, b, actor(req));
  }

  @Get('config')
  config() {
    return this.svc.config();
  }

  @Put('config')
  saveConfig(@Body(new ZodPipe(ConfigBody)) b: z.infer<typeof ConfigBody>, @Req() req: Request) {
    return this.svc.saveConfig(b, actor(req));
  }

  @Put('csrt/:uf')
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  saveCsrt(
    @Param('uf', new ZodPipe(UfParam)) uf: string,
    @Body(new ZodPipe(CsrtBody)) b: z.infer<typeof CsrtBody>,
    @Req() req: Request,
  ) {
    return this.svc.saveCsrt(uf, b, actor(req));
  }

  @Post('csrt/:uf/remove')
  @HttpCode(200)
  removeCsrt(@Param('uf', new ZodPipe(UfParam)) uf: string, @Req() req: Request) {
    return this.svc.removeCsrt(uf, actor(req));
  }

  @Get('tenants/:id')
  tenant(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.svc.tenant(id);
  }

  @Post('tenants/:id/provider')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  switchProvider(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(SwitchBody)) b: z.infer<typeof SwitchBody>,
    @Req() req: Request,
  ) {
    return this.svc.switchProvider(id, b, actor(req));
  }
}
