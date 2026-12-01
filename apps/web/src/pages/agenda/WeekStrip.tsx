import { ChevronLeft, ChevronRight } from 'lucide-react';
import { addDays, sameDay, startOfDay, weekStart, WEEKDAYS_SHORT } from './agenda-utils';

/**
 * Faixa da semana do celular (redesenho de 30/11, Reservas e Agenda): os sete dias com quantos
 * compromissos tem cada um, o escolhido cheio e hoje com o número em laranja; as setas trocam de
 * semana. Embaixo, quem usa mostra a lista do dia escolhido.
 */
export function WeekStrip({
  selected,
  count,
  onPick,
  label,
}: {
  selected: Date;
  /** Quantos itens o dia tem (0 some). */
  count(day: Date): number;
  onPick(day: Date): void;
  /** Nome do que se conta, para o leitor de tela ("reservas", "compromissos"). */
  label: string;
}) {
  const start = weekStart(selected);
  const today = startOfDay(new Date());
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  return (
    <div className="ag-strip" role="group" aria-label="Semana">
      <button
        type="button"
        className="ag-strip__nav"
        aria-label="Semana anterior"
        onClick={() => onPick(addDays(selected, -7))}
      >
        <ChevronLeft size={18} aria-hidden />
      </button>
      {days.map((d) => {
        const n = count(d);
        const on = sameDay(d, selected);
        return (
          <button
            key={d.toISOString()}
            type="button"
            className="ag-strip__day"
            aria-pressed={on}
            data-today={sameDay(d, today) || undefined}
            aria-label={`${d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric' })}: ${n} ${label}`}
            onClick={() => onPick(d)}
          >
            <span className="ag-strip__wd">{WEEKDAYS_SHORT[d.getDay()]}</span>
            <strong className="ag-strip__n">{d.getDate()}</strong>
            <span className="ag-strip__count">{n > 0 ? n : ''}</span>
          </button>
        );
      })}
      <button
        type="button"
        className="ag-strip__nav"
        aria-label="Próxima semana"
        onClick={() => onPick(addDays(selected, 7))}
      >
        <ChevronRight size={18} aria-hidden />
      </button>
    </div>
  );
}
