import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { COMMUNITY_LIMITS } from '@comandou/shared';
import type { Request } from 'express';
import { z } from 'zod';
import { CurrentTenant, CurrentUser, Public, RequirePermission } from '../common/decorators';
import { sniff } from '../common/file-sniff';
import { ZodPipe } from '../common/zod.pipe';
import { sniffVideo } from '../store-chat/store-chat.service';
import { IMAGE_TYPES, MAX_IMAGE_BYTES } from '../store/store.controller';
import { cookieOf, CUSTOMER_COOKIE, CustomersService } from '../store/customers.service';
import type { AuthenticatedUser, ResolvedTenant } from '../tenancy/tenant.types';
import { CommunityService } from './community.service';
import { mp4DurationMs } from './mp4-duration';

const Dim = z.coerce.number().int().min(1).max(4096).optional();
const Cursor = z.string().max(120).optional();
const Handle = z.string().min(1).max(30);
const Toggle = (key: string) => z.object({ [key]: z.boolean() });

const NewPost = z.object({
  orderId: z.string().uuid().nullable().optional(),
  productIds: z.array(z.string().uuid()).max(COMMUNITY_LIMITS.items).default([]),
  media: z
    .array(
      z.object({
        imageId: z.string().uuid(),
        videoId: z.string().uuid().nullable().optional(),
        width: z.number().int().min(1).max(4096).optional(),
        height: z.number().int().min(1).max(4096).optional(),
      }),
    )
    .min(1, 'Escolha ao menos uma foto ou vídeo')
    .max(COMMUNITY_LIMITS.media),
  rating: z.number().int().min(1).max(5).nullable().optional(),
  liked: z.array(z.string().max(60)).max(16).default([]),
  disliked: z.array(z.string().max(60)).max(16).default([]),
  // O que menos gostou, com as palavras do cliente (03/12); `disliked` fica para apps antigos.
  dislikedText: z.string().max(COMMUNITY_LIMITS.dislikedText).nullable().optional(),
  caption: z.string().max(COMMUNITY_LIMITS.caption).nullable().optional(),
});
/** Post da loja: as mesmas fotos e vídeos do post do cliente, sem nota nem pedido. */
const StorePost = z.object({
  caption: z.string().max(COMMUNITY_LIMITS.caption).nullable().optional(),
  productIds: z.array(z.string().uuid()).max(COMMUNITY_LIMITS.items).default([]),
  media: NewPost.shape.media,
  pin: z.boolean().optional(),
});
const NewComment = z.object({
  body: z.string().max(COMMUNITY_LIMITS.comment),
  parentId: z.string().uuid().nullable().optional(),
});
const Profile = z.object({
  handle: z.string().max(30),
  name: z.string().max(60),
  bio: z.string().max(400).nullable().optional(),
});
const Report = z.object({ reason: z.enum(['spam', 'ofensivo', 'falso', 'outro']) });
const Tags = z.array(z.string().max(60)).max(40);
const Settings = z.object({
  whoPosts: z.enum(['ordered', 'account']),
  allowVideo: z.boolean(),
  allowComments: z.boolean(),
  allowFollow: z.boolean(),
  showFeed: z.boolean(),
  showOnItem: z.boolean(),
  showWatch: z.boolean(),
  postPoints: z.number().int().min(0).max(1000),
  likedTags: Tags,
  dislikedTags: Tags,
  blockedWords: z.array(z.string().max(60)).max(200),
});

/**
 * Comunidade no cardápio do cliente (`/store/community/...`). Ler é público (o cardápio mostra o
 * feed e os posts do item); postar, curtir, comentar, salvar, seguir e denunciar pedem a conta
 * do cliente (cookie `cm_cid`), conferida em cada chamada.
 */
@Controller({ path: 'store/community', version: '1' })
export class StoreCommunityController {
  constructor(
    private readonly community: CommunityService,
    private readonly customers: CustomersService,
  ) {}

