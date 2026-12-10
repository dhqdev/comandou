import { api, ApiError } from '../../lib/api';
import { MAX_DOCUMENT_BYTES, uploadFile } from '../store-chat/chat-media';

/** Tipos e chamadas do chat da equipe e do assistente (ver apps/api/src/chat). */
export type Kind = 'direct' | 'group' | 'channel';

export interface Person {
  id: string;
  name: string;
  roleLabel: string;
  online: boolean;
  lastSeenAt: string | null;
}

export interface Conversation {
  id: string;
  kind: Kind;
  name: string;
  description: string | null;
  muted: boolean;
  pinned: boolean;
  myRole: 'admin' | 'member';
  memberCount: number;
  unread: number;
  updatedAt: string;
  peer: { id: string; name: string; roleLabel: string; online: boolean } | null;
  last: {
    body: string;
    authorId: string | null;
    authorName: string | null;
    system: boolean;
  } | null;
}

export interface Member {
  id: string;
  name: string;
  roleLabel: string;
  admin: boolean;
  online: boolean;
  lastReadAt: string | null;
}

export interface ConversationDetail extends Conversation {
  members: Member[];
}

export interface Message {
  id: string;
  conversationId: string;
  authorId: string | null;
  authorName: string | null;
  body: string;
  imageId: string | null;
  /** Documento (PDF, Word, planilha, ZIP...) da mensagem (0.353). */
  file?: ChatDoc | null;
  /** O documento saiu pelo limite de espaço: o balão mostra "Arquivo apagado". */
  fileGone?: 'document' | 'audio' | null;
  reply: { id: string; body: string | null; authorName: string | null } | null;
  reactions: Record<string, string[]>;
  system: boolean;
  createdAt: string;
  editedAt: string | null;
  deleted: boolean;
  /** Só na busca. */
  conversationName?: string | null;
  kind?: Kind;
  /** Enviando (ainda sem resposta do servidor). */
  pending?: boolean;
  /** Não foi enviada: continua na conversa com "Tentar de novo". */
  failed?: boolean;
  /** Foto escolhida aparecendo na hora, enquanto sobe. */
  localUrl?: string;
  /** Documento escolhido aparecendo na hora, enquanto sobe. */
  localDoc?: { url: string; name: string; size: number };
  /** Nota de voz gravada tocando na hora, enquanto sobe (0.387). */
  localVoice?: { url: string; seconds: number };
}

export interface ChatDoc {
  id: string;
  /** Documento (0.353) ou nota de voz (0.387). */
  kind: 'document' | 'audio';
  url: string;
  name: string | null;
  mime: string | null;
  size: number;
  /** Duração da nota de voz. */
  seconds?: number | null;
}

export interface PostComment {
  id: string;
  postId: string;
  authorId: string | null;
  authorName: string | null;
  body: string;
  createdAt: string;
  /** Enviando (ainda sem resposta do servidor). */
  pending?: boolean;
}

export interface Post {
  id: string;
  authorId: string | null;
  authorName: string | null;
  authorRole: string | null;
  body: string;
  imageId: string | null;
  pinned: boolean;
  reactions: Record<string, string[]>;
  createdAt: string;
  /** Total de comentários; `comments` traz só os 2 últimos (o resto abre por `comments()`). */
  commentCount: number;
  comments: PostComment[];
  /** Publicando (ainda sem resposta do servidor). */
  pending?: boolean;
}

export interface Notice {
  id: string;
  kind: 'mention' | 'group' | 'post' | 'ai' | 'system';
  title: string;
  body: string | null;
  conversationId: string | null;
  postId: string | null;
  createdAt: string;
  readAt: string | null;
  actorName: string | null;
}

export interface AiMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  streaming?: boolean;
  error?: boolean;
}

export interface AiUsage {
  used: number;
  limit: number;
  /** Tokens extras liberados pelo Comandou (gastos depois do limite do mês). */
  bonus?: number;
  /** Quanto ainda dá para usar (limite que sobra + extras); null = sem limite. */
  available?: number | null;
  percent: number | null;
}

