import { BIRTHDAY_MONTHS } from '@comandou/shared';
import { Cake, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { haptic } from '../../lib/haptics';
import type { BirthdayForm } from '../../lib/birthday';
import './birthday-picker.css';

/**
 * Aniversário em uma janela que desce do topo (0.319, pedido do David: "quando a gente clicar na
 * parte de aniversário, ao invés de aparecer um modal assim [a roleta do iPhone], faça um modal que
 * vá de cima pra baixo para o PWA").
 *
 * O campo vira um botão com a data escrita. Tocar abre a folha: os meses em blocos, os dias do mês
 * escolhido e o ano (opcional). Arrastar a folha para cima, tocar fora ou em "Pronto" fecha.
 */

const EASE = 'cubic-bezier(.32, .72, 0, 1)';
const reduced = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Quantos dias tem o mês (fevereiro com 29 quando o ano não foi dito). */
export function daysInMonth(month: number, year?: number | null) {
  if (!month) return 31;
  return new Date(year || 2000, month, 0).getDate();
}

/** "12 de março de 1990", "12 de março" ou "" sem data. */
export function birthdayLabel(v: BirthdayForm) {
  const d = Number(v.day);
  const m = Number(v.month);
  if (!d || !m) return '';
  const month = BIRTHDAY_MONTHS[m - 1]?.toLowerCase() ?? '';
  return `${d} de ${month}${v.year ? ` de ${v.year}` : ''}`;
}

export function BirthdayPicker({
  value,
  onChange,
  withYear = true,
  className,
  placeholder = 'Escolher a data',
}: {
  value: BirthdayForm;
  onChange: (v: BirthdayForm) => void;
  withYear?: boolean;
  className?: string;
  placeholder?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const closing = useRef(false);
  const label = birthdayLabel(value);
  const month = Number(value.month) || 0;
  const day = Number(value.day) || 0;
  const days = daysInMonth(month, Number(value.year) || null);

  useEffect(() => {
    const d = ref.current;
    if (!d || !open || d.open) return;
    d.showModal();
    closing.current = false;
    if (reduced() || typeof panel.current?.animate !== 'function') return;
    panel.current.animate([{ transform: 'translateY(-104%)' }, { transform: 'translateY(0)' }], {
      duration: 380,
      easing: EASE,
    });
    d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, pseudoElement: '::backdrop' });
  }, [open]);

  function close() {
    const d = ref.current;
    if (!d?.open || closing.current) return;
    closing.current = true;
    const done = () => {
      d.close();
      setOpen(false);
    };
    const p = panel.current;
    if (reduced() || typeof p?.animate !== 'function') return done();
    const from = getComputedStyle(p).transform;
    p.style.transform = '';
    const a = p.animate(
      [{ transform: from === 'none' ? 'translateY(0)' : from }, { transform: 'translateY(-104%)' }],
      { duration: 240, easing: 'cubic-bezier(.4, 0, 1, 1)', fill: 'forwards' },
    );
    d.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 240,
      pseudoElement: '::backdrop',
      fill: 'forwards',
    });
    a.onfinish = () => {
      done();
      a.cancel();
    };
  }

  // Arrastar a folha para cima fecha.
  const drag = useRef<{ y: number; id: number } | null>(null);
  function onDown(e: React.PointerEvent) {
    if ((e.target as Element).closest('button, input')) return;
    drag.current = { y: e.clientY, id: e.pointerId };
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
  }
  function onMove(e: React.PointerEvent) {
    if (!drag.current || !panel.current) return;
    const dy = Math.min(0, e.clientY - drag.current.y);
    panel.current.style.transform = `translateY(${dy}px)`;
  }
  function onUp(e: React.PointerEvent) {
    if (!drag.current || !panel.current) return;
    const dy = e.clientY - drag.current.y;
    drag.current = null;
    if (dy < -60) return close();
    panel.current.animate(
      [{ transform: panel.current.style.transform || 'none' }, { transform: 'translateY(0)' }],
      { duration: 220, easing: EASE },
    );
    panel.current.style.transform = '';
  }

  const set = (p: Partial<BirthdayForm>) => {
    const next = { ...value, ...p };
    // Trocar para um mês menor não deixa o dia 31 de fevereiro.
    const max = daysInMonth(Number(next.month) || 0, Number(next.year) || null);
    if (Number(next.day) > max) next.day = String(max);
    onChange(next);
  };

  return (
    <>
      <button
        type="button"
        className={`bd-trigger${label ? '' : ' bd-trigger--empty'}${className ? ` ${className}` : ''}`}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        {label || placeholder}
      </button>
      {open && (
        <dialog
          ref={ref}
          className="bd-sheet"
          aria-label="Aniversário"
          onCancel={(e) => {
            e.preventDefault();
            close();
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) close();
          }}
        >
          <div
            ref={panel}
            className="bd-sheet__panel"
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
          >
            <header className="bd-sheet__head">
              <span className="bd-sheet__icon" aria-hidden>
                <Cake size={18} />
              </span>
              <div className="bd-sheet__title">
                <strong>Aniversário</strong>
                <span>{label || 'Escolha o mês e o dia'}</span>
              </div>
              <button type="button" className="bd-sheet__x" aria-label="Fechar" onClick={close}>
                <X size={20} />
              </button>
            </header>

            <div className="bd-sheet__months" role="radiogroup" aria-label="Mês">
              {BIRTHDAY_MONTHS.map((m, i) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={month === i + 1}
                  aria-label={m}
                  onClick={() => {
                    haptic('select');
                    set({ month: String(i + 1) });
                  }}
                >
                  {m.slice(0, 3)}
                </button>
              ))}
            </div>

            <div
              className="bd-sheet__days"
              role="radiogroup"
              aria-label="Dia"
              data-off={month ? undefined : ''}
            >
              {Array.from({ length: days }, (_, i) => i + 1).map((d) => (
                <button
                  key={d}
                  type="button"
                  role="radio"
                  aria-checked={day === d}
                  onClick={() => {
                    haptic('select');
                    set({ day: String(d) });
                  }}
                >
                  {d}
                </button>
              ))}
            </div>

            <div className="bd-sheet__foot">
              {withYear && (
                <label className="bd-sheet__year">
                  <span>Ano</span>
                  <input
                    inputMode="numeric"
                    maxLength={4}
                    placeholder="opcional"
                    aria-label="Ano"
                    autoComplete="bday-year"
                    value={value.year}
                    onChange={(e) => set({ year: e.target.value.replace(/\D/g, '') })}
                  />
                </label>
              )}
              {label && (
                <button
                  type="button"
                  className="bd-sheet__clear"
                  onClick={() => {
                    haptic('warning');
                    onChange({ day: '', month: '', year: '' });
                  }}
                >
                  Limpar
                </button>
              )}
              <button
                type="button"
                className="bd-sheet__ok"
                onClick={() => {
                  haptic(day && month ? 'success' : 'tap');
                  close();
                }}
              >
                Pronto
              </button>
            </div>
            <span className="bd-sheet__grip" aria-hidden />
          </div>
        </dialog>
      )}
    </>
  );
}
