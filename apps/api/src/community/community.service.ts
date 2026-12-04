import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  autoAvatar,
  blockedWordIn,
  OFFENSIVE_MESSAGE,
  offensiveWordIn,
  CUSTOMER_AVATARS,
  cleanTagList,
  COMMUNITY_LIMITS,
  handleCandidates,
  normalizeHandle,
  opinionSummary,
  pickTags,
} from '@comandou/shared';
import { randomInt } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { one, q } from '../common/sql';
import { DatabaseService, Tx } from '../database/database.service';
import { RealtimeService } from '../realtime/realtime.service';
import type { Customer } from '../store/customers.service';
import { mediaUrl, StoreService, videoUrl } from '../store/store.service';
import { communitySettingsIn, type CommunitySettings, SETTINGS_COLS } from './community-settings';

export { DEFAULT_COMMUNITY, type CommunitySettings } from './community-settings';

/** Nota que marca no extrato os pontos ganhos por um post (uma vez por pedido). */
export const POST_POINTS_NOTE = 'Post no cardápio';
/** Posts por cliente por dia e envios de arquivo (fotos + vídeos) por dia. */
const POSTS_PER_DAY = 20;
const UPLOADS_PER_DAY = 80;
/** Espaço dos vídeos dos clientes de cada restaurante. */
export const COMMUNITY_VIDEOS_QUOTA = 2 * 1024 * 1024 * 1024;
/** Denúncias de pessoas diferentes que escondem o post sozinho (a loja revê). */
const AUTO_HIDE_REPORTS = 5;
/** Pedido que ainda vale para postar (selo "Pediu aqui" e pontos). */
const POSTABLE_DAYS = 60;
/** Convite "Como foi o pedido?" no Início: só para pedidos destes últimos dias. */
const PROMPT_DAYS = 7;
/** Marcações com @ num texto (as primeiras; o resto fica só como texto). */
const MENTIONS_MAX = 10;
const MENTION_RE = /(^|[^a-z0-9._@])@([a-z0-9._]{3,24})/gi;

/** @fulano escritos no texto (minúsculos, sem repetir). */
export function mentionedHandles(text: string | null | undefined) {
  if (!text) return [];
  const out = new Set<string>();
  for (const m of text.matchAll(MENTION_RE)) {
    out.add(m[2]!.toLowerCase().replace(/\.+$/, ''));
    if (out.size >= MENTIONS_MAX) break;
  }
  return [...out].filter((h) => h.length >= 3);
}
const PAGE = 12;

export interface Author {
  handle: string;
  name: string;
  avatar: string;
  mine: boolean;
  /** Post da própria loja (0.306): o cardápio mostra a logo e o nome da loja, sem perfil. */
  store: boolean;
}

export interface PostMedia {
  imageUrl: string;
  videoUrl: string | null;
  width: number | null;
  height: number | null;
  durationMs: number | null;
}

export interface PublicPost {
  id: string;
  createdAt: string;
  caption: string | null;
  rating: number | null;
  liked: string[];
  disliked: string[];
  channel: string | null;
  ordered: boolean;
  pinned: boolean;
  hidden: boolean;
  author: Author;
  media: PostMedia[];
  items: { id: string; name: string }[];
  /** Pedido ligado ao post (0.316): número para todos; o id só para o autor abrir o pedido. */
  order: { number: number; id: string | null } | null;
  likes: number;
  comments: number;
  likedByMe: boolean;
  savedByMe: boolean;
}

interface PostRow {
  id: string;
  createdAt: Date;
  caption: string | null;
  rating: number | null;
  liked: string[];
  disliked: string[];
  channel: string | null;
  ordered: boolean;
  orderId: string | null;
  orderNumber: number | null;
  pinned: boolean;
  hidden: boolean;
  authorId: string | null;
  byStore: boolean;
  handle: string;
  displayName: string;
  avatar: string | null;
  likes: number;
  comments: number;
  likedByMe: boolean;
  savedByMe: boolean;
  media: {
    imageId: string;
    videoId: string | null;
    width: number | null;
    height: number | null;
    durationMs: number | null;
  }[];
  items: { id: string; name: string }[];
}

/** Colunas de um post (com `me` = id do cliente olhando, ou NULL). */
const POST_COLS = (me: string) => `p.id, p.created_at AS "createdAt", p.caption, p.rating,
  p.liked, p.disliked, p.channel, p.order_id IS NOT NULL AS ordered, p.order_id AS "orderId",
  (SELECT o.number FROM orders o WHERE o.id = p.order_id) AS "orderNumber",
  p.pinned_at IS NOT NULL AS pinned, p.hidden_at IS NOT NULL AS hidden,
  p.customer_id AS "authorId", p.staff_user_id IS NOT NULL AS "byStore",
  COALESCE(pr.handle, '') AS handle,
  COALESCE(pr.display_name, (SELECT t.name FROM tenants t WHERE t.id = p.tenant_id), 'Loja')
    AS "displayName", c.avatar,
  (SELECT count(*)::int FROM community_likes l WHERE l.post_id = p.id) AS likes,
  (SELECT count(*)::int FROM community_comments cm
    WHERE cm.post_id = p.id AND cm.hidden_at IS NULL) AS comments,
  EXISTS (SELECT 1 FROM community_likes l WHERE l.post_id = p.id AND l.customer_id = ${me}) AS "likedByMe",
  EXISTS (SELECT 1 FROM community_saves s WHERE s.post_id = p.id AND s.customer_id = ${me}) AS "savedByMe",
  COALESCE((SELECT json_agg(json_build_object('imageId', m.image_id, 'videoId', m.video_id,
              'width', m.width, 'height', m.height, 'durationMs', m.duration_ms) ORDER BY m.pos)
              FROM community_post_media m WHERE m.post_id = p.id), '[]') AS media,
  COALESCE((SELECT json_agg(json_build_object('id', x.id, 'name', x.name) ORDER BY x.name)
              FROM community_post_items i JOIN products x ON x.id = i.product_id
             WHERE i.post_id = p.id AND x.active), '[]') AS items`;

/** Post de cliente traz o perfil e a conta; o da loja (0.306) vem sem os dois. */
const POST_FROM = `FROM community_posts p
  LEFT JOIN community_profiles pr ON pr.customer_id = p.customer_id
  LEFT JOIN customers c ON c.id = p.customer_id`;
/** Post que o cardápio mostra: não escondido e de autor não bloqueado. */
const VISIBLE = `p.hidden_at IS NULL AND pr.blocked_at IS NULL`;

/** Avatar desenhado do cliente (a foto do perfil da conta é particular, como nas avaliações). */
export const avatarOf = (customerId: string, avatar: string | null) =>
  avatar && (CUSTOMER_AVATARS as readonly string[]).includes(avatar)
    ? avatar
    : autoAvatar(customerId);

function present(r: PostRow, me: string | null): PublicPost {
  return {
    id: r.id,
    createdAt: new Date(r.createdAt).toISOString(),
    caption: r.caption,
    rating: r.rating,
    liked: r.liked,
    disliked: r.disliked,
    channel: r.channel,
    ordered: r.ordered,
    pinned: r.pinned,
    hidden: r.hidden,
    author: {
      handle: r.handle,
      name: r.displayName,
      avatar: r.authorId ? avatarOf(r.authorId, r.avatar) : '',
      mine: !!me && me === r.authorId,
      store: r.byStore,
    },
    media: r.media.map((m) => ({
      imageUrl: mediaUrl(m.imageId)!,
      videoUrl: videoUrl(m.videoId),
      width: m.width,
      height: m.height,
      durationMs: m.durationMs,
    })),
    items: r.items,
    order:
      r.orderNumber != null
        ? { number: r.orderNumber, id: !!me && me === r.authorId ? r.orderId : null }
        : null,
    likes: r.likes,
    comments: r.comments,
    likedByMe: r.likedByMe,
    savedByMe: r.savedByMe,
  };
}

