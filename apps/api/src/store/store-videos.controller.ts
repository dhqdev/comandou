import {
  Body,
  Controller,
  Get,
  Headers,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { CurrentTenant, CurrentUser, Public, RequirePermission } from '../common/decorators';
import { one, q } from '../common/sql';
import { ZodPipe } from '../common/zod.pipe';
import { DatabaseService } from '../database/database.service';
import { sniffVideo } from '../store-chat/store-chat.service';
import type { AuthenticatedUser, ResolvedTenant } from '../tenancy/tenant.types';
import { videoUrl } from './store.service';
import { videoRange } from './video-range';

export const VIDEO_TYPES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);
/** Vídeo de banner: curto (uns 30 s), no mesmo limite dos vídeos da conversa. */
export const MAX_VIDEO_BYTES = 20 * 1024 * 1024;
/** Espaço dos vídeos do cardápio de cada restaurante. */
export const VIDEOS_QUOTA = 300 * 1024 * 1024;
/** Pedaço máximo por resposta (o navegador pede o resto conforme toca). */
const CHUNK = 2 * 1024 * 1024;

const Dim = z.coerce.number().int().min(1).max(8192).optional();

/**
 * Vídeos dos banners do cardápio (0.289). Ficam no banco do restaurante, como os da conversa, e
 * a leitura é pública (o cardápio mostra) e imutável: trocar o vídeo gera outro id. Vídeo que
 * nenhum banner usa há mais de um dia sai no próximo envio.
 */
@Controller({ path: 'videos', version: '1' })
export class StoreVideosController {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  @Post()
  @RequirePermission('catalog:write', 'settings:manage')
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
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
    if (!VIDEO_TYPES.has(mime) || !Buffer.isBuffer(body))
      throw new UnprocessableEntityException('Envie o vídeo em MP4, MOV ou WebM');
    if (body.length === 0 || body.length > MAX_VIDEO_BYTES)
      throw new UnprocessableEntityException('Vídeo maior que 20 MB: use um mais curto');
    const real = sniffVideo(body);
    if (!real || !VIDEO_TYPES.has(real))
      throw new UnprocessableEntityException('O arquivo não é um vídeo válido');
    const row = await this.db.withTenant({ tenantId: t.id, userId: u.id }, async (tx) => {
      // Limpa os vídeos que ficaram sem banner (trocados ou de banner apagado).
      await q(
        tx,
        `DELETE FROM store_videos v
          WHERE v.created_at < now() - interval '1 day' AND v.customer_id IS NULL
            AND NOT EXISTS (SELECT 1 FROM store_banners b WHERE b.video_id = v.id)`,
      );
      const used = await one<{ n: string }>(
        tx,
        // Vídeos dos clientes (comunidade) têm o espaço deles.
        `SELECT COALESCE(sum(size), 0)::text AS n FROM store_videos WHERE customer_id IS NULL`,
      );
      if (Number(used!.n) + body.length > VIDEOS_QUOTA)
        throw new UnprocessableEntityException(
          'Espaço dos vídeos cheio: apague banners com vídeo que não usa mais',
        );
      const v = await one<{ id: string }>(
        tx,
        `INSERT INTO store_videos (tenant_id, content_type, bytes, size, width, height, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [t.id, real, body, body.length, width ?? null, height ?? null, u.id],
      );
      await this.audit.record(tx, {
        tenantId: t.id,
        actorUserId: u.id,
        action: 'store.video_uploaded',
        entity: 'store_video',
        entityId: v!.id,
        data: { size: body.length, type: real },
        ip: req.ip,
      });
      return v!;
    });
    return { id: row.id, url: videoUrl(row.id) };
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 600 } })
  @Get(':id')
  async get(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentTenant() t: ResolvedTenant,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const head = await this.db.withTenant({ tenantId: t.id }, (tx) =>
      one<{ type: string; size: number }>(
        tx,
        `SELECT content_type AS type, size FROM store_videos WHERE id = $1`,
        [id],
      ),
    );
    if (!head) throw new NotFoundException('Vídeo não encontrado');
    res.setHeader('Content-Type', head.type);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const range = videoRange(req.headers.range, head.size, CHUNK);
    if (range === 'bad') {
      res.status(416).setHeader('Content-Range', `bytes */${head.size}`);
      res.end();
      return;
    }
    const start = range?.start ?? 0;
    const len = range ? range.end - range.start + 1 : head.size;
    // Só o pedaço sai do banco (a coluna fica sem compressão, então o substring é direto).
    const part = await this.db.withTenant({ tenantId: t.id }, (tx) =>
      one<{ bytes: Buffer }>(
        tx,
        `SELECT substring(bytes FROM $2 FOR $3) AS bytes FROM store_videos WHERE id = $1`,
        [id, start + 1, len],
      ),
    );
    if (!part) throw new NotFoundException('Vídeo não encontrado');
    if (range) {
      res.status(206);
      res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${head.size}`);
    }
    res.setHeader('Content-Length', String(part.bytes.length));
    res.end(part.bytes);
  }
}
