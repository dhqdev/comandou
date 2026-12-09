import { Body, Controller, Get, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { z } from 'zod';
import { Public, SkipTenant } from '../../common/decorators';
import { ZodPipe } from '../../common/zod.pipe';
import { PlatformHostGuard, PlatformSessionGuard } from '../platform-auth';
import type { Actor } from '../platform.service';
import { QUESTION_MAX } from './ask';
import { FiscalAskService } from './fiscal-ask.service';
import { FiscalDailyService } from './fiscal-daily.service';

const actor = (req: Request): Actor => ({ admin: req.platformAdmin!, ip: req.ip });

const AskBody = z.object({
  question: z
    .string()
    .trim()
    .min(3, 'Escreva a pergunta')
    .max(QUESTION_MAX, `Pergunta longa demais (até ${QUESTION_MAX} letras)`),
});

/**
 * Super Admin › Emissor fiscal: a leitura diária (Atualizações) e o Pergunte à IA. Só o painel
 * (host do Super Admin e sessão); nada disso existe no endereço do restaurante.
 */
@Controller({ path: 'platform/fiscal-emitter', version: '1' })
@SkipTenant()
@Public()
@UseGuards(PlatformHostGuard, PlatformSessionGuard)
export class PlatformFiscalAiController {
  constructor(
    private readonly daily: FiscalDailyService,
    private readonly asks: FiscalAskService,
  ) {}

  /** A última leitura diária, as dos 14 dias antes e a situação de cada página oficial. */
  @Get('daily')
  history() {
    return this.daily.history();
  }

  /** Ler agora (refaz a leitura de hoje; no máximo a cada 10 minutos). */
  @Post('daily/run')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 2 } })
  run(@Req() req: Request) {
    return this.daily.runNow(actor(req));
  }

  @Get('ask')
  questions(@Req() req: Request) {
    return this.asks.list(actor(req));
  }

  @Post('ask')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  ask(@Body(new ZodPipe(AskBody)) b: z.infer<typeof AskBody>, @Req() req: Request) {
    return this.asks.ask(b.question, actor(req));
  }
}