  private me(t: ResolvedTenant, req: Request) {
    return this.customers.resolve(t.id, cookieOf(req, CUSTOMER_COOKIE));
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 120 } })
  @Get('feed')
  async feed(
    @Query('tab', new ZodPipe(z.enum(['all', 'following']).default('all')))
    tab: 'all' | 'following',
    @Query('cursor', new ZodPipe(Cursor)) cursor: string | undefined,
    @CurrentTenant() t: ResolvedTenant,
    @Req() req: Request,
  ) {
    return this.community.feed(t.id, await this.me(t, req), tab, cursor);
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @Get('trending')
  async trending(@CurrentTenant() t: ResolvedTenant, @Req() req: Request) {
    return this.community.trending(t.id, await this.me(t, req));
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 120 } })
  @Get('me')
  async mine(@CurrentTenant() t: ResolvedTenant, @Req() req: Request) {
    return this.community.me(t.id, await this.me(t, req));
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @Put('me')
  async saveProfile(
    @Body(new ZodPipe(Profile)) b: z.infer<typeof Profile>,
    @CurrentTenant() t: ResolvedTenant,
    @Req() req: Request,
  ) {
    return this.community.saveProfile(t.id, await this.me(t, req), b);
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Delete('me')
  async leave(@CurrentTenant() t: ResolvedTenant, @Req() req: Request) {
    return this.community.leave(t.id, await this.me(t, req));
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @Get('me/saved')
  async saved(
    @Query('cursor', new ZodPipe(Cursor)) cursor: string | undefined,
    @CurrentTenant() t: ResolvedTenant,
    @Req() req: Request,
  ) {
    return this.community.saved(t.id, await this.me(t, req), cursor);
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @Get('activity')
  async activity(@CurrentTenant() t: ResolvedTenant, @Req() req: Request) {
    return this.community.activity(t.id, await this.me(t, req));
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @Post('activity/seen')
  async seen(@CurrentTenant() t: ResolvedTenant, @Req() req: Request) {
    return this.community.markSeen(t.id, await this.me(t, req));
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @Get('postable')
  async postable(@CurrentTenant() t: ResolvedTenant, @Req() req: Request) {
    return this.community.postable(t.id, await this.me(t, req));
  }

  /** Fechou o convite "Como foi o pedido?" (0.316): ele não volta para este pedido. */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @Post('postable/:orderId/skip')
  async skipPrompt(
    @Param('orderId', new ParseUUIDPipe()) orderId: string,
    @CurrentTenant() t: ResolvedTenant,
    @Req() req: Request,
  ) {
    await this.community.skipPrompt(t.id, await this.me(t, req), orderId);
    return { ok: true };
  }

  /** Buscar pessoas pelo @ ou pelo nome (0.316): tela de busca e sugestões do @. */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 90 } })
  @Get('people')
  async people(
    @Query('q', new ZodPipe(z.string().max(40).optional())) q: string | undefined,
    @CurrentTenant() t: ResolvedTenant,
    @Req() req: Request,
  ) {
    return this.community.people(t.id, await this.me(t, req), q ?? '');
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 120 } })
  @Get('products/:id')
  async product(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentTenant() t: ResolvedTenant,
    @Req() req: Request,
  ) {
    return this.community.product(t.id, await this.me(t, req), id);
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 120 } })
  @Get('watch/:categoryId')
  async watch(
    @Param('categoryId', new ParseUUIDPipe()) id: string,
    @CurrentTenant() t: ResolvedTenant,
    @Req() req: Request,
  ) {
    return this.community.watch(t.id, await this.me(t, req), id);
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 120 } })
  @Get('profiles/:handle')
  async profile(
    @Param('handle', new ZodPipe(Handle)) handle: string,
    @CurrentTenant() t: ResolvedTenant,
    @Req() req: Request,
  ) {
    return this.community.profile(t.id, await this.me(t, req), handle);
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 120 } })
  @Get('profiles/:handle/posts')
  async profilePosts(
    @Param('handle', new ZodPipe(Handle)) handle: string,
    @Query('cursor', new ZodPipe(Cursor)) cursor: string | undefined,
    @CurrentTenant() t: ResolvedTenant,
    @Req() req: Request,
  ) {
    return this.community.profilePosts(t.id, await this.me(t, req), handle, cursor);
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 120 } })
  @Get('profiles/:handle/tagged')
  async tagged(
    @Param('handle', new ZodPipe(Handle)) handle: string,
    @CurrentTenant() t: ResolvedTenant,
    @Req() req: Request,
  ) {
    return this.community.tagged(t.id, await this.me(t, req), handle);
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @Get('profiles/:handle/:kind')
  async follows(
    @Param('handle', new ZodPipe(Handle)) handle: string,
    @Param('kind', new ZodPipe(z.enum(['followers', 'following']))) kind: 'followers' | 'following',
    @CurrentTenant() t: ResolvedTenant,
    @Req() req: Request,
  ) {
    return this.community.follows(t.id, await this.me(t, req), handle, kind);
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @Post('profiles/:handle/follow')
  async follow(
    @Param('handle', new ZodPipe(Handle)) handle: string,
    @Body(new ZodPipe(Toggle('following'))) b: { following: boolean },
    @CurrentTenant() t: ResolvedTenant,
    @Req() req: Request,
  ) {
    return this.community.follow(t.id, await this.me(t, req), handle, b.following);
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 120 } })
  @Get('posts/:id')
  async post(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentTenant() t: ResolvedTenant,
    @Req() req: Request,
  ) {
    return this.community.post(t.id, await this.me(t, req), id);
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post('posts')
  async create(
    @Body(new ZodPipe(NewPost)) b: z.infer<typeof NewPost>,
    @CurrentTenant() t: ResolvedTenant,
    @Req() req: Request,
  ) {
    return this.community.createPost(t.id, await this.me(t, req), b);
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @Delete('posts/:id')
  async remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentTenant() t: ResolvedTenant,
    @Req() req: Request,
  ) {
    return this.community.deletePost(t.id, await this.me(t, req), id);
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 120 } })
  @Post('posts/:id/like')
  async like(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(Toggle('liked'))) b: { liked: boolean },
    @CurrentTenant() t: ResolvedTenant,
    @Req() req: Request,
  ) {
    return this.community.like(t.id, await this.me(t, req), id, b.liked);
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @Post('posts/:id/save')
  async save(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(Toggle('saved'))) b: { saved: boolean },
    @CurrentTenant() t: ResolvedTenant,
    @Req() req: Request,
  ) {
    return this.community.save(t.id, await this.me(t, req), id, b.saved);
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post('posts/:id/report')
  async report(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(Report)) b: z.infer<typeof Report>,
    @CurrentTenant() t: ResolvedTenant,
    @Req() req: Request,
  ) {
    return this.community.report(t.id, await this.me(t, req), id, b.reason);
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @Post('posts/:id/comments')
  async comment(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(NewComment)) b: z.infer<typeof NewComment>,
    @CurrentTenant() t: ResolvedTenant,
    @Req() req: Request,
  ) {
    return this.community.comment(t.id, await this.me(t, req), id, b.body, b.parentId ?? null);
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @Delete('comments/:id')
  async removeComment(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentTenant() t: ResolvedTenant,
    @Req() req: Request,
  ) {
    return this.community.deleteComment(t.id, await this.me(t, req), id);
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 120 } })
  @Post('comments/:id/like')
  async likeComment(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(Toggle('liked'))) b: { liked: boolean },
    @CurrentTenant() t: ResolvedTenant,
    @Req() req: Request,
  ) {
    return this.community.likeComment(t.id, await this.me(t, req), id, b.liked);
  }

  /** Foto do post, já reduzida no aparelho (WebP, JPEG ou PNG até 3 MB). */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @Post('media')
  async media(
    @Body() body: unknown,
    @Headers('content-type') type: string | undefined,
    @Query('w', new ZodPipe(Dim)) w: number | undefined,
    @Query('h', new ZodPipe(Dim)) h: number | undefined,
    @CurrentTenant() t: ResolvedTenant,
    @Req() req: Request,
  ) {
    const mime = (type ?? '').split(';')[0].trim().toLowerCase();
    if (!IMAGE_TYPES.has(mime) || !Buffer.isBuffer(body))
      throw new UnprocessableEntityException('Envie a foto em WebP, JPEG ou PNG');
    if (body.length === 0 || body.length > MAX_IMAGE_BYTES)
      throw new UnprocessableEntityException('Foto vazia ou maior que 3 MB');
    if (sniff(body) !== mime)
      throw new UnprocessableEntityException('O arquivo não é uma imagem válida');
    return this.community.uploadImage(t.id, await this.me(t, req), body, mime, w, h);
  }

  /** Vídeo do post: MP4 ou MOV de até 30 s e 20 MB (a duração é lida no próprio arquivo). */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 6 } })
  @Post('videos')
  async video(
    @Body() body: unknown,
    @Headers('content-type') type: string | undefined,
    @Query('w', new ZodPipe(Dim)) w: number | undefined,
    @Query('h', new ZodPipe(Dim)) h: number | undefined,
    @CurrentTenant() t: ResolvedTenant,
    @Req() req: Request,
  ) {
    const mime = (type ?? '').split(';')[0].trim().toLowerCase();
    if (!['video/mp4', 'video/quicktime'].includes(mime) || !Buffer.isBuffer(body))
      throw new UnprocessableEntityException('Envie o vídeo em MP4 ou MOV');
    if (body.length === 0 || body.length > COMMUNITY_LIMITS.videoBytes)
      throw new UnprocessableEntityException('Vídeo maior que 20 MB: grave um mais curto');
    const real = sniffVideo(body);
    if (real !== 'video/mp4' && real !== 'video/quicktime')
      throw new UnprocessableEntityException('O arquivo não é um vídeo MP4 ou MOV válido');
    const ms = mp4DurationMs(body);
    if (ms === null)
      throw new UnprocessableEntityException('Não deu para ler a duração do vídeo; grave de novo');
    if (ms > COMMUNITY_LIMITS.videoMs)
      throw new UnprocessableEntityException('O vídeo pode ter até 30 segundos');
    return this.community.uploadVideo(
      t.id,
      await this.me(t, req),
      body,
      real,
      Math.max(ms, 1),
      w,
      h,
    );
  }
}

