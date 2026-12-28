import type { CustomerAvatar } from '@comandou/shared';
import { api, ApiError } from '../../../lib/api';
import { arrivedAnswer } from '../../../lib/menu-boot';

/**
 * Comunidade do cardápio (0.301): tipos e chamadas do `/store/community`, com um cache pequeno na
 * memória da aba. Voltar do post para o feed, ou do perfil para o post, aparece na hora (o que já
 * veio fica guardado) e a rede atualiza por baixo.
 */

export interface Author {
  handle: string;
  name: string;
  avatar: CustomerAvatar;
  mine: boolean;
  /** Post da própria loja (0.306): logo e nome da loja, sem perfil para abrir. */
  store?: boolean;
}
export interface PostMedia {
  imageUrl: string;
  videoUrl: string | null;
  width: number | null;
  height: number | null;
  durationMs: number | null;
}
export interface Post {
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
  /** Pedido ligado ao post (0.316): o número para todos; o id só para o autor abrir. */
  order?: { number: number; id: string | null } | null;
  likes: number;
  comments: number;
  likedByMe: boolean;
  savedByMe: boolean;
}
export interface Comment {
  id: string;
  parentId: string | null;
  body: string;
  createdAt: string;
  house: boolean;
  author: Author | null;
  likes: number;
  likedByMe: boolean;
}
export interface FeedPage {
  posts: Post[];
  pinned: Post[];
  next: string | null;
}
export interface ProfileView {
  profile: {
    handle: string;
    name: string;
    bio: string | null;
    avatar: CustomerAvatar;
    createdAt: string;
    posts: number;
    followers: number;
    following: number;
    followedByMe: boolean;
    followsMe: boolean;
    orders: number;
    mine: boolean;
    blocked: boolean;
  };
  posts: Post[];
  next: string | null;
}
export interface MyCommunity {
  profile: {
    handle: string;
    name: string;
    bio: string | null;
    blocked: boolean;
    avatar: CustomerAvatar;
  } | null;
  suggestedHandle?: string | null;
  suggestedName?: string | null;
  unseen: number;
  canPost: boolean;
  reason: 'login' | 'order' | 'blocked' | null;
}
export interface ActivityItem {
  kind: 'like' | 'comment' | 'reply' | 'house' | 'follow' | 'points' | 'mention';
  at: string;
  actor: { handle: string; name: string; avatar: CustomerAvatar; following: boolean } | null;
  postId: string | null;
  thumbUrl: string | null;
  text: string | null;
  points: number | null;
}
export interface OpinionLine {
  tag: string;
  good: boolean;
  count: number;
  pct: number;
}
export interface ProductCommunity {
  count: number;
  average: number | null;
  ratedCount?: number;
  opinions: OpinionLine[];
  media: (PostMedia & { postId: string })[];
  posts: Post[];
}
export interface Postable {
  points: number;
  /** Pedido do convite "Como foi o pedido?" do Início (um convite por pedido; 0.316). */
  prompt?: string | null;
  orders: {
    id: string;
    number: number;
    channel: string;
    createdAt: string;
    items: { id: string; name: string; imageUrl: string | null }[];
    points: number;
  }[];
}
export interface FollowPerson {
  handle: string;
  name: string;
  avatar: CustomerAvatar;
  followedByMe: boolean;
  mine: boolean;
}
/** Pessoa na busca e nas sugestões do @ (0.316). */
export interface PersonResult extends FollowPerson {
  posts: number;
}
export interface Trending {
  items: { productId: string; posts: number; rating: number | null }[];
  people: {
    handle: string;
    name: string;
    avatar: CustomerAvatar;
    posts: number;
    following: boolean;
  }[];
}

const BASE = '/store/community';

// ---------------------------------------------------------------- cache da aba

const posts = new Map<string, Post>();
const feeds = new Map<string, FeedPage>();
const listeners = new Set<() => void>();