export interface AiStatus {
  enabled: boolean;
  reason: 'platform' | 'tenant' | 'limit' | null;
  name: string;
  usage: AiUsage;
  messages: AiMessage[];
}

export const REACTIONS = ['❤️', '👍', '😂', '😮', '😢', '🙏', '🔥', '✅'] as const;

const post = <T>(path: string, json: unknown = {}) => api<T>(path, { method: 'POST', json });

export const chatApi = {
  summary: () => api<{ unread: number; notices: number }>('/chat/summary'),
  people: () => api<Person[]>('/chat/people'),
  conversations: () => api<Conversation[]>('/chat/conversations'),
  channels: () =>
    api<{ id: string; name: string; description: string | null; memberCount: number }[]>(
      '/chat/channels',
    ),
  direct: (userId: string) => post<Conversation>('/chat/conversations/direct', { userId }),
  create: (b: {
    kind: 'group' | 'channel';
    name: string;
    description?: string;
    memberIds: string[];
  }) => post<Conversation>('/chat/conversations', b),
  detail: (id: string) => api<ConversationDetail>(`/chat/conversations/${id}`),
  update: (
    id: string,
    b: Partial<Pick<Conversation, 'name' | 'description' | 'muted' | 'pinned'>>,
  ) => api<Conversation>(`/chat/conversations/${id}`, { method: 'PATCH', json: b }),
  join: (id: string) => post<Conversation>(`/chat/conversations/${id}/join`),
  leave: (id: string) => post(`/chat/conversations/${id}/leave`),
  addMembers: (id: string, userIds: string[]) =>
    post<Conversation>(`/chat/conversations/${id}/members`, { userIds }),
  removeMember: (id: string, userId: string) =>
    api(`/chat/conversations/${id}/members/${userId}`, { method: 'DELETE' }),
  messages: (id: string, before?: string) =>
    api<{ messages: Message[]; more: boolean }>(
      `/chat/conversations/${id}/messages${before ? `?before=${encodeURIComponent(before)}` : ''}`,
    ),
  send: (
    id: string,
    b: {
      body: string;
      imageId?: string | null;
      fileId?: string | null;
      replyTo?: string | null;
      mentions?: string[];
    },
  ) => post<Message>(`/chat/conversations/${id}/messages`, b),
  edit: (id: string, body: string) =>
    api<Message>(`/chat/messages/${id}`, { method: 'PATCH', json: { body } }),
  remove: (id: string) => api(`/chat/messages/${id}`, { method: 'DELETE' }),
  react: (id: string, emoji: string) => post<Message>(`/chat/messages/${id}/react`, { emoji }),
  read: (id: string) => post(`/chat/conversations/${id}/read`),
  typing: (id: string) => post(`/chat/conversations/${id}/typing`),
  search: (q: string) => api<Message[]>(`/chat/search?q=${encodeURIComponent(q)}`),
  posts: () => api<Post[]>('/chat/posts'),
  newPost: (body: string, imageId?: string | null) => post<Post>('/chat/posts', { body, imageId }),
  comments: (id: string) => api<PostComment[]>(`/chat/posts/${id}/comments`),
  comment: (id: string, body: string) => post<PostComment>(`/chat/posts/${id}/comments`, { body }),
  removeComment: (id: string) => api(`/chat/comments/${id}`, { method: 'DELETE' }),
  reactPost: (id: string, emoji: string) => post(`/chat/posts/${id}/react`, { emoji }),
  pinPost: (id: string, pinned: boolean) => post(`/chat/posts/${id}/pin`, { pinned }),
  removePost: (id: string) => api(`/chat/posts/${id}`, { method: 'DELETE' }),
  notices: () => api<Notice[]>('/chat/notices'),
  readNotices: (ids?: string[]) => post('/chat/notices/read', ids ? { ids } : {}),
  ai: () => api<AiStatus>('/chat/ai'),
  aiClear: () => api('/chat/ai/messages', { method: 'DELETE' }),
};

