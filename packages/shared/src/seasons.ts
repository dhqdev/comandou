/**
 * Épocas do ano (0.368, pedido do David): o sistema se enfeita sozinho para as datas que mais
 * mexem com restaurante no Brasil. Regra única para a API, o app da equipe, o cardápio e o
 * Super Admin (que libera cada época por restaurante).
 *
 * - **Janela:** cada época aparece 30 dias antes do primeiro dia dela (`LEAD_DAYS`) e sai no dia
 *   seguinte ao último (`end` é o último dia com enfeite).
 * - **Encavaladas:** só uma enfeita a tela de cada vez. Vence a que acontece primeiro (menos dias
 *   até o começo; a que já está acontecendo tem 0); empate, a de maior `weight`. A seguinte aparece
 *   só como "Depois: …" na saudação, sem enfeite. Assim Natal dá lugar ao Ano Novo no dia 26,
 *   Black Friday segura até a sexta e depois entra o Natal, Dia dos Namorados vem antes da Festa
 *   Junina e o Carnaval antes da Páscoa.
 *
 * Datas são texto `AAAA-MM-DD` e as contas são em UTC (sem fuso): quem chama passa o dia de hoje
 * no fuso do restaurante (`localDay`).
 */

export const SEASON_KEYS = [
  'carnaval',
  'pascoa',
  'maes',
  'namorados',
  'junina',
  'pais',
  'criancas',
  'black-friday',
  'natal',
  'ano-novo',
] as const;

export type SeasonKey = (typeof SEASON_KEYS)[number];

/** Dias antes do começo em que a época já aparece. */
export const LEAD_DAYS = 30;

export interface SeasonInfo {
  key: SeasonKey;
  /** Nome curto, como aparece nas telas ("Natal", "Dia das Mães"). */
  name: string;
  /** Artigo para as frases: "para o Natal", "para a Páscoa", "para o Dia das Mães". */
  article: 'o' | 'a';
  /** Frase do dia (saudação no dia da época). */
  greeting: string;
  /** Uma linha de dica para a equipe enquanto a época se aproxima. */
  tip: string;
  /** Como a data cai (texto para o Super Admin). */
  rule: string;
  /** Desempate entre épocas que começam no mesmo dia (maior vence). */
  weight: number;
}

export const SEASONS: Record<SeasonKey, SeasonInfo> = {
  carnaval: {
    key: 'carnaval',
    name: 'Carnaval',
    article: 'o',
    greeting: 'Bom Carnaval para a equipe!',
    tip: 'Confira o horário da loja nos dias de folia.',
    rule: 'Sábado a terça de Carnaval (47 dias antes da Páscoa)',
    weight: 80,
  },
  pascoa: {
    key: 'pascoa',
    name: 'Páscoa',
    article: 'a',
    greeting: 'Feliz Páscoa!',
    tip: 'Hora de pensar nas sobremesas e nos ovos da casa.',
    rule: 'Domingo de Páscoa',
    weight: 70,
  },
  maes: {
    key: 'maes',
    name: 'Dia das Mães',
    article: 'o',
    greeting: 'Feliz Dia das Mães!',
    tip: 'Um dos domingos mais cheios do ano: reforce as reservas.',
    rule: 'Segundo domingo de maio',
    weight: 65,
  },
  namorados: {
    key: 'namorados',
    name: 'Dia dos Namorados',
    article: 'o',
    greeting: 'Feliz Dia dos Namorados!',
    tip: 'Mesas para dois e um prato especial costumam lotar.',
    rule: '12 de junho',
    weight: 50,
  },
  junina: {
    key: 'junina',
    name: 'Festa Junina',
    article: 'a',
    greeting: 'Bom São João, sô!',
    tip: 'Quentão, pamonha e milho: vale um combo junino.',
    rule: 'São João (24) a São Pedro (29 de junho)',
    weight: 40,
  },
  pais: {
    key: 'pais',
    name: 'Dia dos Pais',
    article: 'o',
    greeting: 'Feliz Dia dos Pais!',
    tip: 'Domingo de almoço em família: prepare a equipe.',
    rule: 'Segundo domingo de agosto',
    weight: 60,
  },
  criancas: {
    key: 'criancas',
    name: 'Dia das Crianças',
    article: 'o',
    greeting: 'Feliz Dia das Crianças!',
    tip: 'Um mimo no pedido infantil faz a família voltar.',
    rule: '12 de outubro',
    weight: 55,
  },
  'black-friday': {
    key: 'black-friday',
    name: 'Black Friday',
    article: 'a',
    greeting: 'Hoje é Black Friday!',
    tip: 'Prepare os cupons e confira o estoque.',
    rule: 'Sexta depois da quarta quinta-feira de novembro',
    weight: 30,
  },
  natal: {
    key: 'natal',
    name: 'Natal',
    article: 'o',
    greeting: 'Feliz Natal!',
    tip: 'Encomendas de fim de ano: abra a agenda cedo.',
    rule: '24 e 25 de dezembro',
    weight: 100,
  },
  'ano-novo': {
    key: 'ano-novo',
    name: 'Ano Novo',
    article: 'o',
    greeting: 'Feliz Ano Novo!',
    tip: 'Confira o horário da virada e da folga do dia 1º.',
    rule: '31 de dezembro e 1º de janeiro',
    weight: 90,
  },
};