/** Cursor da página seguinte: data e id do último post visto. */
export function encodeCursor(at: Date | string, id: string) {
  return Buffer.from(`${new Date(at).toISOString()}|${id}`).toString('base64url');
}
export function decodeCursor(raw: string | undefined): { at: string; id: string } | null {
  if (!raw || raw.length > 120) return null;
  const [at, id] = Buffer.from(raw, 'base64url').toString('utf8').split('|');
  if (!at || !id || Number.isNaN(Date.parse(at)) || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  return { at, id };
}

/** "Ana L.": primeiro nome e a inicial do último (o cliente muda no perfil). */
export function defaultDisplayName(name: string) {
  const w = name.trim().split(/\s+/).filter(Boolean);
  const first = w[0] ?? 'Cliente';
  const last = w.length > 1 ? `${w[w.length - 1]![0]!.toUpperCase()}.` : '';
  return `${first} ${last}`.trim().slice(0, COMMUNITY_LIMITS.displayName);
}

export interface NewPostInput {
  orderId?: string | null;
  productIds: string[];
  media: { imageId: string; videoId?: string | null; width?: number; height?: number }[];
  rating?: number | null;
  liked: string[];
  disliked: string[];
  dislikedText?: string | null;
  caption?: string | null;
}

export interface SettingsInput {
  whoPosts: 'ordered' | 'account';
  allowVideo: boolean;
  allowComments: boolean;
  allowFollow: boolean;
  showFeed: boolean;
  showOnItem: boolean;
  showWatch: boolean;
  postPoints: number;
  likedTags: string[];
  dislikedTags: string[];
  blockedWords: string[];
}

/**
 * Comunidade do cardápio (0.301): perfis, posts com fotos e vídeos, curtidas, comentários,
 * seguidores e a moderação da loja. Tudo no banco do restaurante, com RLS.
 */
@Injectable()
export class CommunityService {
  constructor(
    private readonly db: DatabaseService,
    private readonly store: StoreService,
    private readonly audit: AuditService,
    private readonly realtime: RealtimeService,
  ) {}

  // ---------------------------------------------------------------- ajustes

  settingsIn(tx: Tx) {
    return communitySettingsIn(tx);
  }

  async saveSettings(
    tenantId: string,
    userId: string,
    input: SettingsInput,
    ip: string | undefined,
  ): Promise<CommunitySettings> {
    const s: SettingsInput = {
      ...input,
      likedTags: cleanTagList(input.likedTags),
      dislikedTags: cleanTagList(input.dislikedTags),
      blockedWords: cleanTagList(input.blockedWords, 100),
    };
    if (!s.likedTags.length)
      throw new UnprocessableEntityException('Deixe ao menos uma opção em "O que mais gostou"');
    return this.db
      .withTenant({ tenantId, userId }, async (tx) => {
        const r = await one<CommunitySettings>(
          tx,
          `INSERT INTO community_settings (tenant_id, who_posts, allow_video, allow_comments,
            allow_follow, show_feed, show_on_item, show_watch, post_points, liked_tags,
            disliked_tags, blocked_words, updated_by, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13, now())
         ON CONFLICT (tenant_id) DO UPDATE SET
            who_posts = EXCLUDED.who_posts, allow_video = EXCLUDED.allow_video,
            allow_comments = EXCLUDED.allow_comments, allow_follow = EXCLUDED.allow_follow,
            show_feed = EXCLUDED.show_feed, show_on_item = EXCLUDED.show_on_item,
            show_watch = EXCLUDED.show_watch, post_points = EXCLUDED.post_points,
            liked_tags = EXCLUDED.liked_tags, disliked_tags = EXCLUDED.disliked_tags,
            blocked_words = EXCLUDED.blocked_words, updated_by = EXCLUDED.updated_by,
            updated_at = now()
         RETURNING ${SETTINGS_COLS}`,
          [
            tenantId,
            s.whoPosts,
            s.allowVideo,
            s.allowComments,
            s.allowFollow,
            s.showFeed,
            s.showOnItem,
            s.showWatch,
            s.postPoints,
            s.likedTags,
            s.dislikedTags,
            s.blockedWords,
            userId,
          ],
        );
        await this.audit.record(tx, {
          tenantId,
          actorUserId: userId,
          action: 'community.settings_updated',
          entity: 'community_settings',
          data: { whoPosts: s.whoPosts, postPoints: s.postPoints },
          ip,
        });
        return r!;
      })
      .finally(() => this.realtime.publish(tenantId, { type: 'menu.changed' }));
  }

  /** Ajustes para o painel, com o que muda o efeito deles (contas e pontos). */
  async staffSettings(tenantId: string, userId: string) {
    return this.db.withTenant({ tenantId, userId }, async (tx) => {
      const s = await this.settingsIn(tx);
      const store = await this.store.settingsIn(tx);
      const lp = await one<{ enabled: boolean; mode: string }>(
        tx,
        `SELECT enabled, mode FROM loyalty_programs`,
      );
      return {
        ...s,
        accountsEnabled: store.accountsEnabled,
        loyalty: lp?.enabled ? (lp.mode as 'points' | 'stamps') : null,
      };
    });
  }

  // ---------------------------------------------------------------- portas de entrada

  /** Cardápio online ligado (senão 404, como se não existisse). */
  private async openIn(tx: Tx) {
    const store = await this.store.settingsIn(tx);
    if (!store.enabled) throw new NotFoundException('Cardápio online desativado');
    const s = await this.settingsIn(tx);
    return { s, store };
  }

  /** Para gravar: comunidade ligada, contas de cliente ligadas e o cliente com o perfil. */
  private async actorIn(tx: Tx, me: Customer | null) {
    const { s, store } = await this.openIn(tx);
    if (!store.accountsEnabled)
      throw new ForbiddenException('Esta loja não está recebendo posts agora');
    if (!me) throw new UnauthorizedException('Entre na sua conta para participar');
    const profile = await this.ensureProfileIn(tx, me);
    if (profile.blocked)
      throw new ForbiddenException('Sua participação na comunidade foi pausada pela loja');
    return { s, profile };
  }

  /** O perfil do cliente; na primeira participação, criado com um @nome a partir do nome. */
  async ensureProfileIn(tx: Tx, me: Customer) {
    const found = await one<{ handle: string; blocked: boolean }>(
      tx,
      `SELECT handle, blocked_at IS NOT NULL AS blocked FROM community_profiles
        WHERE customer_id = $1`,
      [me.id],
    );
    if (found) return found;
    const tenant = await one<{ id: string }>(tx, `SELECT app_current_tenant() AS id`);
    const tries = [...handleCandidates(me.name, 6), `cliente${randomInt(10_000, 99_999)}`];
    for (const handle of tries) {
      const made = await one<{ handle: string }>(
        tx,
        `INSERT INTO community_profiles (tenant_id, customer_id, handle, display_name)
         VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING handle`,
        [tenant!.id, me.id, handle, defaultDisplayName(me.name)],
      );
      if (made) return { handle: made.handle, blocked: false };
      const mine = await one<{ handle: string }>(
        tx,
        `SELECT handle FROM community_profiles WHERE customer_id = $1`,
        [me.id],
      );
      if (mine) return { handle: mine.handle, blocked: false };
    }
    throw new ConflictException('Não foi possível criar o seu perfil agora; tente de novo');
  }

  // ---------------------------------------------------------------- leitura

  /** Posts pela condição (`where` só com parâmetros a partir de $2; $1 = quem olha). */
  private async postsIn(
    tx: Tx,
    me: string | null,
    where: string,
    args: unknown[],
    order = 'p.created_at DESC, p.id DESC',
    limit = PAGE,
  ) {
    const rows = await q<PostRow>(
      tx,
      `SELECT ${POST_COLS('$1::uuid')} ${POST_FROM}
        WHERE ${where} ORDER BY ${order} LIMIT ${Math.min(Math.max(limit, 1), 50)}`,
      [me, ...args],
    );
    return rows.map((r) => present(r, me));
  }

  private page(posts: PublicPost[], size = PAGE) {
    const last = posts[posts.length - 1];
    return {
      posts,
      next: posts.length >= size && last ? encodeCursor(last.createdAt, last.id) : null,
    };
  }

  /** Feed do Início: "Para você" (todos, com os destacados no topo) ou "Seguindo". */
  async feed(
    tenantId: string,
    me: Customer | null,
    tab: 'all' | 'following',
    cursor: string | undefined,
  ) {
    return this.db.withTenant({ tenantId }, async (tx) => {
      await this.openIn(tx);
      const c = decodeCursor(cursor);
      const meId = me?.id ?? null;
      if (tab === 'following') {
        if (!meId) return { posts: [], next: null, pinned: [] };
        const posts = await this.postsIn(
          tx,
          meId,
          `${VISIBLE} AND (p.staff_user_id IS NOT NULL OR p.customer_id IN (
             SELECT followee_id FROM community_follows WHERE follower_id = $1))
           ${c ? `AND (p.created_at, p.id) < ($2::timestamptz, $3::uuid)` : ''}`,
          c ? [c.at, c.id] : [],
        );
        return { ...this.page(posts), pinned: [] };
      }
      const pinned = c
        ? []
        : await this.postsIn(
            tx,
            meId,
            `${VISIBLE} AND p.pinned_at IS NOT NULL`,
            [],
            'p.pinned_at DESC',
            3,
          );
      const posts = await this.postsIn(
        tx,
        meId,
        `${VISIBLE} AND p.pinned_at IS NULL
         ${c ? `AND (p.created_at, p.id) < ($2::timestamptz, $3::uuid)` : ''}`,
        c ? [c.at, c.id] : [],
      );
      return { ...this.page(posts), pinned };
    });
  }

  /** Um post (o autor vê o próprio mesmo escondido, com o aviso). */
  async post(tenantId: string, me: Customer | null, id: string) {
    return this.db.withTenant({ tenantId }, async (tx) => {
      const { s } = await this.openIn(tx);
      const [p] = await this.postsIn(
        tx,
        me?.id ?? null,
        `p.id = $2 AND ((${VISIBLE}) OR p.customer_id = $1)`,
        [id],
      );
      if (!p) throw new NotFoundException('Post não encontrado');
      const comments = s.allowComments ? await this.commentsIn(tx, me?.id ?? null, id) : [];
      return { post: p, comments, allowComments: s.allowComments };
    });
  }

  /** Comentários do post: os de primeira linha e as respostas embaixo de cada um. */
  private async commentsIn(tx: Tx, me: string | null, postId: string) {
    const rows = await q<{
      id: string;
      parentId: string | null;
      body: string;
      createdAt: Date;
      customerId: string | null;
      handle: string | null;
      displayName: string | null;
      avatar: string | null;
      house: boolean;
      likes: number;
      likedByMe: boolean;
    }>(
      tx,
      `SELECT cm.id, cm.parent_id AS "parentId", cm.body, cm.created_at AS "createdAt",
              cm.customer_id AS "customerId", pr.handle, pr.display_name AS "displayName",
              c.avatar, cm.staff_user_id IS NOT NULL AS house,
              (SELECT count(*)::int FROM community_comment_likes l WHERE l.comment_id = cm.id) AS likes,
              EXISTS (SELECT 1 FROM community_comment_likes l
                       WHERE l.comment_id = cm.id AND l.customer_id = $2::uuid) AS "likedByMe"
         FROM community_comments cm
         LEFT JOIN community_profiles pr ON pr.customer_id = cm.customer_id
         LEFT JOIN customers c ON c.id = cm.customer_id
        WHERE cm.post_id = $1 AND cm.hidden_at IS NULL
          AND (cm.customer_id IS NULL OR pr.blocked_at IS NULL)
        ORDER BY cm.created_at
        LIMIT 300`,
      [postId, me],
    );
    const list = rows.map((r) => ({
      id: r.id,
      parentId: r.parentId,
      body: r.body,
      createdAt: new Date(r.createdAt).toISOString(),
      house: r.house,
      author: r.house
        ? null
        : {
            handle: r.handle!,
            name: r.displayName!,
            avatar: avatarOf(r.customerId!, r.avatar),
            mine: !!me && me === r.customerId,
          },
      likes: r.likes,
      likedByMe: r.likedByMe,
    }));
    const ids = new Set(list.map((c) => c.id));
    // Resposta de um comentário escondido some junto.
    return list.filter((c) => !c.parentId || ids.has(c.parentId));
  }

  /** Fotos, vídeos e opinião dos clientes sobre um item (tela do produto). */
  async product(tenantId: string, me: Customer | null, productId: string) {
    return this.db.withTenant({ tenantId }, async (tx) => {
      const { s } = await this.openIn(tx);
      if (!s.showOnItem) return { count: 0, average: null, opinions: [], media: [], posts: [] };
      const where = `${VISIBLE} AND EXISTS (SELECT 1 FROM community_post_items i
        WHERE i.post_id = p.id AND i.product_id = $2)`;
      const stats = await q<{ rating: number | null; liked: string[]; disliked: string[] }>(
        tx,
        `SELECT p.rating, p.liked, p.disliked ${POST_FROM} WHERE ${where.replace('$2', '$1')}
          ORDER BY p.created_at DESC LIMIT 500`,
        [productId],
      );
      const rated = stats.filter((x) => x.rating !== null);
      const average = rated.length
        ? Math.round((rated.reduce((a, x) => a + x.rating!, 0) / rated.length) * 10) / 10
        : null;
      const posts = await this.postsIn(tx, me?.id ?? null, where, [productId], undefined, 30);
      const media = posts
        .flatMap((p) => p.media.slice(0, 1).map((m) => ({ postId: p.id, ...m })))
        .slice(0, 12);
      return {
        count: stats.length,
        average,
        ratedCount: rated.length,
        // Barras do item: só as marcações da loja (o texto livre do "menos gostou" fica no post).
        opinions: opinionSummary(
          stats.map((x) => ({ liked: x.liked, disliked: pickTags(x.disliked, s.dislikedTags) })),
        ),
        media,
        posts: posts.slice(0, 6),
      };
    });
  }

  /** Assistir: os posts de cada item de uma categoria (o cardápio junta com as fotos da casa). */
  async watch(tenantId: string, me: Customer | null, categoryId: string) {
    return this.db.withTenant({ tenantId }, async (tx) => {
      const { s } = await this.openIn(tx);
      if (!s.showWatch) return { items: {} as Record<string, PublicPost[]> };
      const posts = await this.postsIn(
        tx,
        me?.id ?? null,
        `${VISIBLE} AND EXISTS (SELECT 1 FROM community_post_items i JOIN products x ON x.id = i.product_id
           WHERE i.post_id = p.id AND x.category_id = $2 AND x.active)`,
        [categoryId],
        undefined,
        50,
      );
      const items: Record<string, PublicPost[]> = {};
      for (const p of posts)
        for (const it of p.items) {
          const list = (items[it.id] ??= []);
          if (list.length < 6) list.push(p);
        }
      return { items };
    });
  }

  /** "Em alta": itens com mais posts nos últimos 14 dias e quem mais posta (notebook). */
  async trending(tenantId: string, me: Customer | null) {
    return this.db.withTenant({ tenantId }, async (tx) => {
      await this.openIn(tx);
      const items = await q<{ productId: string; posts: number; rating: number | null }>(
        tx,
        `SELECT i.product_id AS "productId", count(*)::int AS posts,
                round(avg(p.rating), 1)::float8 AS rating
           ${POST_FROM} JOIN community_post_items i ON i.post_id = p.id
           JOIN products x ON x.id = i.product_id AND x.active
          WHERE ${VISIBLE} AND p.created_at > now() - interval '14 days'
          GROUP BY i.product_id ORDER BY posts DESC, rating DESC NULLS LAST LIMIT 5`,
      );
      const people = await q<{
        customerId: string;
        handle: string;
        name: string;
        avatar: string | null;
        posts: number;
        following: boolean;
      }>(
        tx,
        `SELECT p.customer_id AS "customerId", pr.handle, pr.display_name AS name, c.avatar,
                count(*)::int AS posts,
                EXISTS (SELECT 1 FROM community_follows f
                         WHERE f.follower_id = $1::uuid AND f.followee_id = p.customer_id) AS following
           ${POST_FROM}
          WHERE ${VISIBLE} AND p.created_at > now() - interval '30 days'
            AND p.customer_id IS NOT NULL AND p.customer_id IS DISTINCT FROM $1::uuid
          GROUP BY p.customer_id, pr.handle, pr.display_name, c.avatar
          ORDER BY posts DESC LIMIT 3`,
        [me?.id ?? null],
      );
      return {
        items,
        people: people.map(({ customerId, avatar, ...p }) => ({
          ...p,
          avatar: avatarOf(customerId, avatar),
        })),
      };
    });
  }

  /** Perfil público pelo @nome, com os números e a primeira página de posts. */
  async profile(tenantId: string, me: Customer | null, rawHandle: string) {
    const handle = normalizeHandle(rawHandle);
    if (!handle) throw new NotFoundException('Perfil não encontrado');
    return this.db.withTenant({ tenantId }, async (tx) => {
      await this.openIn(tx);
      const p = await one<{
        customerId: string;
        handle: string;
        name: string;
        bio: string | null;
        avatar: string | null;
        createdAt: Date;
        blocked: boolean;
        posts: number;
        followers: number;
        following: number;
        followedByMe: boolean;
        followsMe: boolean;
        orders: number;
      }>(
        tx,
        `SELECT pr.customer_id AS "customerId", pr.handle, pr.display_name AS name, pr.bio,
                c.avatar, pr.created_at AS "createdAt", pr.blocked_at IS NOT NULL AS blocked,
                (SELECT count(*)::int FROM community_posts p
                  WHERE p.customer_id = pr.customer_id AND p.hidden_at IS NULL) AS posts,
                (SELECT count(*)::int FROM community_follows f WHERE f.followee_id = pr.customer_id) AS followers,
                (SELECT count(*)::int FROM community_follows f WHERE f.follower_id = pr.customer_id) AS following,
                EXISTS (SELECT 1 FROM community_follows f
                         WHERE f.follower_id = $2::uuid AND f.followee_id = pr.customer_id) AS "followedByMe",
                EXISTS (SELECT 1 FROM community_follows f
                         WHERE f.followee_id = $2::uuid AND f.follower_id = pr.customer_id) AS "followsMe",
                (SELECT count(*)::int FROM orders o
                  WHERE o.customer_id = pr.customer_id AND o.status <> 'cancelled') AS orders
           FROM community_profiles pr JOIN customers c ON c.id = pr.customer_id
          WHERE pr.handle = $1`,
        [handle, me?.id ?? null],
      );
      const mine = !!me && p?.customerId === me.id;
      if (!p || (p.blocked && !mine)) throw new NotFoundException('Perfil não encontrado');
      const posts = await this.postsIn(
        tx,
        me?.id ?? null,
        `p.customer_id = $2 AND (p.hidden_at IS NULL OR p.customer_id = $1)`,
        [p.customerId],
        undefined,
        24,
      );
      const { customerId, avatar, blocked, ...rest } = p;
      return {
        profile: {
          ...rest,
          createdAt: new Date(p.createdAt).toISOString(),
          avatar: avatarOf(customerId, avatar),
          mine,
          blocked: mine && blocked,
        },
        ...this.page(posts, 24),
      };
    });
  }

  /** Mais posts do perfil (rolando a grade). */
  async profilePosts(tenantId: string, me: Customer | null, rawHandle: string, cursor?: string) {
    const handle = normalizeHandle(rawHandle);
    const c = decodeCursor(cursor);
    if (!handle) throw new NotFoundException('Perfil não encontrado');
    return this.db.withTenant({ tenantId }, async (tx) => {
      await this.openIn(tx);
      const posts = await this.postsIn(
        tx,
        me?.id ?? null,
        `pr.handle = $2 AND (pr.blocked_at IS NULL OR p.customer_id = $1)
         AND (p.hidden_at IS NULL OR p.customer_id = $1)
         ${c ? `AND (p.created_at, p.id) < ($3::timestamptz, $4::uuid)` : ''}`,
        c ? [handle, c.at, c.id] : [handle],
        undefined,
        24,
      );
      return this.page(posts, 24);
    });
  }

  /** Posts em que o perfil foi marcado com @ na legenda (aba "Marcações", 0.316). */
  async tagged(tenantId: string, me: Customer | null, rawHandle: string) {
    const handle = normalizeHandle(rawHandle);
    if (!handle) throw new NotFoundException('Perfil não encontrado');
    return this.db.withTenant({ tenantId }, async (tx) => {
      await this.openIn(tx);
      const target = await one<{ id: string }>(
        tx,
        `SELECT customer_id AS id FROM community_profiles WHERE handle = $1 AND blocked_at IS NULL`,
        [handle],
      );
      if (!target) throw new NotFoundException('Perfil não encontrado');
      const posts = await this.postsIn(
        tx,
        me?.id ?? null,
        `${VISIBLE} AND EXISTS (SELECT 1 FROM community_mentions mn
                       WHERE mn.post_id = p.id AND mn.comment_id IS NULL AND mn.customer_id = $2)`,
        [target.id],
        undefined,
        48,
      );
      return { posts };
    });
  }

  /** Quem segue / quem é seguido por um perfil. */
  async follows(
    tenantId: string,
    me: Customer | null,
    rawHandle: string,
    kind: 'followers' | 'following',
  ) {
    const handle = normalizeHandle(rawHandle);
    if (!handle) throw new NotFoundException('Perfil não encontrado');
    return this.db.withTenant({ tenantId }, async (tx) => {
      await this.openIn(tx);
      const target = await one<{ id: string }>(
        tx,
        `SELECT customer_id AS id FROM community_profiles WHERE handle = $1 AND blocked_at IS NULL`,
        [handle],
      );
      if (!target) throw new NotFoundException('Perfil não encontrado');
      const [self, other] =
        kind === 'followers' ? ['followee_id', 'follower_id'] : ['follower_id', 'followee_id'];
      const rows = await q<{
        customerId: string;
        handle: string;
        name: string;
        avatar: string | null;
        followedByMe: boolean;
      }>(
        tx,
        `SELECT pr.customer_id AS "customerId", pr.handle, pr.display_name AS name, c.avatar,
                EXISTS (SELECT 1 FROM community_follows x
                         WHERE x.follower_id = $2::uuid AND x.followee_id = pr.customer_id) AS "followedByMe"
           FROM community_follows f
           JOIN community_profiles pr ON pr.customer_id = f.${other}
           JOIN customers c ON c.id = pr.customer_id
          WHERE f.${self} = $1 AND pr.blocked_at IS NULL
          ORDER BY f.created_at DESC LIMIT 200`,
        [target.id, me?.id ?? null],
      );
      return rows.map(({ customerId, avatar, ...r }) => ({
        ...r,
        avatar: avatarOf(customerId, avatar),
        mine: !!me && me.id === customerId,
      }));
    });
  }

  /** Meu perfil (ou null antes da primeira participação), os avisos novos e o que dá para postar. */
  async me(tenantId: string, me: Customer | null) {
    return this.db.withTenant({ tenantId }, async (tx) => {
      const { s } = await this.openIn(tx);
      if (!me) return { profile: null, unseen: 0, canPost: false, reason: 'login' as const };
      const p = await one<{
        handle: string;
        name: string;
        bio: string | null;
        blocked: boolean;
        seen: Date | null;
      }>(
        tx,
        `SELECT handle, display_name AS name, bio, blocked_at IS NOT NULL AS blocked,
                activity_seen_at AS seen
           FROM community_profiles WHERE customer_id = $1`,
        [me.id],
      );
      const activity = p ? await this.activityIn(tx, me.id) : [];
      const since = p?.seen ? new Date(p.seen).getTime() : 0;
      const unseen = activity.filter(
        (a) => a.kind !== 'points' && new Date(a.at).getTime() > since,
      ).length;
      const can = await this.canPostIn(tx, s, me.id);
      return {
        profile: p
          ? {
              handle: p.handle,
              name: p.name,
              bio: p.bio,
              blocked: p.blocked,
              avatar: avatarOf(me.id, me.avatar),
            }
          : null,
        suggestedHandle: p ? null : handleCandidates(me.name, 1)[0],
        suggestedName: p ? null : defaultDisplayName(me.name),
        unseen,
        canPost: !p?.blocked && can,
        reason: p?.blocked ? ('blocked' as const) : can ? null : ('order' as const),
      };
    });
  }

  private async canPostIn(tx: Tx, s: CommunitySettings, customerId: string) {
    if (s.whoPosts === 'account') return true;
    return !!(await one(
      tx,
      `SELECT 1 FROM orders WHERE customer_id = $1 AND status <> 'cancelled' LIMIT 1`,
      [customerId],
    ));
  }

  /** Avisos do cliente: curtidas, comentários, respostas, seguidores e os pontos ganhos. */
  private async activityIn(tx: Tx, me: string) {
    const rows = await q<{
      kind: 'like' | 'comment' | 'reply' | 'house' | 'follow' | 'points' | 'mention';
      at: Date;
      actor: string | null;
      postId: string | null;
      text: string | null;
    }>(
      tx,
      `SELECT * FROM (
         SELECT 'like' AS kind, l.created_at AS at, l.customer_id AS actor, l.post_id AS "postId",
                NULL::text AS text
           FROM community_likes l JOIN community_posts p ON p.id = l.post_id
          WHERE p.customer_id = $1 AND l.customer_id <> $1
         UNION ALL
         SELECT CASE WHEN cm.customer_id IS NULL THEN 'house' ELSE 'comment' END, cm.created_at,
                cm.customer_id, cm.post_id, cm.body
           FROM community_comments cm JOIN community_posts p ON p.id = cm.post_id
          WHERE p.customer_id = $1 AND cm.customer_id IS DISTINCT FROM $1 AND cm.parent_id IS NULL
            AND cm.hidden_at IS NULL
         UNION ALL
         SELECT CASE WHEN r.customer_id IS NULL THEN 'house' ELSE 'reply' END, r.created_at,
                r.customer_id, r.post_id, r.body
           FROM community_comments r JOIN community_comments par ON par.id = r.parent_id
          WHERE par.customer_id = $1 AND r.customer_id IS DISTINCT FROM $1 AND r.hidden_at IS NULL
         UNION ALL
         SELECT 'follow', f.created_at, f.follower_id, NULL, NULL
           FROM community_follows f WHERE f.followee_id = $1
         UNION ALL
         SELECT 'mention', mn.created_at, mn.actor_id, mn.post_id,
                COALESCE((SELECT cm.body FROM community_comments cm
                           WHERE cm.id = mn.comment_id AND cm.hidden_at IS NULL), p.caption)
           FROM community_mentions mn JOIN community_posts p ON p.id = mn.post_id
          WHERE mn.customer_id = $1 AND p.hidden_at IS NULL
         UNION ALL
         SELECT 'points', p.created_at, NULL, p.id, p.points::text
           FROM community_posts p WHERE p.customer_id = $1 AND p.points > 0
       ) a ORDER BY at DESC LIMIT 60`,
      [me],
    );
    const actors = [...new Set(rows.map((r) => r.actor).filter((x): x is string => !!x))];
    const posts = [...new Set(rows.map((r) => r.postId).filter((x): x is string => !!x))];
    const who = actors.length
      ? await q<{
          id: string;
          handle: string;
          name: string;
          avatar: string | null;
          blocked: boolean;
          following: boolean;
        }>(
          tx,
          `SELECT pr.customer_id AS id, pr.handle, pr.display_name AS name, c.avatar,
                  pr.blocked_at IS NOT NULL AS blocked,
                  EXISTS (SELECT 1 FROM community_follows f
                           WHERE f.follower_id = $2 AND f.followee_id = pr.customer_id) AS following
             FROM community_profiles pr JOIN customers c ON c.id = pr.customer_id
            WHERE pr.customer_id = ANY($1::uuid[])`,
          [actors, me],
        )
      : [];
    const thumbs = posts.length
      ? await q<{ postId: string; imageId: string }>(
          tx,
          `SELECT post_id AS "postId", image_id AS "imageId" FROM community_post_media
            WHERE pos = 0 AND post_id = ANY($1::uuid[])`,
          [posts],
        )
      : [];
    const byId = new Map(who.map((w) => [w.id, w]));
    const thumb = new Map(thumbs.map((t) => [t.postId, mediaUrl(t.imageId)]));
    return rows
      .filter((r) => !r.actor || (byId.has(r.actor) && !byId.get(r.actor)!.blocked))
      .map((r) => {
        const a = r.actor ? byId.get(r.actor)! : null;
        return {
          kind: r.kind,
          at: new Date(r.at).toISOString(),
          actor: a
            ? {
                handle: a.handle,
                name: a.name,
                avatar: avatarOf(a.id, a.avatar),
                following: a.following,
              }
            : null,
          postId: r.postId,
          thumbUrl: r.postId ? (thumb.get(r.postId) ?? null) : null,
          text: r.kind === 'points' ? null : r.text,
          points: r.kind === 'points' ? Number(r.text) : null,
        };
      });
  }

  async activity(tenantId: string, me: Customer | null) {
    if (!me) throw new UnauthorizedException('Entre na sua conta');
    return this.db.withTenant({ tenantId }, async (tx) => {
      await this.openIn(tx);
      const p = await one<{ seen: Date | null }>(
        tx,
        `SELECT activity_seen_at AS seen FROM community_profiles WHERE customer_id = $1`,
        [me.id],
      );
      if (!p) return { items: [], seenAt: null };
      return {
        items: await this.activityIn(tx, me.id),
        seenAt: p.seen ? new Date(p.seen).toISOString() : null,
      };
    });
  }

  async markSeen(tenantId: string, me: Customer | null) {
    if (!me) throw new UnauthorizedException('Entre na sua conta');
    await this.db.withTenant({ tenantId }, (tx) =>
      q(tx, `UPDATE community_profiles SET activity_seen_at = now() WHERE customer_id = $1`, [
        me.id,
      ]),
    );
    return { ok: true };
  }

  /** Posts salvos pelo cliente. */
  async saved(tenantId: string, me: Customer | null, cursor?: string) {
    if (!me) throw new UnauthorizedException('Entre na sua conta');
    const c = decodeCursor(cursor);
    return this.db.withTenant({ tenantId }, async (tx) => {
      await this.openIn(tx);
      const posts = await this.postsIn(
        tx,
        me.id,
        `${VISIBLE} AND EXISTS (SELECT 1 FROM community_saves s
           WHERE s.post_id = p.id AND s.customer_id = $1)
         ${c ? `AND (p.created_at, p.id) < ($2::timestamptz, $3::uuid)` : ''}`,
        c ? [c.at, c.id] : [],
        undefined,
        24,
      );
      return this.page(posts, 24);
    });
  }

  /** Grava quem foi marcado com @ no texto (perfis que existem, sem o próprio autor). */
  private async mentionIn(
    tx: Tx,
    tenantId: string,
    actorId: string,
    text: string | null,
    postId: string,
    commentId: string | null,
  ) {
    const handles = mentionedHandles(text);
    if (!handles.length) return;
    await q(
      tx,
      `INSERT INTO community_mentions (tenant_id, post_id, comment_id, customer_id, actor_id)
       SELECT $1, $2, $3, pr.customer_id, $4 FROM community_profiles pr
        WHERE pr.handle = ANY($5::text[]) AND pr.blocked_at IS NULL AND pr.customer_id <> $4`,
      [tenantId, postId, commentId, actorId, handles],
    );
  }

  /**
   * Buscar pessoas da comunidade pelo @ ou pelo nome (0.316). Sem texto: quem mais posta. Serve à
   * tela de busca e às sugestões ao digitar @ na legenda e no comentário.
   */
  async people(tenantId: string, me: Customer | null, raw: string) {
    const term = raw
      .trim()
      .replace(/^@+/, '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .slice(0, 30);
    const like = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    return this.db.withTenant({ tenantId }, async (tx) => {
      await this.openIn(tx);
      const rows = await q<{
        customerId: string;
        handle: string;
        name: string;
        avatar: string | null;
        posts: number;
        followedByMe: boolean;
      }>(
        tx,
        `SELECT pr.customer_id AS "customerId", pr.handle, pr.display_name AS name, c.avatar,
                (SELECT count(*)::int FROM community_posts p
                  WHERE p.customer_id = pr.customer_id AND p.hidden_at IS NULL) AS posts,
                EXISTS (SELECT 1 FROM community_follows f
                         WHERE f.follower_id = $1::uuid AND f.followee_id = pr.customer_id) AS "followedByMe"
           FROM community_profiles pr JOIN customers c ON c.id = pr.customer_id
          WHERE pr.blocked_at IS NULL
            AND ($2 = '' OR pr.handle LIKE $3
                 OR translate(lower(pr.display_name), 'áàâãäéèêëíìîïóòôõöúùûüç',
                              'aaaaaeeeeiiiiooooouuuuc') LIKE $3)
          ORDER BY (pr.handle = $2) DESC, (pr.handle LIKE $4) DESC, posts DESC, pr.handle
          LIMIT 20`,
        [me?.id ?? null, term, like, `${term}%`],
      );
      return rows.map(({ customerId, avatar, ...r }) => ({
        ...r,
        avatar: avatarOf(customerId, avatar),
        mine: !!me && me.id === customerId,
      }));
    });
  }

  /** Fechou o convite "Como foi o pedido?": ele não volta para este pedido. */
  async skipPrompt(tenantId: string, me: Customer | null, orderId: string) {
    if (!me) throw new UnauthorizedException('Entre na sua conta');
    await this.db.withTenant({ tenantId }, async (tx) => {
      await this.openIn(tx);
      const o = await one(tx, `SELECT 1 FROM orders WHERE id = $1 AND customer_id = $2`, [
        orderId,
        me.id,
      ]);
      if (!o) throw new NotFoundException('Pedido não encontrado');
      await q(
        tx,
        `INSERT INTO community_prompt_skips (tenant_id, customer_id, order_id)
         VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
        [tenantId, me.id, orderId],
      );
    });
  }

  /** Pedidos do cliente que dão para marcar num post (selo "Pediu aqui" e os pontos). */
  async postable(tenantId: string, me: Customer | null) {
    if (!me) throw new UnauthorizedException('Entre na sua conta');
    return this.db.withTenant({ tenantId }, async (tx) => {
      const { s } = await this.openIn(tx);
      const orders = await q<{
        id: string;
        number: number;
        channel: string;
        createdAt: Date;
        items: { id: string; name: string; imageId: string | null }[];
        rewarded: boolean;
        done: boolean;
        skipped: boolean;
      }>(
        tx,
        `SELECT o.id, o.number, o.channel, o.created_at AS "createdAt",
                o.status = 'completed' AS done,
                EXISTS (SELECT 1 FROM community_prompt_skips k
                         WHERE k.customer_id = $1 AND k.order_id = o.id) AS skipped,
                (SELECT json_agg(DISTINCT jsonb_build_object('id', x.id, 'name', x.name, 'imageId', x.image_id))
                   FROM order_items i JOIN products x ON x.id = i.product_id
                  WHERE i.order_id = o.id AND x.active) AS items,
                EXISTS (SELECT 1 FROM loyalty_entries e
                         WHERE e.order_id = o.id AND e.kind = 'bonus' AND e.note = $2) AS rewarded
           FROM orders o
          WHERE o.customer_id = $1 AND o.status <> 'cancelled'
            AND o.created_at > now() - make_interval(days => ${POSTABLE_DAYS})
            -- Um post por pedido (0.316): pedido que já virou post sai da lista.
            AND NOT EXISTS (SELECT 1 FROM community_posts p WHERE p.order_id = o.id)
          ORDER BY o.created_at DESC LIMIT 8`,
        [me.id, POST_POINTS_NOTE],
      );
      const points = await this.pointsOfferIn(tx, s);
      const list = orders.filter((o) => o.items?.length);
      // Convite do Início: o pedido mais novo já entregue (ou fechado), dos últimos dias, que
      // ainda não virou post nem teve o convite fechado. Um convite por pedido.
      const invite = list.find(
        (o) =>
          o.done &&
          !o.skipped &&
          Date.now() - new Date(o.createdAt).getTime() < PROMPT_DAYS * 86_400_000,
      );
      return {
        points,
        prompt: invite?.id ?? null,
        orders: list.map((o) => ({
          id: o.id,
          number: o.number,
          channel: o.channel,
          createdAt: new Date(o.createdAt).toISOString(),
          items: o.items.map((i) => ({ id: i.id, name: i.name, imageUrl: mediaUrl(i.imageId) })),
          points: o.rewarded ? 0 : points,
        })),
      };
    });
  }

  /** Pontos que um post de pedido rende agora (0 = sem pontos: desligado ou em carimbos). */
  private async pointsOfferIn(tx: Tx, s: CommunitySettings) {
    if (s.postPoints <= 0) return 0;
    const lp = await one<{ enabled: boolean; mode: string }>(
      tx,
      `SELECT enabled, mode FROM loyalty_programs`,
    );
    return lp?.enabled && lp.mode === 'points' ? s.postPoints : 0;
  }

  // ---------------------------------------------------------------- arquivos do cliente

  /** Limite de envios do dia e limpeza do que ficou sem post (enviado e desistido). */
  private async uploadRoomIn(tx: Tx, customerId: string) {
    await q(
      tx,
      `DELETE FROM media m WHERE m.customer_id = $1 AND m.created_at < now() - interval '1 day'
         AND NOT EXISTS (SELECT 1 FROM community_post_media x WHERE x.image_id = m.id)`,
      [customerId],
    );
    await q(
      tx,
      `DELETE FROM store_videos v WHERE v.customer_id = $1 AND v.created_at < now() - interval '1 day'
         AND NOT EXISTS (SELECT 1 FROM community_post_media x WHERE x.video_id = v.id)`,
      [customerId],
    );
    const n = await one<{ n: number }>(
      tx,
      `SELECT ((SELECT count(*) FROM media WHERE customer_id = $1 AND created_at > now() - interval '1 day')
             + (SELECT count(*) FROM store_videos WHERE customer_id = $1 AND created_at > now() - interval '1 day'))::int AS n`,
      [customerId],
    );
    if (n!.n >= UPLOADS_PER_DAY)
      throw new UnprocessableEntityException('Você já enviou muitos arquivos hoje; tente amanhã');
  }

  async uploadImage(
    tenantId: string,
    me: Customer | null,
    body: Buffer,
    type: string,
    w?: number,
    h?: number,
  ) {
    return this.db.withTenant({ tenantId }, async (tx) => {
      await this.actorIn(tx, me);
      await this.uploadRoomIn(tx, me!.id);
      const m = await one<{ id: string }>(
        tx,
        `INSERT INTO media (tenant_id, content_type, bytes, size, width, height, customer_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [tenantId, type, body, body.length, w ?? null, h ?? null, me!.id],
      );
      return { id: m!.id, url: mediaUrl(m!.id)! };
    });
  }

  async uploadVideo(
    tenantId: string,
    me: Customer | null,
    body: Buffer,
    type: string,
    durationMs: number,
    w?: number,
    h?: number,
  ) {
    return this.db.withTenant({ tenantId }, async (tx) => {
      const { s } = await this.actorIn(tx, me);
      if (!s.allowVideo) throw new ForbiddenException('Esta loja não está recebendo vídeos');
      await this.uploadRoomIn(tx, me!.id);
      const used = await one<{ n: string }>(
        tx,
        `SELECT COALESCE(sum(size), 0)::text AS n FROM store_videos WHERE customer_id IS NOT NULL`,
      );
      if (Number(used!.n) + body.length > COMMUNITY_VIDEOS_QUOTA)
        throw new UnprocessableEntityException(
          'O espaço de vídeos desta loja está cheio agora; poste uma foto',
        );
      const v = await one<{ id: string }>(
        tx,
        `INSERT INTO store_videos (tenant_id, content_type, bytes, size, width, height, customer_id, duration_ms)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [tenantId, type, body, body.length, w ?? null, h ?? null, me!.id, durationMs],
      );
      return { id: v!.id, url: videoUrl(v!.id)!, durationMs };
    });
  }

  // ---------------------------------------------------------------- escrever

  async createPost(tenantId: string, me: Customer | null, input: NewPostInput) {
    const out = await this.db.withTenant({ tenantId }, async (tx) => {
      const { s } = await this.actorIn(tx, me);
      const meId = me!.id;
      if (!(await this.canPostIn(tx, s, meId)))
        throw new ForbiddenException('Faça um pedido na loja para postar');
      const today = await one<{ n: number }>(
        tx,
        `SELECT count(*)::int AS n FROM community_posts
          WHERE customer_id = $1 AND created_at > now() - interval '1 day'`,
        [meId],
      );
      if (today!.n >= POSTS_PER_DAY)
        throw new UnprocessableEntityException('Você já postou bastante hoje; volte amanhã');
      const caption = input.caption?.trim() || null;
      // O que menos gostou: escrito pelo cliente (03/12); app antigo ainda manda as marcações.
      const dislikedText =
        input.dislikedText?.replace(/\s+/g, ' ').trim().slice(0, COMMUNITY_LIMITS.dislikedText) ||
        null;
      const bad =
        (caption ? blockedWordIn(caption, s.blockedWords) : null) ??
        (dislikedText ? blockedWordIn(dislikedText, s.blockedWords) : null);
      if (bad)
        throw new UnprocessableEntityException(
          'Seu post tem uma palavra que esta loja não permite; mude o texto',
        );
      // Palavrão e ofensa: a lista padrão vale em toda loja (0.319).
      if (offensiveWordIn(`${caption ?? ''} ${dislikedText ?? ''}`))
        throw new UnprocessableEntityException(OFFENSIVE_MESSAGE);

      // Fotos e vídeos: enviados por este cliente agora (ainda sem post).
      const imageIds = input.media.map((m) => m.imageId);
      const videoIds = input.media.map((m) => m.videoId).filter((x): x is string => !!x);
      if (new Set(imageIds).size !== imageIds.length)
        throw new UnprocessableEntityException('Foto repetida no post');
      if (videoIds.length && !s.allowVideo)
        throw new ForbiddenException('Esta loja não está recebendo vídeos');
      const imgs = await q<{ id: string; width: number | null; height: number | null }>(
        tx,
        `SELECT id, width, height FROM media m WHERE m.id = ANY($1::uuid[]) AND m.customer_id = $2
           AND NOT EXISTS (SELECT 1 FROM community_post_media x WHERE x.image_id = m.id)`,
        [imageIds, meId],
      );
      if (imgs.length !== imageIds.length)
        throw new UnprocessableEntityException('Envie as fotos de novo');
      const vids = videoIds.length
        ? await q<{ id: string; durationMs: number | null }>(
            tx,
            `SELECT id, duration_ms AS "durationMs" FROM store_videos v
              WHERE v.id = ANY($1::uuid[]) AND v.customer_id = $2
                AND NOT EXISTS (SELECT 1 FROM community_post_media x WHERE x.video_id = v.id)`,
            [videoIds, meId],
          )
        : [];
      if (vids.length !== new Set(videoIds).size || new Set(videoIds).size !== videoIds.length)
        throw new UnprocessableEntityException('Envie o vídeo de novo');

      // Itens marcados: do cardápio, ativos.
      const productIds = [...new Set(input.productIds)].slice(0, COMMUNITY_LIMITS.items);
      if (productIds.length) {
        const ok = await one<{ n: number }>(
          tx,
          `SELECT count(*)::int AS n FROM products WHERE id = ANY($1::uuid[]) AND active`,
          [productIds],
        );
        if (ok!.n !== productIds.length)
          throw new UnprocessableEntityException('Um dos itens marcados saiu do cardápio');
      }

      // Pedido de onde veio: do próprio cliente, não cancelado e recente.
      let channel: string | null = null;
      let orderId: string | null = null;
      if (input.orderId) {
        const o = await one<{ id: string; channel: string }>(
          tx,
          `SELECT id, channel FROM orders
            WHERE id = $1 AND customer_id = $2 AND status <> 'cancelled'
              AND created_at > now() - make_interval(days => ${POSTABLE_DAYS})`,
          [input.orderId, meId],
        );
        if (!o) throw new UnprocessableEntityException('Este pedido não pode ser marcado no post');
        // Um post por pedido (0.316). A trava segura dois envios ao mesmo tempo.
        await q(tx, `SELECT pg_advisory_xact_lock(hashtext('community-order-post:' || $1))`, [
          o.id,
        ]);
        if (await one(tx, `SELECT 1 FROM community_posts WHERE order_id = $1`, [o.id]))
          throw new ConflictException('Você já postou sobre este pedido');
        orderId = o.id;
        channel = o.channel;
      }

      const post = await one<{ id: string }>(
        tx,
        `INSERT INTO community_posts (tenant_id, customer_id, order_id, channel, caption, rating,
            liked, disliked)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [
          tenantId,
          meId,
          orderId,
          channel,
          caption,
          input.rating ?? null,
          pickTags(input.liked, s.likedTags),
          dislikedText ? [dislikedText] : pickTags(input.disliked, s.dislikedTags),
        ],
      );
      const dims = new Map(imgs.map((i) => [i.id, i]));
      const dur = new Map(vids.map((v) => [v.id, v.durationMs]));
      for (const [pos, m] of input.media.entries()) {
        const d = dims.get(m.imageId)!;
        await q(
          tx,
          `INSERT INTO community_post_media (tenant_id, post_id, pos, image_id, video_id, width,
              height, duration_ms)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            tenantId,
            post!.id,
            pos,
            m.imageId,
            m.videoId ?? null,
            d.width ?? m.width ?? null,
            d.height ?? m.height ?? null,
            m.videoId ? (dur.get(m.videoId) ?? null) : null,
          ],
        );
      }
      for (const pid of productIds)
        await q(
          tx,
          `INSERT INTO community_post_items (tenant_id, post_id, product_id) VALUES ($1,$2,$3)`,
          [tenantId, post!.id, pid],
        );

      // Pontos: uma vez por pedido, com o programa de pontos ligado.
      let points = 0;
      if (orderId) {
        const offer = await this.pointsOfferIn(tx, s);
        if (offer > 0) {
          // Trava o pedido: dois posts ao mesmo tempo não ganham duas vezes.
          await q(tx, `SELECT pg_advisory_xact_lock(hashtext('community-points:' || $1))`, [
            orderId,
          ]);
          const done = await one(
            tx,
            `SELECT 1 FROM loyalty_entries WHERE order_id = $1 AND kind = 'bonus' AND note = $2`,
            [orderId, POST_POINTS_NOTE],
          );
          if (!done) {
            await q(
              tx,
              `INSERT INTO loyalty_entries (tenant_id, customer_id, kind, points, order_id, note)
               VALUES ($1,$2,'bonus',$3,$4,$5)`,
              [tenantId, meId, offer, orderId, POST_POINTS_NOTE],
            );
            await q(tx, `UPDATE community_posts SET points = $2 WHERE id = $1`, [post!.id, offer]);
            points = offer;
          }
        }
      }
      await this.mentionIn(tx, tenantId, meId, caption, post!.id, null);
      const [full] = await this.postsIn(tx, meId, `p.id = $2`, [post!.id]);
      return { post: full!, points };
    });
    this.realtime.publish(tenantId, { type: 'data.changed', area: 'community' });
    return out;
  }

  /** O autor apaga o post (as fotos e os vídeos saem junto). */
  async deletePost(tenantId: string, me: Customer | null, id: string) {
    if (!me) throw new UnauthorizedException('Entre na sua conta');
    await this.db.withTenant({ tenantId }, async (tx) => {
      const media = await q<{ imageId: string; videoId: string | null }>(
        tx,
        `SELECT m.image_id AS "imageId", m.video_id AS "videoId"
           FROM community_post_media m JOIN community_posts p ON p.id = m.post_id
          WHERE p.id = $1 AND p.customer_id = $2`,
        [id, me.id],
      );
      const gone = await one(
        tx,
        `DELETE FROM community_posts WHERE id = $1 AND customer_id = $2 RETURNING id`,
        [id, me.id],
      );
      if (!gone) throw new NotFoundException('Post não encontrado');
      if (media.length) {
        await q(tx, `DELETE FROM media WHERE id = ANY($1::uuid[]) AND customer_id = $2`, [
          media.map((m) => m.imageId),
          me.id,
        ]);
        const vids = media.map((m) => m.videoId).filter((x): x is string => !!x);
        if (vids.length)
          await q(tx, `DELETE FROM store_videos WHERE id = ANY($1::uuid[]) AND customer_id = $2`, [
            vids,
            me.id,
          ]);
      }
    });
    this.realtime.publish(tenantId, { type: 'data.changed', area: 'community' });
    return { ok: true };
  }

  /** Post que dá para curtir, comentar, salvar ou denunciar: visível no cardápio. */
  private async visiblePostIn(tx: Tx, id: string) {
    const p = await one<{ id: string; authorId: string }>(
      tx,
      `SELECT p.id, p.customer_id AS "authorId" ${POST_FROM} WHERE p.id = $1 AND ${VISIBLE}`,
      [id],
    );
    if (!p) throw new NotFoundException('Post não encontrado');
    return p;
  }

  async like(tenantId: string, me: Customer | null, id: string, liked: boolean) {
    return this.db.withTenant({ tenantId }, async (tx) => {
      await this.actorIn(tx, me);
      await this.visiblePostIn(tx, id);
      if (liked)
        await q(
          tx,
          `INSERT INTO community_likes (tenant_id, post_id, customer_id) VALUES ($1,$2,$3)
           ON CONFLICT DO NOTHING`,
          [tenantId, id, me!.id],
        );
      else
        await q(tx, `DELETE FROM community_likes WHERE post_id = $1 AND customer_id = $2`, [
          id,
          me!.id,
        ]);
      const n = await one<{ n: number }>(
        tx,
        `SELECT count(*)::int AS n FROM community_likes WHERE post_id = $1`,
        [id],
      );
      return { liked, likes: n!.n };
    });
  }

  async save(tenantId: string, me: Customer | null, id: string, saved: boolean) {
    return this.db.withTenant({ tenantId }, async (tx) => {
      await this.actorIn(tx, me);
      await this.visiblePostIn(tx, id);
      if (saved)
        await q(
          tx,
          `INSERT INTO community_saves (tenant_id, post_id, customer_id) VALUES ($1,$2,$3)
           ON CONFLICT DO NOTHING`,
          [tenantId, id, me!.id],
        );
      else
        await q(tx, `DELETE FROM community_saves WHERE post_id = $1 AND customer_id = $2`, [
          id,
          me!.id,
        ]);
      return { saved };
    });
  }

  async report(tenantId: string, me: Customer | null, id: string, reason: string) {
    const out = await this.db.withTenant({ tenantId }, async (tx) => {
      await this.actorIn(tx, me);
      const p = await this.visiblePostIn(tx, id);
      if (p.authorId === me!.id) throw new UnprocessableEntityException('Este post é seu');
      await q(
        tx,
        `INSERT INTO community_reports (tenant_id, post_id, customer_id, reason) VALUES ($1,$2,$3,$4)
         ON CONFLICT (tenant_id, post_id, customer_id) DO UPDATE SET reason = EXCLUDED.reason,
           created_at = now(), resolved_at = NULL`,
        [tenantId, id, me!.id, reason],
      );
      const n = await one<{ n: number }>(
        tx,
        `SELECT count(*)::int AS n FROM community_reports WHERE post_id = $1 AND resolved_at IS NULL`,
        [id],
      );
      // Muita gente denunciou: some do cardápio até a loja olhar.
      if (n!.n >= AUTO_HIDE_REPORTS)
        await q(
          tx,
          `UPDATE community_posts SET hidden_at = now() WHERE id = $1 AND hidden_at IS NULL`,
          [id],
        );
      return { ok: true };
    });
    this.realtime.publish(tenantId, { type: 'data.changed', area: 'community' });
    return out;
  }

  async comment(
    tenantId: string,
    me: Customer | null,
    postId: string,
    body: string,
    parentId: string | null,
  ) {
    const out = await this.db.withTenant({ tenantId }, async (tx) => {
      const { s } = await this.actorIn(tx, me);
      if (!s.allowComments) throw new ForbiddenException('Comentários desligados nesta loja');
      await this.visiblePostIn(tx, postId);
      const text = body.trim();
      if (!text) throw new UnprocessableEntityException('Escreva o comentário');
      if (blockedWordIn(text, s.blockedWords))
        throw new UnprocessableEntityException(
          'Seu comentário tem uma palavra que esta loja não permite',
        );
      if (offensiveWordIn(text)) throw new UnprocessableEntityException(OFFENSIVE_MESSAGE);
      const recent = await one<{ n: number }>(
        tx,
        `SELECT count(*)::int AS n FROM community_comments
          WHERE customer_id = $1 AND created_at > now() - interval '1 hour'`,
        [me!.id],
      );
      if (recent!.n >= 60)
        throw new UnprocessableEntityException('Muitos comentários seguidos; espere um pouco');
      const parent = parentId ? await this.parentIn(tx, postId, parentId) : null;
      const c = await one<{ id: string }>(
        tx,
        `INSERT INTO community_comments (tenant_id, post_id, customer_id, parent_id, body)
         VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [tenantId, postId, me!.id, parent, text],
      );
      await this.mentionIn(tx, tenantId, me!.id, text, postId, c!.id);
      const list = await this.commentsIn(tx, me!.id, postId);
      return { comment: list.find((x) => x.id === c!.id)!, count: list.length };
    });
    this.realtime.publish(tenantId, { type: 'data.changed', area: 'community' });
    return out;
  }

  /** Resposta: sempre presa a um comentário de primeira linha do mesmo post. */
  private async parentIn(tx: Tx, postId: string, parentId: string) {
    const p = await one<{ id: string; parentId: string | null }>(
      tx,
      `SELECT id, parent_id AS "parentId" FROM community_comments
        WHERE id = $1 AND post_id = $2 AND hidden_at IS NULL`,
      [parentId, postId],
    );
    if (!p) throw new NotFoundException('Comentário não encontrado');
    return p.parentId ?? p.id;
  }

  async deleteComment(tenantId: string, me: Customer | null, id: string) {
    if (!me) throw new UnauthorizedException('Entre na sua conta');
    await this.db.withTenant({ tenantId }, async (tx) => {
      // O autor do comentário apaga; o dono do post também (no post dele).
      const gone = await one(
        tx,
        `DELETE FROM community_comments cm WHERE cm.id = $1
           AND (cm.customer_id = $2 OR (cm.customer_id IS NOT NULL AND EXISTS (
                 SELECT 1 FROM community_posts p WHERE p.id = cm.post_id AND p.customer_id = $2)))
         RETURNING id`,
        [id, me.id],
      );
      if (!gone) throw new NotFoundException('Comentário não encontrado');
    });
    return { ok: true };
  }

  async likeComment(tenantId: string, me: Customer | null, id: string, liked: boolean) {
    return this.db.withTenant({ tenantId }, async (tx) => {
      await this.actorIn(tx, me);
      const c = await one<{ postId: string }>(
        tx,
        `SELECT post_id AS "postId" FROM community_comments WHERE id = $1 AND hidden_at IS NULL`,
        [id],
      );
      if (!c) throw new NotFoundException('Comentário não encontrado');
      await this.visiblePostIn(tx, c.postId);
      if (liked)
        await q(
          tx,
          `INSERT INTO community_comment_likes (tenant_id, comment_id, customer_id) VALUES ($1,$2,$3)
           ON CONFLICT DO NOTHING`,
          [tenantId, id, me!.id],
        );
      else
        await q(
          tx,
          `DELETE FROM community_comment_likes WHERE comment_id = $1 AND customer_id = $2`,
          [id, me!.id],
        );
      const n = await one<{ n: number }>(
        tx,
        `SELECT count(*)::int AS n FROM community_comment_likes WHERE comment_id = $1`,
        [id],
      );
      return { liked, likes: n!.n };
    });
  }

  async follow(tenantId: string, me: Customer | null, rawHandle: string, following: boolean) {
    const handle = normalizeHandle(rawHandle);
    if (!handle) throw new NotFoundException('Perfil não encontrado');
    return this.db.withTenant({ tenantId }, async (tx) => {
      const { s } = await this.actorIn(tx, me);
      if (!s.allowFollow) throw new ForbiddenException('Seguir está desligado nesta loja');
      const t = await one<{ id: string }>(
        tx,
        `SELECT customer_id AS id FROM community_profiles WHERE handle = $1 AND blocked_at IS NULL`,
        [handle],
      );
      if (!t) throw new NotFoundException('Perfil não encontrado');
      if (t.id === me!.id) throw new UnprocessableEntityException('Este perfil é o seu');
      if (following)
        await q(
          tx,
          `INSERT INTO community_follows (tenant_id, follower_id, followee_id) VALUES ($1,$2,$3)
           ON CONFLICT DO NOTHING`,
          [tenantId, me!.id, t.id],
        );
      else
        await q(tx, `DELETE FROM community_follows WHERE follower_id = $1 AND followee_id = $2`, [
          me!.id,
          t.id,
        ]);
      const n = await one<{ n: number }>(
        tx,
        `SELECT count(*)::int AS n FROM community_follows WHERE followee_id = $1`,
        [t.id],
      );
      return { following, followers: n!.n };
    });
  }

  /** Cria ou muda o perfil (@nome, nome que aparece e a bio). */
  async saveProfile(
    tenantId: string,
    me: Customer | null,
    input: { handle: string; name: string; bio?: string | null },
  ) {
    const handle = normalizeHandle(input.handle);
    if (!handle)
      throw new UnprocessableEntityException(
        'Use de 3 a 24 letras, números, ponto ou sublinhado no @',
      );
    const name = input.name.replace(/\s+/g, ' ').trim().slice(0, COMMUNITY_LIMITS.displayName);
    if (!name) throw new UnprocessableEntityException('Escreva o nome que vai aparecer');
    const bio = input.bio?.trim().slice(0, COMMUNITY_LIMITS.bio) || null;
    return this.db.withTenant({ tenantId }, async (tx) => {
      const { s } = await this.actorIn(tx, me);
      if (blockedWordIn(`${name} ${bio ?? ''} ${handle.replace(/[._]/g, ' ')}`, s.blockedWords))
        throw new UnprocessableEntityException(
          'O perfil tem uma palavra que esta loja não permite',
        );
      if (offensiveWordIn(`${name} ${bio ?? ''} ${handle.replace(/[._]/g, ' ')}`))
        throw new UnprocessableEntityException(OFFENSIVE_MESSAGE);
      const taken = await one(
        tx,
        `SELECT 1 FROM community_profiles WHERE handle = $1 AND customer_id <> $2`,
        [handle, me!.id],
      );
      if (taken) throw new ConflictException('Esse @ já é de outra pessoa; escolha outro');
      await q(
        tx,
        `UPDATE community_profiles SET handle = $2, display_name = $3, bio = $4 WHERE customer_id = $1`,
        [me!.id, handle, name, bio],
      );
      return { handle, name, bio, avatar: avatarOf(me!.id, me!.avatar) };
    });
  }

  /** Sair da comunidade: o perfil, os posts, curtidas, comentários e arquivos saem. */
  async leave(tenantId: string, me: Customer | null) {
    if (!me) throw new UnauthorizedException('Entre na sua conta');
    await this.db.withTenant({ tenantId }, async (tx) => {
      await q(tx, `DELETE FROM community_profiles WHERE customer_id = $1`, [me.id]);
      await q(tx, `DELETE FROM media WHERE customer_id = $1`, [me.id]);
      await q(tx, `DELETE FROM store_videos WHERE customer_id = $1`, [me.id]);
    });
    this.realtime.publish(tenantId, { type: 'data.changed', area: 'community' });
    return { ok: true };
  }

  // ---------------------------------------------------------------- painel da loja

  /** Posts para a equipe (todos, denunciados, escondidos ou destacados), com quem postou. */
  async staffPosts(
    tenantId: string,
    filter: 'all' | 'reported' | 'hidden' | 'pinned',
    cursor: string | undefined,
  ) {
    const c = decodeCursor(cursor);
    return this.db.withTenant({ tenantId }, async (tx) => {
      const cond = {
        all: 'TRUE',
        reported: `EXISTS (SELECT 1 FROM community_reports r WHERE r.post_id = p.id AND r.resolved_at IS NULL)`,
        hidden: 'p.hidden_at IS NOT NULL',
        pinned: 'p.pinned_at IS NOT NULL',
      }[filter];
      const rows = await q<
        PostRow & {
          customerName: string | null;
          reports: number;
          blocked: boolean;
          reasons: string[] | null;
        }
      >(
        tx,
        `SELECT ${POST_COLS('NULL::uuid')}, c.name AS "customerName", pr.blocked_at IS NOT NULL AS blocked,
                (SELECT count(*)::int FROM community_reports r
                  WHERE r.post_id = p.id AND r.resolved_at IS NULL) AS reports,
                (SELECT array_agg(DISTINCT r.reason) FROM community_reports r
                  WHERE r.post_id = p.id AND r.resolved_at IS NULL) AS reasons
           ${POST_FROM}
          WHERE ${cond} ${c ? `AND (p.created_at, p.id) < ($1::timestamptz, $2::uuid)` : ''}
          ORDER BY p.created_at DESC, p.id DESC LIMIT 30`,
        c ? [c.at, c.id] : [],
      );
      const posts = rows.map((r) => ({
        ...present(r, null),
        customerId: r.authorId,
        customerName: r.customerName,
        blocked: r.blocked,
        reports: r.reports,
        reasons: r.reasons ?? [],
      }));
      const last = posts[posts.length - 1];
      const counts = await one<{ all: number; reported: number; hidden: number; pinned: number }>(
        tx,
        `SELECT count(*)::int AS all,
                count(*) FILTER (WHERE EXISTS (SELECT 1 FROM community_reports r
                  WHERE r.post_id = p.id AND r.resolved_at IS NULL))::int AS reported,
                count(*) FILTER (WHERE p.hidden_at IS NOT NULL)::int AS hidden,
                count(*) FILTER (WHERE p.pinned_at IS NOT NULL)::int AS pinned
           FROM community_posts p`,
      );
      return {
        posts,
        next: posts.length >= 30 && last ? encodeCursor(last.createdAt, last.id) : null,
        counts: counts!,
      };
    });
  }

  /**
   * Post da loja (0.306, pedido do David): alguém da equipe publica pelo painel com a foto ou o
   * vídeo enviados pela loja (Loja online › Comunidade › Publicar como a loja). Aparece no feed
   * do Início com a logo e o nome da loja; pode já entrar destacado no topo.
   */
  async createStorePost(
    tenantId: string,
    userId: string,
    ip: string | undefined,
    input: {
      caption?: string | null;
      productIds: string[];
      media: { imageId: string; videoId?: string | null; width?: number; height?: number }[];
      pin?: boolean;
    },
  ) {
    const out = await this.db.withTenant({ tenantId, userId }, async (tx) => {
      const caption = input.caption?.trim() || null;
      const imageIds = input.media.map((m) => m.imageId);
      const videoIds = input.media.map((m) => m.videoId).filter((x): x is string => !!x);
      if (new Set(imageIds).size !== imageIds.length)
        throw new UnprocessableEntityException('Foto repetida no post');
      // Fotos e vídeos da loja (enviados pelo painel), ainda sem post.
      const imgs = await q<{ id: string; width: number | null; height: number | null }>(
        tx,
        `SELECT id, width, height FROM media m WHERE m.id = ANY($1::uuid[]) AND m.customer_id IS NULL
           AND NOT EXISTS (SELECT 1 FROM community_post_media x WHERE x.image_id = m.id)`,
        [imageIds],
      );
      if (imgs.length !== imageIds.length)
        throw new UnprocessableEntityException('Envie as fotos de novo');
      const vids = videoIds.length
        ? await q<{ id: string; durationMs: number | null }>(
            tx,
            `SELECT id, duration_ms AS "durationMs" FROM store_videos v
              WHERE v.id = ANY($1::uuid[]) AND v.customer_id IS NULL`,
            [videoIds],
          )
        : [];
      if (vids.length !== new Set(videoIds).size || new Set(videoIds).size !== videoIds.length)
        throw new UnprocessableEntityException('Envie o vídeo de novo');
      const productIds = [...new Set(input.productIds)].slice(0, COMMUNITY_LIMITS.items);
      if (productIds.length) {
        const ok = await one<{ n: number }>(
          tx,
          `SELECT count(*)::int AS n FROM products WHERE id = ANY($1::uuid[]) AND active`,
          [productIds],
        );
        if (ok!.n !== productIds.length)
          throw new UnprocessableEntityException('Um dos itens marcados saiu do cardápio');
      }
      const post = await one<{ id: string }>(
        tx,
        `INSERT INTO community_posts (tenant_id, staff_user_id, caption, pinned_at)
         VALUES ($1, $2, $3, CASE WHEN $4::boolean THEN now() END) RETURNING id`,
        [tenantId, userId, caption, !!input.pin],
      );
      const dims = new Map(imgs.map((i) => [i.id, i]));
      const dur = new Map(vids.map((v) => [v.id, v.durationMs]));
      for (const [pos, m] of input.media.entries()) {
        const d = dims.get(m.imageId)!;
        await q(
          tx,
          `INSERT INTO community_post_media (tenant_id, post_id, pos, image_id, video_id, width,
              height, duration_ms)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            tenantId,
            post!.id,
            pos,
            m.imageId,
            m.videoId ?? null,
            d.width ?? m.width ?? null,
            d.height ?? m.height ?? null,
            m.videoId ? (dur.get(m.videoId) ?? null) : null,
          ],
        );
      }
      for (const pid of productIds)
        await q(
          tx,
          `INSERT INTO community_post_items (tenant_id, post_id, product_id) VALUES ($1,$2,$3)`,
          [tenantId, post!.id, pid],
        );
      // No máximo 3 no topo: o mais antigo sai.
      if (input.pin)
        await q(
          tx,
          `UPDATE community_posts SET pinned_at = NULL WHERE pinned_at IS NOT NULL AND id NOT IN (
           SELECT id FROM community_posts WHERE pinned_at IS NOT NULL ORDER BY pinned_at DESC LIMIT 3)`,
        );
      await this.audit.record(tx, {
        tenantId,
        actorUserId: userId,
        action: 'community.store_post',
        entity: 'community_post',
        entityId: post!.id,
        data: { media: input.media.length, items: productIds.length, pinned: !!input.pin },
        ip,
      });
      const [full] = await this.postsIn(tx, null, `p.id = $2`, [post!.id]);
      return { post: full! };
    });
    this.realtime.publish(tenantId, { type: 'data.changed', area: 'community' });
    return out;
  }

  /** Apaga um post da loja (o de cliente a equipe só esconde). */
  async deleteStorePost(tenantId: string, userId: string, ip: string | undefined, id: string) {
    await this.staffTx(tenantId, userId, ip, 'community.store_post_deleted', id, {}, async (tx) => {
      const r = await one(
        tx,
        `DELETE FROM community_posts WHERE id = $1 AND staff_user_id IS NOT NULL RETURNING id`,
        [id],
      );
      if (!r) throw new NotFoundException('Só dá para apagar os posts da loja');
    });
    this.realtime.publish(tenantId, { type: 'data.changed', area: 'community' });
    return { ok: true };
  }

  /** Um post com todos os comentários (os escondidos também, marcados) para a equipe. */
  async staffPost(tenantId: string, id: string) {
    return this.db.withTenant({ tenantId }, async (tx) => {
      const [p] = await this.postsIn(tx, null, `p.id = $2`, [id]);
      if (!p) throw new NotFoundException('Post não encontrado');
      // Quem postou (para pausar o cliente) e se ele está pausado; o post da loja vem sem.
      const who = await one<{ customerId: string | null; blocked: boolean }>(
        tx,
        `SELECT p.customer_id AS "customerId", pr.blocked_at IS NOT NULL AS blocked
           FROM community_posts p LEFT JOIN community_profiles pr ON pr.customer_id = p.customer_id
          WHERE p.id = $1`,
        [id],
      );
      const comments = await q<{
        id: string;
        parentId: string | null;
        body: string;
        createdAt: Date;
        house: boolean;
        hidden: boolean;
        handle: string | null;
        name: string | null;
        staffName: string | null;
      }>(
        tx,
        `SELECT cm.id, cm.parent_id AS "parentId", cm.body, cm.created_at AS "createdAt",
                cm.staff_user_id IS NOT NULL AS house, cm.hidden_at IS NOT NULL AS hidden,
                pr.handle, pr.display_name AS name, u.name AS "staffName"
           FROM community_comments cm
           LEFT JOIN community_profiles pr ON pr.customer_id = cm.customer_id
           LEFT JOIN users u ON u.id = cm.staff_user_id
          WHERE cm.post_id = $1 ORDER BY cm.created_at LIMIT 500`,
        [id],
      );
      const reports = await q<{ reason: string; at: Date; handle: string }>(
        tx,
        `SELECT r.reason, r.created_at AS at, pr.handle FROM community_reports r
           JOIN community_profiles pr ON pr.customer_id = r.customer_id
          WHERE r.post_id = $1 AND r.resolved_at IS NULL ORDER BY r.created_at DESC`,
        [id],
      );
      return {
        post: { ...p, customerId: who?.customerId ?? null, blocked: !!who?.blocked },
        comments: comments.map((x) => ({ ...x, createdAt: new Date(x.createdAt).toISOString() })),
        reports: reports.map((r) => ({ ...r, at: new Date(r.at).toISOString() })),
      };
    });
  }

  private async staffTx<T>(
    tenantId: string,
    userId: string,
    ip: string | undefined,
    action: string,
    entityId: string,
    data: Record<string, unknown>,
    run: (tx: Tx) => Promise<T>,
  ) {
    const out = await this.db.withTenant({ tenantId, userId }, async (tx) => {
      const r = await run(tx);
      await this.audit.record(tx, {
        tenantId,
        actorUserId: userId,
        action,
        entity: 'community_post',
        entityId,
        data,
        ip,
      });
      return r;
    });
    return out;
  }

  async hidePost(
    tenantId: string,
    userId: string,
    ip: string | undefined,
    id: string,
    hidden: boolean,
  ) {
    return this.staffTx(
      tenantId,
      userId,
      ip,
      'community.post_hidden',
      id,
      { hidden },
      async (tx) => {
        const r = await one(
          tx,
          hidden
            ? `UPDATE community_posts SET hidden_at = COALESCE(hidden_at, now()), hidden_by = $2,
               pinned_at = NULL WHERE id = $1 RETURNING id`
            : `UPDATE community_posts SET hidden_at = NULL, hidden_by = NULL WHERE id = $1 RETURNING id`,
          hidden ? [id, userId] : [id],
        );
        if (!r) throw new NotFoundException('Post não encontrado');
        // Escondeu ou manteve: as denúncias abertas foram olhadas.
        await q(
          tx,
          `UPDATE community_reports SET resolved_at = now() WHERE post_id = $1 AND resolved_at IS NULL`,
          [id],
        );
        return { hidden };
      },
    );
  }

  async pinPost(
    tenantId: string,
    userId: string,
    ip: string | undefined,
    id: string,
    pinned: boolean,
  ) {
    return this.staffTx(
      tenantId,
      userId,
      ip,
      'community.post_pinned',
      id,
      { pinned },
      async (tx) => {
        const r = await one(
          tx,
          pinned
            ? `UPDATE community_posts SET pinned_at = now() WHERE id = $1 AND hidden_at IS NULL RETURNING id`
            : `UPDATE community_posts SET pinned_at = NULL WHERE id = $1 RETURNING id`,
          [id],
        );
        if (!r)
          throw new NotFoundException(
            pinned ? 'Post escondido ou não encontrado' : 'Post não encontrado',
          );
        // No máximo 3 no topo: o mais antigo sai.
        if (pinned)
          await q(
            tx,
            `UPDATE community_posts SET pinned_at = NULL WHERE pinned_at IS NOT NULL AND id NOT IN (
             SELECT id FROM community_posts WHERE pinned_at IS NOT NULL ORDER BY pinned_at DESC LIMIT 3)`,
          );
        return { pinned };
      },
    );
  }

  async resolveReports(tenantId: string, userId: string, ip: string | undefined, id: string) {
    return this.staffTx(tenantId, userId, ip, 'community.reports_resolved', id, {}, async (tx) => {
      await q(
        tx,
        `UPDATE community_reports SET resolved_at = now() WHERE post_id = $1 AND resolved_at IS NULL`,
        [id],
      );
      return { ok: true };
    });
  }

  /** A loja responde no post (aparece como "Resposta da casa"). */
  async houseReply(
    tenantId: string,
    userId: string,
    ip: string | undefined,
    postId: string,
    body: string,
    parentId: string | null,
  ) {
    const text = body.trim();
    if (!text) throw new UnprocessableEntityException('Escreva a resposta');
    return this.staffTx(tenantId, userId, ip, 'community.house_reply', postId, {}, async (tx) => {
      const p = await one(tx, `SELECT id FROM community_posts WHERE id = $1`, [postId]);
      if (!p) throw new NotFoundException('Post não encontrado');
      const parent = parentId ? await this.parentIn(tx, postId, parentId) : null;
      const c = await one<{ id: string }>(
        tx,
        `INSERT INTO community_comments (tenant_id, post_id, staff_user_id, parent_id, body)
         VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [tenantId, postId, userId, parent, text],
      );
      return { id: c!.id };
    });
  }

  async hideComment(
    tenantId: string,
    userId: string,
    ip: string | undefined,
    id: string,
    hidden: boolean,
  ) {
    return this.staffTx(
      tenantId,
      userId,
      ip,
      'community.comment_hidden',
      id,
      { hidden },
      async (tx) => {
        const r = await one(
          tx,
          hidden
            ? `UPDATE community_comments SET hidden_at = COALESCE(hidden_at, now()), hidden_by = $2 WHERE id = $1 RETURNING id`
            : `UPDATE community_comments SET hidden_at = NULL, hidden_by = NULL WHERE id = $1 RETURNING id`,
          hidden ? [id, userId] : [id],
        );
        if (!r) throw new NotFoundException('Comentário não encontrado');
        return { hidden };
      },
    );
  }

  /** Pausa (ou libera) um cliente na comunidade: os posts dele somem enquanto pausado. */
  async blockProfile(
    tenantId: string,
    userId: string,
    ip: string | undefined,
    customerId: string,
    blocked: boolean,
  ) {
    return this.staffTx(
      tenantId,
      userId,
      ip,
      'community.profile_blocked',
      customerId,
      { blocked },
      async (tx) => {
        const r = await one(
          tx,
          blocked
            ? `UPDATE community_profiles SET blocked_at = COALESCE(blocked_at, now()), blocked_by = $2 WHERE customer_id = $1 RETURNING handle`
            : `UPDATE community_profiles SET blocked_at = NULL, blocked_by = NULL WHERE customer_id = $1 RETURNING handle`,
          blocked ? [customerId, userId] : [customerId],
        );
        if (!r) throw new NotFoundException('Perfil não encontrado');
        return { blocked };
      },
    );
  }

  /** Números da comunidade (últimos `days` dias) e os itens mais postados. */
  async stats(tenantId: string, days: number) {
    return this.db.withTenant({ tenantId }, async (tx) => {
      const since = `now() - make_interval(days => ${Math.min(Math.max(days, 1), 365)})`;
      const n = await one<{
        posts: number;
        likes: number;
        comments: number;
        follows: number;
        profiles: number;
        points: number;
        reported: number;
      }>(
        tx,
        `SELECT (SELECT count(*) FROM community_posts WHERE created_at > ${since})::int AS posts,
                (SELECT count(*) FROM community_likes WHERE created_at > ${since})::int AS likes,
                (SELECT count(*) FROM community_comments WHERE created_at > ${since})::int AS comments,
                (SELECT count(*) FROM community_follows WHERE created_at > ${since})::int AS follows,
                (SELECT count(*) FROM community_profiles WHERE created_at > ${since})::int AS profiles,
                (SELECT COALESCE(sum(points), 0) FROM community_posts WHERE created_at > ${since})::int AS points,
                (SELECT count(DISTINCT post_id) FROM community_reports WHERE resolved_at IS NULL)::int AS reported`,
      );
      const items = await q<{
        productId: string;
        name: string;
        posts: number;
        rating: number | null;
      }>(
        tx,
        `SELECT x.id AS "productId", x.name, count(*)::int AS posts,
                round(avg(p.rating), 1)::float8 AS rating
           FROM community_posts p JOIN community_post_items i ON i.post_id = p.id
           JOIN products x ON x.id = i.product_id
          WHERE p.created_at > ${since} AND p.hidden_at IS NULL
          GROUP BY x.id, x.name ORDER BY posts DESC LIMIT 5`,
      );
      return { ...n!, items };
    });
  }
}
