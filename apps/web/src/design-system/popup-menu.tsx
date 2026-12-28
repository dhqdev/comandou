import { ReactNode, RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface PopupMenuItem<K extends string = string> {
  key: K;
  icon: ReactNode;
  text: string;
  /** Dinheiro (receber, fechar): fica num grupo próprio no fim, em verde. */
  pay?: boolean;
}

/**
 * Menu pequeno preso a um botão (três pontinhos, "Mais"): abre ao lado dele, fecha no toque fora e
 * no Esc, e anda com as setas. Passe `head` para um cabeçalho curto em cima das ações.
 */
export function PopupMenu<K extends string>({
  anchor,
  label,
  head,
  items,
  onPick,
  onClose,
}: {
  anchor: RefObject<HTMLButtonElement | null>;
  label: string;
  head?: ReactNode;
  items: readonly (PopupMenuItem<K> | false)[];
  onPick(k: K): void;
  onClose(): void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const list = items.filter((i): i is PopupMenuItem<K> => !!i);
  const groups = [list.filter((i) => !i.pay), list.filter((i) => i.pay)].filter((g) => g.length);

  // A tela rola e corta o que passa da borda: o menu mora no <body>, preso ao botão.
  useLayoutEffect(() => {
    const place = () => {
      const a = anchor.current?.getBoundingClientRect();
      const b = box.current;
      if (!a || !b) return;
      const w = b.offsetWidth;
      const h = b.offsetHeight;
      let top = a.bottom + 6;
      if (top + h > window.innerHeight - 8) top = Math.max(8, a.top - h - 6);
      const left = Math.min(Math.max(8, a.right - w), window.innerWidth - w - 8);
      setPos({ top: Math.round(top), left: Math.round(left) });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [anchor]);

  // Só depois de posicionado: antes disso o menu está escondido e não recebe o foco.
  const placed = !!pos;
  useEffect(() => {
    if (!placed) return;
    box.current
      ?.querySelector<HTMLButtonElement>('[role="menuitem"]')
      ?.focus({ preventScroll: true });
  }, [placed]);

  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (box.current?.contains(t) || anchor.current?.contains(t)) return;
      onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        anchor.current?.focus();
        return;
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const all = [
        ...(box.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []),
      ];
      if (!all.length) return;
      e.preventDefault();
      const i = all.indexOf(document.activeElement as HTMLButtonElement);
      const next = e.key === 'ArrowDown' ? (i + 1) % all.length : (i - 1 + all.length) % all.length;
      all[next].focus();
    };
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('keydown', key, true);
    };
  }, [anchor, onClose]);

  return createPortal(
    <div
      ref={box}
      className="cm-popmenu"
      role="menu"
      aria-label={label}
      data-placed={pos ? true : undefined}
      style={pos ? { top: pos.top, left: pos.left } : undefined}
    >
      {head && <div className="cm-popmenu__head">{head}</div>}
      {groups.map((g) => (
        <div className="cm-popmenu__group" key={g[0]!.key}>
          {g.map((i) => (
            <button
              key={i.key}
              type="button"
              role="menuitem"
              className="cm-popmenu__item"
              data-pay={i.pay || undefined}
              onClick={() => onPick(i.key)}
            >
              {i.icon}
              {i.text}
            </button>
          ))}
        </div>
      ))}
    </div>,
    document.body,
  );
}