export function isSeasonKey(v: unknown): v is SeasonKey {
  return typeof v === 'string' && (SEASON_KEYS as readonly string[]).includes(v);
}

// ---------- datas ----------

const DAY = 86_400_000;

function utc(y: number, m: number, d: number): number {
  return Date.UTC(y, m - 1, d);
}

function iso(t: number): string {
  return new Date(t).toISOString().slice(0, 10);
}

function parse(day: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) throw new Error(`dia inválido: ${day}`);
  return utc(Number(m[1]), Number(m[2]), Number(m[3]));
}

/** Dias de `a` até `b` (negativo se `b` vem antes). */
export function seasonDaysBetween(a: string, b: string): number {
  return Math.round((parse(b) - parse(a)) / DAY);
}

export function seasonAddDays(day: string, n: number): string {
  return iso(parse(day) + n * DAY);
}

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher, calendário gregoriano). */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(utc(year, month, day));
}

/** N-ésimo dia da semana (0 = domingo) do mês. */
function nthWeekday(year: number, month: number, weekday: number, n: number): string {
  const first = new Date(utc(year, month, 1)).getUTCDay();
  const day = 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
  return iso(utc(year, month, day));
}

export interface SeasonDates {
  key: SeasonKey;
  /** Primeiro dia da época. */
  start: string;
  /** Último dia com enfeite (no dia seguinte ela sai). */
  end: string;
  /** Primeiro dia em que aparece (30 dias antes do começo). */
  from: string;
}

/** Datas da época no ano dado (o Ano Novo é a virada de `year` para `year + 1`). */
export function seasonDates(key: SeasonKey, year: number): SeasonDates {
  let start: string;
  let end: string;
  switch (key) {
    case 'carnaval': {
      const tuesday = seasonAddDays(easterSunday(year), -47);
      start = seasonAddDays(tuesday, -3);
      end = tuesday;
      break;
    }
    case 'pascoa':
      start = end = easterSunday(year);
      break;
    case 'maes':
      start = end = nthWeekday(year, 5, 0, 2);
      break;
    case 'namorados':
      start = end = iso(utc(year, 6, 12));
      break;
    case 'junina':
      start = iso(utc(year, 6, 24));
      end = iso(utc(year, 6, 29));
      break;
    case 'pais':
      start = end = nthWeekday(year, 8, 0, 2);
      break;
    case 'criancas':
      start = end = iso(utc(year, 10, 12));
      break;
    case 'black-friday':
      start = end = seasonAddDays(nthWeekday(year, 11, 4, 4), 1);
      break;
    case 'natal':
      start = iso(utc(year, 12, 24));
      end = iso(utc(year, 12, 25));
      break;
    case 'ano-novo':
      start = iso(utc(year, 12, 31));
      end = iso(utc(year + 1, 1, 1));
      break;
  }
  return { key, start, end, from: seasonAddDays(start, -LEAD_DAYS) };
}