/** Comunidade no painel do restaurante (Loja online › Comunidade): ajustes e moderação. */
@Controller({ path: 'community', version: '1' })
export class CommunityController {
  constructor(private readonly community: CommunityService) {}

  @Get('settings')
  @RequirePermission('settings:manage')
  async settings(@CurrentTenant() t: ResolvedTenant, @CurrentUser() u: AuthenticatedUser) {
    return this.community.staffSettings(t.id, u.id);
  }

  @Put('settings')
  @RequirePermission('settings:manage')
  async save(
    @Body(new ZodPipe(Settings)) b: z.infer<typeof Settings>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.community.saveSettings(t.id, u.id, b, req.ip);
  }

  @Get('stats')
  @RequirePermission('settings:manage')
  async stats(
    @Query('days', new ZodPipe(z.coerce.number().int().min(1).max(365).default(30))) days: number,
    @CurrentTenant() t: ResolvedTenant,
  ) {
    return this.community.stats(t.id, days);
  }

  @Get('posts')
  @RequirePermission('settings:manage')
  async posts(
    @Query('filter', new ZodPipe(z.enum(['all', 'reported', 'hidden', 'pinned']).default('all')))
    filter: 'all' | 'reported' | 'hidden' | 'pinned',
    @Query('cursor', new ZodPipe(Cursor)) cursor: string | undefined,
    @CurrentTenant() t: ResolvedTenant,
  ) {
    return this.community.staffPosts(t.id, filter, cursor);
  }