/** Envia a foto já reduzida (mesmo preparo das fotos do cardápio) para o chat. */
export async function uploadChatImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Escolha um arquivo de imagem');
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
    throw new Error('Não foi possível ler esta imagem');
  });
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/webp', 0.84));
  const out =
    blob && blob.type === 'image/webp'
      ? blob
      : await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.86));
  if (!out) throw new Error('Não foi possível preparar a imagem');
  const res = await api<{ id: string }>('/chat/media', {
    method: 'POST',
    body: out,
    headers: { 'Content-Type': out.type },
  });
  return res.id;
}

/** Foto que vai reduzida pelo `uploadChatImage`; o resto segue como documento. */
export const isChatPhoto = (f: File) => /^image\/(jpeg|png|webp|gif)$/.test(f.type);

/**
 * Sobe um documento qualquer para a conversa (0.353): vai cru, com o tipo próprio e o nome, e a
 * API descobre o tipo pelo conteúdo. Fica preso à conversa (só quem participa baixa).
 */
export async function uploadChatDocument(
  conversationId: string,
  file: File,
  onProgress?: (fraction: number) => void,
): Promise<string> {
  checkChatDocument(file);
  const up = await uploadFile(
    `/chat/conversations/${conversationId}/documents`,
    { kind: 'document', blob: file, previewUrl: '', name: file.name || 'arquivo' },
    onProgress,
  );
  return up.id;
}

/**
 * Nota de voz do chat da equipe (0.387): sobe pela rota da conversa e o servidor trata o som
 * (ruído, volume, silêncio das pontas) antes de guardar.
 */
export async function uploadChatVoice(
  conversationId: string,
  note: { blob: Blob; seconds: number },
  onProgress?: (fraction: number) => void,
): Promise<string> {
  const up = await uploadFile(
    `/chat/conversations/${conversationId}/audio`,
    { kind: 'audio', blob: note.blob, previewUrl: '', seconds: note.seconds, name: 'audio.ogg' },
    onProgress,
  );
  return up.id;
}

/** Confere antes de mostrar na conversa (a API confere de novo). */
export function checkChatDocument(file: File) {
  if (!file.size) throw new Error('Arquivo vazio');
  if (file.size > MAX_DOCUMENT_BYTES)
    throw new Error(
      `Arquivo de ${Math.ceil(file.size / 1024 / 1024)} MB: o máximo é ${MAX_DOCUMENT_BYTES / 1024 / 1024} MB.`,
    );
}

/**
 * Pergunta ao assistente e recebe a resposta em pedaços (text/event-stream).
 * Erros antes do streaming (desligado, limite) chegam como ApiError.
 */
export async function askAi(
  content: string,
  screen: string,
  onDelta: (t: string) => void,
  signal?: AbortSignal,
): Promise<{ id: string; content: string; createdAt: string; usage: AiUsage }> {
  let res: Response;
  try {
    res = await fetch('/api/v1/chat/ai/messages', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        'X-Comandou-Request': '1',
      },
      body: JSON.stringify({ content, screen }),
      signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError(0, 'Sem conexão com o servidor');
  }
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => undefined);
    throw new ApiError(
      res.status,
      (body as { message?: string } | undefined)?.message ?? `Erro ${res.status}`,
      body,
    );
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let done: Awaited<ReturnType<typeof askAi>> | null = null;
  for (;;) {
    const r = await reader.read();
    if (r.done) break;
    buf += dec.decode(r.value, { stream: true });
    let i: number;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const ev = /^event: (.*)$/m.exec(block)?.[1];
      const data = /^data: (.*)$/m.exec(block)?.[1];
      if (!ev || !data) continue;
      const j = JSON.parse(data);
      if (ev === 'delta') onDelta(j.text);
      else if (ev === 'done') done = j;
      else if (ev === 'error') throw new ApiError(503, j.message);
    }
  }
  if (!done) throw new ApiError(503, 'A resposta foi interrompida');
  return done;
}
