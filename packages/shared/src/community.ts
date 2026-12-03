/**
 * Comunidade do cardápio (cardápio social, fase 2): regras sem banco nem tela, usadas pela API e
 * pelo cardápio. Perfil (@nome), o que entra num post (fotos, vídeo até 30 s, nota, o que mais e o
 * que menos gostou) e o resumo das opiniões de um item. Testadas em `community.test.ts`.
 */

/** @nome do perfil: 3 a 24 letras minúsculas, números, ponto ou sublinhado. */
export const HANDLE_RE = /^[a-z0-9._]{3,24}$/;
export const COMMUNITY_LIMITS = {
  caption: 500,
  comment: 500,
  bio: 150,
  displayName: 40,
  /** Fotos ou vídeos por post. */
  media: 6,
  /** Marcações de "mais gostou" e "menos gostou" por post. */
  tags: 6,
  /** "O que menos gostou" escrito pelo cliente. */
  dislikedText: 200,
  /** Itens marcados num post. */
  items: 4,
  /** Vídeo mais longo aceito (30 s, com folga de meio segundo do arredondamento do aparelho). */
  videoMs: 30_500,
  /** Tamanho do vídeo (o mesmo dos vídeos da conversa e dos banners). */
  videoBytes: 20 * 1024 * 1024,
  /** Uma marcação ("Ponto da carne"). */
  tag: 30,
} as const;

/** Opções que a loja já começa oferecendo (a loja muda em Loja online › Comunidade). */
export const DEFAULT_LIKED_TAGS = [
  'Sabor',
  'Ponto da carne',
  'Chegou rápido',
  'Bem servido',
  'Bem embalado',
  'Atendimento',
];
export const DEFAULT_DISLIKED_TAGS = [
  'Demorou',
  'Chegou frio',
  'Pouco molho',
  'Faltou item',
  'Preço',
];

/** Sem acento, minúsculas, só o básico: para comparar palavras e montar o @nome. */
export function plainText(s: string) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/**
 * @nome sugerido a partir do nome ("Ana Lima" → "ana.lima"). Sempre válido: nome curto demais
 * ganha "cliente" e o número vem depois quando já existe (`handleCandidates`).
 */
export function suggestHandle(name: string): string {
  const words = plainText(name)
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const first = words[0] ?? '';
  const last = words.length > 1 ? words[words.length - 1]! : '';
  let h = [first, last].filter(Boolean).join('.').slice(0, 20).replace(/\.+$/, '');
  if (h.length < 3) h = `${h || 'cliente'}${h ? '.cm' : ''}`.slice(0, 20);
  return h;
}

/** Tentativas de @nome livres, na ordem: "ana.lima", "ana.lima2", "ana.lima3"… */
export function handleCandidates(name: string, count = 6): string[] {
  const base = suggestHandle(name);
  return Array.from({ length: count }, (_, i) =>
    i === 0 ? base : `${base.slice(0, 24 - String(i + 1).length)}${i + 1}`,
  );
}

/** Confere e arruma o @nome digitado (tira o @, espaços e maiúsculas). Null = inválido. */
export function normalizeHandle(raw: string): string | null {
  const h = raw.trim().replace(/^@+/, '').toLowerCase();
  return HANDLE_RE.test(h) && !/^[._]|[._]$/.test(h) && !/[._]{2}/.test(h) ? h : null;
}

/** Marcação limpa: sem espaços sobrando e no tamanho. Vazia = null. */
export function cleanTag(raw: string): string | null {
  const t = raw.replace(/\s+/g, ' ').trim().slice(0, COMMUNITY_LIMITS.tag);
  return t ? t : null;
}

/**
 * Marcações do post: só as que a loja oferece (sem repetir e no máximo 6). O que o aparelho
 * mandou fora da lista é descartado (a lista é da loja).
 */
export function pickTags(chosen: string[], offered: string[]): string[] {
  const byKey = new Map(offered.map((t) => [plainText(t), t]));
  const out: string[] = [];
  for (const c of chosen) {
    const t = byKey.get(plainText(c.trim()));
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= COMMUNITY_LIMITS.tags) break;
  }
  return out;
}

/** Lista de marcações que a loja salva: limpas, sem repetidas, até 16. */
export function cleanTagList(list: string[], max = 16): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const t = cleanTag(raw);
    if (!t || seen.has(plainText(t))) continue;
    seen.add(plainText(t));
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * O texto tem alguma palavra que a loja bloqueou? Compara sem acento e sem maiúsculas, palavra
 * inteira ("pão" não pega "pãozinho"; frase bloqueada pega a frase).
 */
export function blockedWordIn(text: string, words: string[]): string | null {
  const t = ` ${plainText(text).replace(/[^a-z0-9]+/g, ' ')} `;
  for (const w of words) {
    const k = plainText(w)
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    if (k && t.includes(` ${k} `)) return w;
  }
  return null;
}

/** Uma opinião num item: quantos posts marcaram e a parte do total. */
export interface OpinionLine {
  tag: string;
  good: boolean;
  count: number;
  /** De 0 a 100, sobre os posts com nota do item. */
  pct: number;
}

/**
 * Resumo do que o pessoal diz de um item: as marcações mais citadas (elogios primeiro, críticas
 * depois), cada uma com a porcentagem dos posts. Sem posts, lista vazia.
 */
export function opinionSummary(
  posts: { liked: string[]; disliked: string[] }[],
  max = { good: 3, bad: 2 },
): OpinionLine[] {
  if (!posts.length) return [];
  const count = (pick: (p: (typeof posts)[number]) => string[]) => {
    const m = new Map<string, number>();
    for (const p of posts) for (const t of new Set(pick(p))) m.set(t, (m.get(t) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'));
  };
  const line =
    (good: boolean) =>
    ([tag, n]: [string, number]) => ({
      tag,
      good,
      count: n,
      pct: Math.round((n / posts.length) * 100),
    });
  return [
    ...count((p) => p.liked)
      .slice(0, max.good)
      .map(line(true)),
    ...count((p) => p.disliked)
      .slice(0, max.bad)
      .map(line(false)),
  ];
}

/** "1,2 mil" para números grandes no contador (curtidas, seguidores). */
export function compactCount(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000)
    return `${(n / 1000).toLocaleString('pt-BR', { maximumFractionDigits: n < 10_000 ? 1 : 0 })} mil`;
  return `${(n / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
}

/** "agora", "5 min", "2 h", "3 d", "2 sem" ou a data curta (para o feed e os comentários). */
export function postAge(iso: string | Date, now = Date.now()): string {
  const t = typeof iso === 'string' ? new Date(iso).getTime() : iso.getTime();
  const s = Math.max(0, Math.floor((now - t) / 1000));
  if (s < 60) return 'agora';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d} d`;
  if (d < 35) return `${Math.floor(d / 7)} sem`;
  return new Date(t).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' });
}
