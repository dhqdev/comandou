import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  Res,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { ctxOf } from '../common/context';
import { CurrentTenant, CurrentUser, RequirePermission } from '../common/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { videoRange } from '../store/video-range';
import type { AuthenticatedUser, ResolvedTenant } from '../tenancy/tenant.types';
import { MAX_INBOX_UPLOAD, WaInboxService } from './wa-inbox.service';
import { normalizePhone } from './messaging.service';
import { attachmentHeader, INBOX_FILE_TYPE } from './wa-inbox-rules';

const ChatsQuery = z.object({
  q: z.string().trim().max(60).optional(),
  before: z.string().datetime({ offset: true }).optional(),
  filter: z.enum(['unread', 'team', 'ai']).optional(),
});
const Before = z.object({ before: z.string().datetime({ offset: true }).optional() });
const Send = z
  .object({
    text: z.string().trim().max(4000).optional(),
    mediaId: z.string().uuid().nullable().optional(),
    seconds: z.number().min(0).max(3600).optional(),
  })
  .refine((b) => !!b.text || !!b.mediaId, 'Escreva uma mensagem');
const Start = z.object({
  phone: z.string().trim().min(8).max(30),
  text: z.string().trim().min(1).max(4000),
});
const Ai = z.object({ paused: z.boolean() });
const ContactsQuery = z.object({ q: z.string().trim().max(60).optional() });
const Typing = z.object({ kind: z.enum(['typing', 'recording']).default('typing') });
const UploadQuery = z.object({
  seconds: z.coerce.number().min(0).max(3600).optional(),
  /** Nome do arquivo (documento e vídeo, 0.351). */
  name: z.string().trim().max(255).optional(),
  /** Nota de voz gravada na tela (0.386): passa pelo tratamento de áudio. */
  voice: z.literal('1').optional(),
});
const Quick = z.object({
  replies: z
    .array(
      z.object({
        shortcut: z.string().trim().min(1).max(40),
        title: z.string().trim().max(60).nullable().optional(),
        body: z.string().trim().min(1).max(1000),
      }),
    )
    .max(50),
});

const UPLOAD_TYPES = new Set([
  'audio/ogg',
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/quicktime',
  'video/webm',
  INBOX_FILE_TYPE,
]);

/**
 * Caixa de conversas do WhatsApp (Sistema › WhatsApp): quem gerencia o WhatsApp da loja lê e
 * responde as conversas, vê a IA atendendo e assume ou devolve cada conversa.
 */
@Controller({ path: 'messaging', version: '1' })
@RequirePermission('messaging:manage')
export class WaInboxController {
  constructor(private readonly inbox: WaInboxService) {}

  @Get('inbox/state')
  state(@CurrentTenant() t: ResolvedTenant, @CurrentUser() u: AuthenticatedUser) {
    return this.inbox.state(ctxOf(t, u));
  }

  @Get('inbox/chats')
  chats(
    @Query(new ZodPipe(ChatsQuery)) f: z.infer<typeof ChatsQuery>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.inbox.listChats(ctxOf(t, u), f);
  }

  @Post('inbox/chats')
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  start(
    @Body(new ZodPipe(Start)) b: z.infer<typeof Start>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    const phone = normalizePhone(b.phone);
    if (!phone) throw new UnprocessableEntityException('Telefone inválido: use DDD + número');
    return this.inbox.start(ctxOf(t, u, req), phone, b.text);
  }

  @Get('inbox/chats/:id')
  chat(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.inbox.chat(ctxOf(t, u), id);
  }

  /** Cliente da conversa: cadastro, quantos pedidos e o pedido do topo (status e itens). */
  @Get('inbox/chats/:id/customer')
  customer(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.inbox.customer(ctxOf(t, u), id);
  }

  /** Foto do perfil do cliente no WhatsApp (JPEG pequeno); 404 quando ele não tem ou esconde. */
  @Get('inbox/chats/:id/avatar')
  @Throttle({ default: { ttl: 60_000, limit: 240 } })
  async avatar(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const img = await this.inbox.avatar(ctxOf(t, u), id);
    // Foto de cliente: só este navegador guarda, por algumas horas (o endereço muda com a foto).
    res.setHeader('Cache-Control', 'private, max-age=21600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!img) {
      res.status(404).json({ statusCode: 404, message: 'Sem foto' });
      return;
    }
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Content-Length', String(img.length));
    res.end(img);
  }