/** Guarda os posts que chegaram (o post aberto já aparece com o que o feed trouxe). */
export function remember(list: Post[]) {
  for (const p of list) posts.set(p.id, p);
}
export const cachedPost = (id: string) => posts.get(id) ?? null;
export function cachedFeed(tab: string): FeedPage | null {
  if (!feeds.has(tab)) {
    // Abertura do cardápio: o feed que o boot.js já trouxe.
    const first = arrivedAnswer<FeedPage>(`${BASE}/feed?tab=${tab}`);
    if (first) saveFeed(tab, first);
  }
  return feeds.get(tab) ?? null;
}
export function saveFeed(tab: string, page: FeedPage) {
  feeds.set(tab, page);
  remember([...page.pinned, ...page.posts]);
}

/** Mudou um post (curtiu, salvou, comentou): todas as telas abertas com ele se atualizam. */
export function patchPost(id: string, fn: (p: Post) => Post) {
  const p = posts.get(id);
  if (p) posts.set(id, fn(p));
  for (const [tab, page] of feeds)
    feeds.set(tab, {
      ...page,
      posts: page.posts.map((x) => (x.id === id ? fn(x) : x)),
      pinned: page.pinned.map((x) => (x.id === id ? fn(x) : x)),
    });
  listeners.forEach((l) => l());
}
export function dropPost(id: string) {
  posts.delete(id);
  for (const [tab, page] of feeds)
    feeds.set(tab, {
      ...page,
      posts: page.posts.filter((x) => x.id !== id),
      pinned: page.pinned.filter((x) => x.id !== id),
    });
  listeners.forEach((l) => l());
}
export function prependPost(p: Post) {
  remember([p]);
  const page = feeds.get('all');
  if (page) feeds.set('all', { ...page, posts: [p, ...page.posts.filter((x) => x.id !== p.id)] });
  listeners.forEach((l) => l());
}
export function onPostsChanged(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

// ---------------------------------------------------------------- chamadas

export const feed = (tab: 'all' | 'following', cursor?: string | null) =>
  api<FeedPage>(`${BASE}/feed?tab=${tab}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
export const getPost = (id: string) =>
  api<{ post: Post; comments: Comment[]; allowComments: boolean }>(`${BASE}/posts/${id}`);
export const productCommunity = (id: string) => api<ProductCommunity>(`${BASE}/products/${id}`);
export const watch = (categoryId: string) =>
  api<{ items: Record<string, Post[]> }>(`${BASE}/watch/${categoryId}`);
export const trending = () => api<Trending>(`${BASE}/trending`);
export const myCommunity = () => api<MyCommunity>(`${BASE}/me`);
export const profile = (handle: string) =>
  api<ProfileView>(`${BASE}/profiles/${encodeURIComponent(handle)}`);
export const profilePosts = (handle: string, cursor: string) =>
  api<{ posts: Post[]; next: string | null }>(
    `${BASE}/profiles/${encodeURIComponent(handle)}/posts?cursor=${encodeURIComponent(cursor)}`,
  );
export const follows = (handle: string, kind: 'followers' | 'following') =>
  api<FollowPerson[]>(`${BASE}/profiles/${encodeURIComponent(handle)}/${kind}`);
export const saved = () => api<{ posts: Post[]; next: string | null }>(`${BASE}/me/saved`);
export const activity = () =>
  api<{ items: ActivityItem[]; seenAt: string | null }>(`${BASE}/activity`);
export const markSeen = () => api(`${BASE}/activity/seen`, { method: 'POST' });
export const postable = () => api<Postable>(`${BASE}/postable`);
/** Fechou o convite do pedido: ele não volta (nem em outro aparelho). */
export const skipPrompt = (orderId: string) =>
  api(`${BASE}/postable/${orderId}/skip`, { method: 'POST' });
export const people = (q: string) =>
  api<PersonResult[]>(`${BASE}/people?q=${encodeURIComponent(q.slice(0, 40))}`);
export const tagged = (handle: string) =>
  api<{ posts: Post[] }>(`${BASE}/profiles/${encodeURIComponent(handle)}/tagged`);

export const like = (id: string, liked: boolean) =>
  api<{ liked: boolean; likes: number }>(`${BASE}/posts/${id}/like`, {
    method: 'POST',
    json: { liked },
  });
export const savePost = (id: string, savedFlag: boolean) =>
  api<{ saved: boolean }>(`${BASE}/posts/${id}/save`, {
    method: 'POST',
    json: { saved: savedFlag },
  });
export const report = (id: string, reason: 'spam' | 'ofensivo' | 'falso' | 'outro') =>
  api(`${BASE}/posts/${id}/report`, { method: 'POST', json: { reason } });
export const deletePost = (id: string) => api(`${BASE}/posts/${id}`, { method: 'DELETE' });
export const comment = (postId: string, body: string, parentId?: string | null) =>
  api<{ comment: Comment; count: number }>(`${BASE}/posts/${postId}/comments`, {
    method: 'POST',
    json: { body, parentId: parentId ?? null },
  });
export const deleteComment = (id: string) => api(`${BASE}/comments/${id}`, { method: 'DELETE' });
export const likeComment = (id: string, liked: boolean) =>
  api<{ liked: boolean; likes: number }>(`${BASE}/comments/${id}/like`, {
    method: 'POST',
    json: { liked },
  });
export const follow = (handle: string, following: boolean) =>
  api<{ following: boolean; followers: number }>(
    `${BASE}/profiles/${encodeURIComponent(handle)}/follow`,
    { method: 'POST', json: { following } },
  );
export const saveProfile = (b: { handle: string; name: string; bio?: string | null }) =>
  api<{ handle: string; name: string; bio: string | null; avatar: CustomerAvatar }>(`${BASE}/me`, {
    method: 'PUT',
    json: b,
  });
export const leaveCommunity = () => api(`${BASE}/me`, { method: 'DELETE' });
export const createPost = (b: {
  orderId?: string | null;
  productIds: string[];
  media: { imageId: string; videoId?: string | null; width?: number; height?: number }[];
  rating?: number | null;
  liked: string[];
  disliked: string[];
  dislikedText?: string | null;
  caption?: string | null;
}) => api<{ post: Post; points: number }>(`${BASE}/posts`, { method: 'POST', json: b });

/** Sobe um arquivo cru (foto já reduzida ou o vídeo) com o progresso para a barra da tela. */
export function upload(
  path: 'media' | 'videos',
  blob: Blob,
  dims: { w?: number; h?: number },
  onProgress?: (fraction: number) => void,
): Promise<{ id: string; url: string; durationMs?: number }> {
  const qs = new URLSearchParams();
  if (dims.w) qs.set('w', String(Math.round(dims.w)));
  if (dims.h) qs.set('h', String(Math.round(dims.h)));
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', `/api/v1${BASE}/${path}?${qs.toString()}`);
    x.withCredentials = true;
    x.setRequestHeader('Content-Type', blob.type);
    x.setRequestHeader('X-Comandou-Request', '1');
    x.setRequestHeader('Accept', 'application/json');
    x.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    x.onload = () => {
      let body: { message?: string | string[] } & Record<string, unknown> = {};
      try {
        body = JSON.parse(x.responseText) as typeof body;
      } catch {
        /* resposta sem JSON */
      }
      if (x.status >= 200 && x.status < 300)
        resolve(body as unknown as { id: string; url: string; durationMs?: number });
      else {
        const msg = Array.isArray(body.message) ? body.message[0] : body.message;
        reject(new ApiError(x.status, msg || 'Não foi possível enviar o arquivo', body));
      }
    };
    x.onerror = () => reject(new ApiError(0, 'Sem conexão: tente de novo'));
    x.send(blob);
  });
}

/** Mensagem de erro da API para a tela (texto do servidor ou uma frase padrão). */
export function errorText(e: unknown, fallback = 'Não deu certo agora; tente de novo') {
  return e instanceof ApiError && e.message ? e.message : fallback;
}
