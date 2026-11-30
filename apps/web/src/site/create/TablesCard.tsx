import { Minus, Plus } from 'lucide-react';

/**
 * Mesas do salão na conversa de criar (0.286, pedido do David: "quando a gente seleciona que tem
 * mesa, quero que dê pra colocar a quantidade e algumas configurações das mesas"). Quantas mesas,
 * lugares em cada uma, a taxa de serviço e quem leva o pedido. No primeiro acesso o sistema cria
 * as mesas 1 a N e aplica o resto (OnboardingChat › createTables).
 */
export interface TableSetup {
  count: number;
  seats: number;
  /** Taxa de serviço em % (0 = sem taxa). */
  serviceFee: number;
  /** O cliente busca o pedido no balcão quando fica pronto. */
  selfPickup: boolean;
}

export const TABLES_DEFAULT: TableSetup = {
  count: 10,
  seats: 4,
  serviceFee: 10,
  selfPickup: false,
};
export const TABLES_MAX = 200;

const COUNTS = [5, 10, 15, 20, 30];
const SEATS = [2, 4, 6];
const FEES = [0, 10, 12];
/** Mesas desenhadas na mini planta (o resto vira "+ N"). */
const DRAWN = 24;

/** Cadeiras em volta da mesa desenhada: em cima e embaixo e, com 4 ou mais, dos lados. */
function chairs(seats: number): string[] {
  if (seats <= 2) return ['t', 'b'];
  if (seats <= 4) return ['t', 'b', 'l', 'r'];
  return ['t1', 't2', 'b1', 'b2', 'l', 'r'];
}

export function tablesLine(t: TableSetup) {
  return [
    `${t.count} ${t.count === 1 ? 'mesa' : 'mesas'} de ${t.seats} lugares`,
    t.serviceFee ? `taxa de ${t.serviceFee}%` : 'sem taxa de serviço',
    t.selfPickup ? 'cliente busca no balcão' : 'garçom leva à mesa',
  ].join(', ');
}

export function TablesCard({
  value,
  onChange,
}: {
  value: TableSetup;
  onChange(v: TableSetup): void;
}) {
  const set = (patch: Partial<TableSetup>) => onChange({ ...value, ...patch });
  const count = (n: number) => set({ count: Math.max(1, Math.min(TABLES_MAX, n)) });
  const drawn = Math.min(value.count, DRAWN);
  return (
    <div className="stc-tables">
      <div className="stc-tables__plan" aria-hidden>
        {Array.from({ length: drawn }, (_, i) => (
          <span
            key={i}
            className="stc-tables__t"
            data-seats={value.seats}
            style={{ animationDelay: `${Math.min(i, 16) * 22}ms` }}
          >
            {chairs(value.seats).map((side, k) => (
              <i key={k} data-side={side} />
            ))}
            <b>{i + 1}</b>
          </span>
        ))}
        {value.count > DRAWN && <span className="stc-tables__more">+{value.count - DRAWN}</span>}
      </div>

      <div className="stc-tables__row">
        <span className="stc-tables__label">Quantas mesas</span>
        <div className="stc-step" role="group" aria-label="Quantidade de mesas">
          <button
            type="button"
            aria-label="Menos uma mesa"
            disabled={value.count <= 1}
            onClick={() => count(value.count - 1)}
          >
            <Minus size={16} aria-hidden />
          </button>
          <input
            aria-label="Quantidade de mesas"
            inputMode="numeric"
            value={value.count}
            onChange={(e) => count(Number(e.target.value.replace(/\D/g, '')) || 1)}
          />
          <button
            type="button"
            aria-label="Mais uma mesa"
            disabled={value.count >= TABLES_MAX}
            onClick={() => count(value.count + 1)}
          >
            <Plus size={16} aria-hidden />
          </button>
        </div>
      </div>
      <div className="stc-tables__chips">
        {COUNTS.map((n) => (
          <button
            key={n}
            type="button"
            className="onb-chip"
            aria-pressed={value.count === n}
            onClick={() => count(n)}
          >
            {n}
          </button>
        ))}
      </div>

      <div className="stc-tables__row">
        <span className="stc-tables__label">Lugares por mesa</span>
        <div className="stc-tables__chips">
          {SEATS.map((n) => (
            <button
              key={n}
              type="button"
              className="onb-chip"
              aria-pressed={value.seats === n}
              onClick={() => set({ seats: n })}
            >
              {n} lugares
            </button>
          ))}
        </div>
      </div>

      <div className="stc-tables__row">
        <span className="stc-tables__label">Taxa de serviço</span>
        <div className="stc-tables__chips">
          {FEES.map((n) => (
            <button
              key={n}
              type="button"
              className="onb-chip"
              aria-pressed={value.serviceFee === n}
              onClick={() => set({ serviceFee: n })}
            >
              {n ? `${n}%` : 'Sem taxa'}
            </button>
          ))}
        </div>
      </div>

      <div className="stc-tables__row">
        <span className="stc-tables__label">Quando o pedido fica pronto</span>
        <div className="stc-tables__chips">
          <button
            type="button"
            className="onb-chip"
            aria-pressed={!value.selfPickup}
            onClick={() => set({ selfPickup: false })}
          >
            O garçom leva à mesa
          </button>
          <button
            type="button"
            className="onb-chip"
            aria-pressed={value.selfPickup}
            onClick={() => set({ selfPickup: true })}
          >
            O cliente busca no balcão
          </button>
        </div>
      </div>
      <p className="stc-tables__hint">
        Cada mesa ganha o QR Code para o cliente pedir pelo celular. Depois dá para mudar tudo em
        Salão › Mesas.
      </p>
    </div>
  );
}