  /** Agenda importada do celular da loja + clientes do Comandou, para começar uma conversa. */
  @Get('inbox/contacts')
  contacts(
    @Query(new ZodPipe(ContactsQuery)) f: z.infer<typeof ContactsQuery>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.inbox.contacts(ctxOf(t, u), f);
  }

  /** Importa a agenda do celular da loja (o WhatsApp manda os contatos de novo). */
  @Post('inbox/contacts/import')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 3 } })
  importContacts(
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.inbox.importContacts(ctxOf(t, u, req));
  }

  @Get('inbox/chats/:id/messages')
  messages(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query(new ZodPipe(Before)) f: z.infer<typeof Before>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.inbox.messages(ctxOf(t, u), id, f.before);
  }

  @Get('inbox/messages/:id')
  message(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.inbox.message(ctxOf(t, u), id);
  }

  /** A loja reage com um emoji (o mesmo de novo, ou vazio, tira). */
  @Post('inbox/messages/:id/react')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  react(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(z.object({ emoji: z.string().max(16) }))) b: { emoji: string },
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.inbox.react(ctxOf(t, u), id, b.emoji);
  }

  @Post('inbox/chats/:id/read')
  @HttpCode(200)
  read(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.inbox.read(ctxOf(t, u), id);
  }

  @Post('inbox/chats/:id/messages')
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  send(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(Send)) b: z.infer<typeof Send>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.inbox.send(ctxOf(t, u, req), id, b);
  }

  /**
   * Áudio gravado na caixa ou foto, antes da mensagem: o corpo é o próprio arquivo (o tipo é
   * conferido no conteúdo). Devolve o id que vai em `mediaId`.
   */
  @Post('inbox/uploads')
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  upload(
    @Body() body: unknown,
    @Headers('content-type') type: string | undefined,
    @Query(new ZodPipe(UploadQuery)) f: z.infer<typeof UploadQuery>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    const mime = (type ?? '').split(';')[0]!.trim().toLowerCase();
    if (!UPLOAD_TYPES.has(mime) || !Buffer.isBuffer(body) || !body.length)
      throw new UnprocessableEntityException('Envie um arquivo');
    if (body.length > MAX_INBOX_UPLOAD)
      throw new UnprocessableEntityException('Arquivo maior que 16 MB');
    return this.inbox.upload(ctxOf(t, u), body, {
      seconds: f.seconds,
      name: f.name,
      mime,
      document: mime === INBOX_FILE_TYPE,
      voice: f.voice === '1',
    });
  }

  @Post('inbox/chats/:id/typing')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  typing(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(Typing)) b: z.infer<typeof Typing>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.inbox.typing(ctxOf(t, u), id, b.kind);
  }

  /** Assumir (a IA fica quieta) ou devolver a conversa para a IA. */
  @Post('inbox/chats/:id/ai')
  @HttpCode(200)
  ai(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(Ai)) b: z.infer<typeof Ai>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.inbox.setAi(ctxOf(t, u, req), id, b.paused);
  }

  /** Arquivo de uma mensagem. Com Range (o Safari só toca áudio e vídeo assim). */
  @Get('inbox/media/:id')
  async file(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const f = await this.inbox.media(ctxOf(t, u), id);
    const total = f.data.length;
    res.setHeader('Content-Type', f.mime);
    // Conversa de cliente: só este navegador guarda, e por pouco tempo.
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // Foto, áudio e vídeo abrem na tela; documento sempre baixa (o PDF abre no leitor), 0.351.
    const plays = /^(image\/(jpeg|png|webp|gif)|audio\/|video\/)/.test(f.mime);
    res.setHeader(
      'Content-Disposition',
      plays ? 'inline' : attachmentHeader(f.name, f.mime === 'application/pdf'),
    );
    const range = videoRange(req.headers.range, total, total);
    if (range === 'bad') {
      res.status(416).setHeader('Content-Range', `bytes */${total}`);
      res.end();
      return;
    }
    const part = range ? f.data.subarray(range.start, range.end + 1) : f.data;
    if (range) {
      res.status(206);
      res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${total}`);
    }
    res.setHeader('Content-Length', String(part.length));
    res.end(part);
  }

  @Get('quick-replies')
  quick(@CurrentTenant() t: ResolvedTenant, @CurrentUser() u: AuthenticatedUser) {
    return this.inbox.quickReplies(ctxOf(t, u));
  }

  @Put('quick-replies')
  saveQuick(
    @Body(new ZodPipe(Quick)) b: z.infer<typeof Quick>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.inbox.saveQuickReplies(ctxOf(t, u, req), b.replies);
  }
}
