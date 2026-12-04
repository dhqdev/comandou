import {
  availableDays,
  dayMonth,
  noticeText,
  scheduleLabel,
  weekdayShort,
  type PublicScheduling,
  type ScheduleDay,
} from '@comandou/shared';
import { CalendarClock } from 'lucide-react';
import { forwardRef, useEffect, useMemo, useState } from 'react';

/** Agora ou encomenda (dia e hora em ISO, um dos horários que a loja mandou). */
export interface When {
  mode: 'now' | 'later';
  at: string | null;
}

/** Dia local do aparelho, "2026-12-05" (para "Hoje" e "Amanhã"). */
function localDate(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Os dias e horários que ainda servem para a sacola agora. Recalcula a cada minuto (um horário
 * que ficou cedo demais some da lista).
 */
export function useScheduleDays(s: PublicScheduling | null | undefined, noticeHours: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  return useMemo(() => (s ? availableDays(s, noticeHours, now) : []), [s, noticeHours, now]);
}

/** "sex 05/12 às 14:30" do horário escolhido (null se ele não está mais na lista). */
export function whenLabel(days: ScheduleDay[], at: string | null): string | null {
  if (!at) return null;
  for (const d of days) {
    const x = d.slots.find((s) => s.at === at);
    if (x) return scheduleLabel(d, x.time);
  }
  return null;
}

/**
 * "Quando?" na finalização (0.325, encomenda). Com a loja aberta e sem item por encomenda, o
 * cliente escolhe "Agora" ou "Agendar"; com a loja fechada ou um item que pede antecedência, só
 * agendar. Agendar mostra os dias (rolando para o lado) e os horários do dia em quadradinhos.
 */
export const SchedulePicker = forwardRef<
  HTMLElement,
  {
    days: ScheduleDay[];
    value: When;
    onChange(w: When): void;
    /** Dá para pedir para agora (loja aberta e nenhum item por encomenda). */
    canNow: boolean;
    /** Embaixo do "Agora": "Chega em 30–50 min". */
    nowText: string;
    /** Por que só dá para agendar (loja fechada ou o item que pede antecedência). */
    reason: string | null;
    invalid?: boolean;
  }
>(function SchedulePicker({ days, value, onChange, canNow, nowText, reason, invalid }, ref) {
  const later = value.mode === 'later';
  const picked = days.findIndex((d) => d.slots.some((s) => s.at === value.at));
  const [dayIdx, setDayIdx] = useState(picked >= 0 ? picked : 0);
  const day = days[Math.min(dayIdx, days.length - 1)];
  const today = localDate();
  const tomorrow = localDate(1);
  const dayName = (d: ScheduleDay) =>
    d.date === today ? 'Hoje' : d.date === tomorrow ? 'Amanhã' : weekdayShort(d.dow);

  return (
    <section className="ck-card ck-when" ref={ref} data-invalid={invalid || undefined}>
      <h2 className="ck-card__title">
        <CalendarClock size={16} /> Quando?
      </h2>
      {canNow ? (
        <div className="pills" role="radiogroup" aria-label="Quando">
          <button
            type="button"
            role="radio"
            aria-checked={!later}
            className="pill"
            onClick={() => onChange({ mode: 'now', at: value.at })}
          >
            Agora · {nowText}
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={later}
            className="pill"
            onClick={() => onChange({ mode: 'later', at: value.at })}
          >
            Agendar
          </button>
        </div>
      ) : (
        reason && <p className="form-hint ck-when__why">{reason}</p>
      )}
      {later &&
        (days.length === 0 ? (
          <p className="form-hint" role="status">
            Sem horários livres para encomenda nos próximos dias. Fale com a loja.
          </p>
        ) : (
          <>
            <div className="ck-days" role="radiogroup" aria-label="Dia">
              {days.map((d, i) => (
                <button
                  key={d.date}
                  type="button"
                  role="radio"
                  aria-checked={d === day}
                  className="ck-day"
                  onClick={() => setDayIdx(i)}
                >
                  <small>{dayName(d)}</small>
                  <strong>{dayMonth(d.date)}</strong>
                </button>
              ))}
            </div>
            {day && (
              <div className="ck-times" role="radiogroup" aria-label={`Horário de ${dayName(day)}`}>
                {day.slots.map((s) => (
                  <button
                    key={s.at}
                    type="button"
                    role="radio"
                    aria-checked={value.at === s.at}
                    className="ck-time"
                    onClick={() => onChange({ mode: 'later', at: s.at })}
                  >
                    {s.time}
                  </button>
                ))}
              </div>
            )}
          </>
        ))}
    </section>
  );
});

/** Por que a sacola só sai por encomenda (texto do "Quando?"). */
export function scheduleReason(
  open: boolean,
  slow: { name: string; minNoticeHours?: number | null } | undefined,
): string | null {
  if (slow?.minNoticeHours)
    return `${slow.name} é por encomenda: peça com ${noticeText(slow.minNoticeHours)} de antecedência. Escolha o dia e a hora.`;
  if (!open) return 'A loja está fechada agora. Escolha o dia e a hora para encomendar.';
  return null;
}