  @Get('posts/:id')
  @RequirePermission('settings:manage')
  async post(@Param('id', new ParseUUIDPipe()) id: string, @CurrentTenant() t: ResolvedTenant) {
    return this.community.staffPost(t.id, id);
  }

  /** Publicar como a loja (0.306): foto ou vídeo enviados pelo painel. */
  @Post('posts')
  @RequirePermission('settings:manage')
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  async publish(
    @Body(new ZodPipe(StorePost)) b: z.infer<typeof StorePost>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.community.createStorePost(t.id, u.id, req.ip, b);
  }

  @Delete('posts/:id')
  @RequirePermission('settings:manage')
  async remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.community.deleteStorePost(t.id, u.id, req.ip, id);
  }

  @Post('posts/:id/hide')
  @RequirePermission('settings:manage')
  async hide(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(Toggle('hidden'))) b: { hidden: boolean },
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.community.hidePost(t.id, u.id, req.ip, id, b.hidden);
  }

  @Post('posts/:id/pin')
  @RequirePermission('settings:manage')
  async pin(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(Toggle('pinned'))) b: { pinned: boolean },
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.community.pinPost(t.id, u.id, req.ip, id, b.pinned);
  }

  @Post('posts/:id/resolve')
  @RequirePermission('settings:manage')
  async resolve(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.community.resolveReports(t.id, u.id, req.ip, id);
  }

  @Post('posts/:id/reply')
  @RequirePermission('settings:manage')
  async reply(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(NewComment)) b: z.infer<typeof NewComment>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.community.houseReply(t.id, u.id, req.ip, id, b.body, b.parentId ?? null);
  }

  @Post('comments/:id/hide')
  @RequirePermission('settings:manage')
  async hideComment(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(Toggle('hidden'))) b: { hidden: boolean },
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.community.hideComment(t.id, u.id, req.ip, id, b.hidden);
  }

  @Post('profiles/:customerId/block')
  @RequirePermission('settings:manage')
  async block(
    @Param('customerId', new ParseUUIDPipe()) customerId: string,
    @Body(new ZodPipe(Toggle('blocked'))) b: { blocked: boolean },
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.community.blockProfile(t.id, u.id, req.ip, customerId, b.blocked);
  }
}