export interface SeasonNow extends SeasonDates {
  /** Dias até o começo (0 = já está acontecendo). */
  daysLeft: number;
  /** Hoje está dentro dos dias da época (de `start` a `end`). */
  today: boolean;
}

/** Todas as épocas com janela aberta em `day`, da que vence para a seguinte. */
export function seasonsOn(day: string, allowed: readonly SeasonKey[] = SEASON_KEYS): SeasonNow[] {
  const year = Number(day.slice(0, 4));
  const out: SeasonNow[] = [];
  for (const key of allowed) {
    for (const y of [year - 1, year]) {
      const d = seasonDates(key, y);
      if (day < d.from || day > d.end) continue;
      const daysLeft = Math.max(0, seasonDaysBetween(day, d.start));
      out.push({ ...d, daysLeft, today: day >= d.start });
    }
  }
  return out.sort(
    (a, b) => a.daysLeft - b.daysLeft || SEASONS[b.key].weight - SEASONS[a.key].weight,
  );
}

export interface SeasonPick {
  /** A época que enfeita a tela agora. */
  season: SeasonNow | null;
  /** A seguinte, que já está nos 30 dias dela (só aparece como "Depois: …"). */
  next: SeasonNow | null;
}

/** Época que enfeita a tela em `day`, entre as liberadas para o restaurante. */
export function pickSeason(day: string, allowed: readonly SeasonKey[] = SEASON_KEYS): SeasonPick {
  const list = seasonsOn(day, allowed);
  return { season: list[0] ?? null, next: list[1] ?? null };
}

/** Próximas vezes de cada época a partir de `day` (para o Super Admin mostrar o calendário). */
export function upcomingSeasons(day: string): SeasonNow[] {
  const year = Number(day.slice(0, 4));
  return SEASON_KEYS.map((key) => {
    for (const y of [year - 1, year, year + 1]) {
      const d = seasonDates(key, y);
      if (d.end >= day)
        return {
          ...d,
          daysLeft: Math.max(0, seasonDaysBetween(day, d.start)),
          today: day >= d.start,
        };
    }
    const d = seasonDates(key, year + 1);
    return { ...d, daysLeft: seasonDaysBetween(day, d.start), today: false };
  }).sort((a, b) => a.start.localeCompare(b.start));
}

/** Frase da saudação: "Faltam 12 dias para o Natal", "Amanhã é Páscoa", "Hoje é Natal". */
export function seasonHeadline(s: Pick<SeasonNow, 'key' | 'daysLeft' | 'today'>): string {
  const info = SEASONS[s.key];
  if (s.today) return info.greeting;
  if (s.daysLeft === 1) return `Amanhã é ${info.name}`;
  return `Faltam ${s.daysLeft} dias para ${info.article} ${info.name}`;
}

/** Dia de hoje no fuso dado, em `AAAA-MM-DD` (padrão: São Paulo). */
export function localDay(now: Date = new Date(), timeZone = 'America/Sao_Paulo'): string {
  // en-CA escreve a data como AAAA-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** "24/12" ou "24 a 25/12" para as telas. */
export function seasonDayText(d: Pick<SeasonDates, 'start' | 'end'>): string {
  const dm = (x: string) => `${x.slice(8, 10)}/${x.slice(5, 7)}`;
  if (d.start === d.end) return dm(d.start);
  if (d.start.slice(5, 7) === d.end.slice(5, 7)) return `${d.start.slice(8, 10)} a ${dm(d.end)}`;
  return `${dm(d.start)} a ${dm(d.end)}`;
}

/**
 * Épocas liberadas para um restaurante: a escolha dele no Super Admin (`overrides`, true/false)
 * vence; sem escolha, vale o padrão da época (`defaults`).
 */
export function releasedSeasons(
  defaults: Partial<Record<SeasonKey, boolean>>,
  overrides: Partial<Record<SeasonKey, boolean>>,
): SeasonKey[] {
  return SEASON_KEYS.filter((k) => overrides[k] ?? defaults[k] ?? false);
}
