import { INestApplication, VersioningType } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { apiHeaders } from './common/api-headers';
import { requestContext } from './common/request-context';
import { Env } from './config/env';
import { CHUNK_LIMIT } from './migration/protocol';
import { INBOX_FILE_TYPE } from './messaging/wa-inbox-rules';
import { DOCUMENT_UPLOAD_PATH } from './common/chat-document';

/** Mensagem do WhatsApp com áudio ou foto, vinda do gateway (ver apps/whatsapp-gateway/forwarder). */
export const WA_MEDIA_JSON = 'application/vnd.comandou.wa+json';

export async function createApp(
  env: Env,
  opts: { logger?: boolean } = {},
): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(env), {
    bufferLogs: true,
    // Corpo cru do JSON em req.rawBody: os webhooks dos aplicativos assinam o corpo como veio.
    rawBody: true,
    logger: opts.logger === false ? false : undefined,
  });
  if (opts.logger !== false) app.useLogger(app.get(Logger));
  app.set('trust proxy', env.TRUST_PROXY ? 1 : false);
  app.getHttpAdapter().getInstance().locals.loginRateLimit = env.AUTH_LOGIN_RATE_LIMIT;
  app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: false })); // CSP do SPA é definida no Nginx.
  // no-store e CSP fechada em toda resposta (cada rota que precisa de outra põe a sua).
  app.use(apiHeaders);
  // Resposta em texto (JSON, CSV) sai compactada: no celular a lista de pedidos cai de ~300 KB para
  // ~40 KB. Foto, vídeo e PDF já são compactados e o `compressible` os deixa como estão; a resposta
  // em pedaços da IA (text/event-stream) vai com `no-transform` e também não entra.
  app.use(compression({ threshold: 1024 }));
  // Requisição em andamento para a auditoria (marca o que foi feito num acesso de suporte).
  app.use(requestContext);
  app.use(cookieParser());
  // O corpo grande do gateway (abaixo) só entra na rota interna dele: em qualquer outra, 415 antes
  // de ler (ninguém de fora manda 12 MB de JSON para uma rota pública).
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (
      (req.headers['content-type'] ?? '').startsWith(WA_MEDIA_JSON) &&
      !req.path.endsWith('/internal/whatsapp/inbound')
    ) {
      res.status(415).json({ statusCode: 415, message: 'Tipo de conteúdo não aceito' });
      return;
    }
    // Documento qualquer (caixa do WhatsApp, 0.351; outros chats, 0.353): tipo próprio, só nas
    // rotas de envio de documento (`DOCUMENT_UPLOAD_PATH`).
    if (
      (req.headers['content-type'] ?? '').startsWith(INBOX_FILE_TYPE) &&
      !DOCUMENT_UPLOAD_PATH.test(req.path)
    ) {
      res.status(415).json({ statusCode: 415, message: 'Tipo de conteúdo não aceito' });
      return;
    }
    next();
  });
  app.useBodyParser('json', { limit: '256kb' });
  // Mensagem recebida no WhatsApp com arquivo (áudio, foto, vídeo ou documento; o gateway manda o
  // arquivo junto, até 16 MB em base64, 0.351). Tipo próprio do gateway: nenhuma outra rota
  // aceita, e a interna confere o token.
  app.useBodyParser('json', { limit: '23mb', type: WA_MEDIA_JSON });
  // Fotos (POST /media): o corpo é a própria imagem, já reduzida pelo navegador.
  app.useBodyParser('raw', { type: ['image/webp', 'image/jpeg', 'image/png'], limit: '3mb' });
  // PDF: comprovante do Pix e importação do cardápio (cada rota limita a 3 MB) e o cardápio que
  // a IA manda no WhatsApp (até 10 MB, conferido na rota).
  app.useBodyParser('raw', { type: 'application/pdf', limit: '10mb' });
  // Vídeos da conversa do cliente com a loja (até 20 MB; a rota confere tipo e assinatura).
  app.useBodyParser('raw', {
    type: ['video/mp4', 'video/webm', 'video/quicktime'],
    limit: '20mb',
  });
  // Qualquer documento dos chats (até 16 MB; só nas rotas de documento, acima).
  app.useBodyParser('raw', { type: INBOX_FILE_TYPE, limit: '16mb' });
  // Áudio gravado na caixa de conversas do WhatsApp (até 16 MB; a rota confere a assinatura).
  app.useBodyParser('raw', {
    type: ['audio/ogg', 'audio/webm', 'audio/mp4', 'audio/mpeg'],
    limit: '16mb',
  });
  // Migrar cliente: blocos do pacote vindos da instalação de origem (rota confere o token).
  app.useBodyParser('raw', { type: 'application/octet-stream', limit: CHUNK_LIMIT });
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.enableShutdownHooks();

  if (env.NODE_ENV !== 'production') {
    const doc = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle('Comandou API')
        .setVersion('v1')
        .addCookieAuth('cm_sid')
        .build(),
    );
    SwaggerModule.setup('api/docs', app, doc);
  }
  return app;
}
