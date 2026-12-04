/**
 * Encomenda pelo cardápio online (0.325): o cliente escolhe o dia e a hora em que quer o pedido.
 * A loja liga a encomenda, diz até quantos dias para frente aceita e a antecedência mínima de
 * qualquer encomenda; cada item pode pedir mais antecedência (bolo de festa: 24 h).
 *
 * Os horários saem da API já na hora local do restaurante (`ScheduleDay`), dentro do horário de
 * funcionamento, de 30 em 30 minutos. O cardápio só tira os que ficaram cedo demais para os itens
 * da sacola; a API confere tudo de novo no pedido.
 */

/** Intervalo entre os horários que o cliente pode escolher. */
export const SCHEDULE_SLOT_MIN = 30;
/** Até quantos dias para frente a loja pode aceitar encomenda. */
export const SCHEDULE_DAYS_MAX = 30;
/** Antecedência mínima de qualquer encomenda: até 24 h. */
export const SCHEDULE_LEAD_MAX_MIN = 1440;
/** Antecedência de um item: até 30 dias. */
export const NOTICE_HOURS_MAX = 720;
/** Sem horário de funcionamento ligado, a encomenda vale das 8h às 20h, todos os dias. */
export const SCHEDULE_FALLBACK_OPEN = '08:00';
export const SCHEDULE_FALLBACK_CLOSE = '20:00';

export interface ScheduleSlot {
  /** O horário em ISO (UTC): é o que vai no pedido. */
  at: string;
  /** Hora local do restaurante, "14:30". */
  time: string;
}

export interface ScheduleDay {
  /** Dia local do restaurante, "2026-12-05". */
  date: string;
  /** 0 = domingo. */
  dow: number;
  slots: ScheduleSlot[];
}

/** O que o cardápio recebe com a encomenda ligada. */
export interface PublicScheduling {
  /** Antecedência mínima da loja, em minutos (já aplicada nos horários). */
  leadMin: number;
  days: ScheduleDay[];
}

const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'] as const;
const WEEKDAYS_LONG = [
  'domingo',
  'segunda',
  'terça',
  'quarta',
  'quinta',
  'sexta',
  'sábado',
] as const;

export const weekdayShort = (dow: number) => WEEKDAYS[((dow % 7) + 7) % 7]!;
export const weekdayLong = (dow: number) => WEEKDAYS_LONG[((dow % 7) + 7) % 7]!;

/** "05/12" de "2026-12-05". */
export const dayMonth = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;

/** "sex 05/12 às 14:30": como a encomenda aparece na comanda, no pedido e para o cliente. */
export function scheduleLabel(day: Pick<ScheduleDay, 'date' | 'dow'>, time: string): string {
  return `${weekdayShort(day.dow)} ${dayMonth(day.date)} às ${time}`;
}

/** "24 h", "2 dias", "1 dia e 12 h": a antecedência de um item para o cliente ler. */
export function noticeText(hours: number): string {
  if (hours < 24) return `${hours} h`;
  const d = Math.floor(hours / 24);
  const h = hours % 24;
  const days = `${d} ${d === 1 ? 'dia' : 'dias'}`;
  return h ? `${days} e ${h} h` : days;
}

/** "1 h", "30 min", "1 h 30 min": a antecedência mínima da loja. */
export function leadText(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** A maior antecedência entre os itens (em horas; 0 = nenhum pede). */
export function maxNoticeHours(items: { minNoticeHours?: number | null }[]): number {
  return items.reduce((m, p) => Math.max(m, p.minNoticeHours ?? 0), 0);
}

/**
 * Os dias e horários que ainda servem agora (`nowMs`) para uma sacola cujo item mais demorado
 * pede `noticeHours`: o horário precisa estar depois da antecedência da loja e da do item.
 * Dias sem horário somem.
 */
export function availableDays(
  s: PublicScheduling,
  noticeHours: number,
  nowMs: number,
): ScheduleDay[] {
  const earliest = nowMs + Math.max(s.leadMin, noticeHours * 60) * 60_000;
  return s.days
    .map((d) => ({ ...d, slots: d.slots.filter((x) => Date.parse(x.at) >= earliest) }))
    .filter((d) => d.slots.length > 0);
}
