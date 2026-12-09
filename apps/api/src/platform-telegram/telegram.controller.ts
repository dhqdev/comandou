import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { z } from 'zod';
import { Public, SkipCsrf, SkipTenant } from '../common/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { PlatformHostGuard, PlatformSessionGuard } from '../platform/platform-auth';
import type { Actor } from '../platform/platform.service';
import { TelegramClient, TOKEN_RE } from './telegram.client';
import { TelegramService } from './telegram.service';
import { TOPIC_IDS } from './tg-menu';

const Id = z.string().uuid('id inválido');
const Settings = z.object({
  enabled: z.boolean(),
  summaryHour: z.number().int().min(0).max(23).nullable(),
});
const ChatPatch = z.object({
  alerts: z.boolean().optional(),
  summary: z.boolean().optional(),
  topics: z
    .array(z.enum(TOPIC_IDS as [string, ...string[]]))
    .max(TOPIC_IDS.length)
    .optional(),
});
/** Token colado do celular vem com espaço ou quebra de linha no meio: tira tudo antes de conferir. */
const noSpaces = (s: string) => s.replace(/\s+/g, '');
const TokenBody = z.object({
  token: z
    .string()
    .max(200)
    .transform(noSpaces)
    .pipe(
      z
        .string()
        .regex(
          TOKEN_RE,
          'Token em formato estranho: o do BotFather é parecido com 123456789:AAH… (números, dois-pontos e 35 letras)',
        ),
    ),
});
const TokenTest = z.object({
  token: z.string().max(200).transform(noSpaces).optional(),
});
const Hook = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/);

const actor = (req: Request): Actor => ({ admin: req.platformAdmin!, ip: req.ip });

/** Super Admin › Telegram: o bot, quem recebe e os avisos. Só o painel. */
@Controller({ path: 'platform/telegram', version: '1' })
@SkipTenant()
@Public()
@UseGuards(PlatformHostGuard, PlatformSessionGuard)
export class TelegramController {
  constructor(private readonly svc: TelegramService) {}

  @Get()
  overview(@Req() req: Request) {
    const a = req.platformAdmin!;
    return this.svc.overview({ id: a.id, name: a.name });
  }

  @Post('connect')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  connect(@Req() req: Request) {
    return this.svc.connect(actor(req));
  }

  @Post('disconnect')
  @HttpCode(200)
  async disconnect(@Req() req: Request) {
    await this.svc.disconnect(actor(req));
    return { ok: true };
  }

  @Put('settings')
  async settings(@Body(new ZodPipe(Settings)) b: z.infer<typeof Settings>, @Req() req: Request) {
    await this.svc.saveSettings(b, actor(req));
    return { ok: true };
  }

  @Post('link')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  link(@Req() req: Request) {
    return this.svc.linkCode(actor(req));
  }

  @Patch('chats/:id')
  async updateChat(
    @Param('id', new ZodPipe(Id)) id: string,
    @Body(new ZodPipe(ChatPatch)) b: z.infer<typeof ChatPatch>,
    @Req() req: Request,
  ) {
    await this.svc.updateChat(id, b as Parameters<TelegramService['updateChat']>[1], actor(req));
    return { ok: true };
  }

  @Delete('chats/:id')
  async removeChat(@Param('id', new ZodPipe(Id)) id: string, @Req() req: Request) {
    await this.svc.removeChat(id, actor(req));
    return { ok: true };
  }

  @Post('chats/:id/test')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  test(@Param('id', new ZodPipe(Id)) id: string) {
    return this.svc.testChat(id);
  }

  @Post('summary')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 4 } })
  summary() {
    return this.svc.sendSummary();
  }
}

/** Super Admin › Credenciais › Telegram: o token do bot (cifrado; nunca volta para a tela). */
@Controller({ path: 'platform/credentials/telegram', version: '1' })
@SkipTenant()
@Public()
@UseGuards(PlatformHostGuard, PlatformSessionGuard)
export class TelegramCredentialController {
  constructor(
    private readonly tg: TelegramClient,
    private readonly svc: TelegramService,
  ) {}

  /** Salva e já tenta ligar o webhook (com https); se não der, a tela do Telegram mostra o porquê. */
  @Put()
  async save(@Body(new ZodPipe(TokenBody)) b: z.infer<typeof TokenBody>, @Req() req: Request) {
    const test = await this.tg.test(b.token);
    if (!test.ok) return { saved: false, error: test.error };
    await this.tg.save(b.token, actor(req));
    await this.svc.forgetBot();
    try {
      const r = await this.svc.connect(actor(req));
      return { saved: true, connected: true, bot: r.bot };
    } catch (e) {
      return {
        saved: true,
        connected: false,
        bot: { username: test.username },
        error: (e as Error).message,
      };
    }
  }

  @Post('remove')
  @HttpCode(200)
  async remove(@Req() req: Request) {
    await this.svc.disconnect(actor(req)).catch(() => 0);
    await this.tg.remove(actor(req));
    await this.svc.forgetBot();
    return { ok: true };
  }

  @Post('test')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  test(@Body(new ZodPipe(TokenTest)) b: z.infer<typeof TokenTest>) {
    return this.tg.test(b.token || undefined);
  }
}

/**
 * Webhook do Telegram em admin.<base>/api/v1/platform/telegram/webhook/<pedaço aleatório>. Sem
 * sessão e sem o cabeçalho anti-CSRF: vale o pedaço do endereço e o segredo do cabeçalho
 * X-Telegram-Bot-Api-Secret-Token (guardado só como sha256), com limite por minuto.
 */
@Controller({ path: 'platform/telegram/webhook', version: '1' })
@SkipTenant()
@Public()
@SkipCsrf()
@UseGuards(PlatformHostGuard)
@Throttle({ default: { ttl: 60_000, limit: 300 } })
export class TelegramWebhookController {
  constructor(private readonly svc: TelegramService) {}

  @Post(':hook')
  @HttpCode(200)
  hook(@Param('hook', new ZodPipe(Hook)) hook: string, @Req() req: Request) {
    return this.svc.webhook(hook, req.get('x-telegram-bot-api-secret-token'), req.body);
  }
}
