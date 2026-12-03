import { BadgeCheck } from 'lucide-react';
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Link } from 'react-router';
import * as C from './api';
import { Avatar } from './parts';
import './people.css';

/**
 * Marcações com @ na comunidade (0.316, pedido do David: "deixe a pessoa pesquisar outras pessoas
 * dentro do cardápio e ver suas postagens... e marcar o arroba"). O texto mostra cada @fulano
 * como link para o perfil, e o campo de escrever sugere as pessoas enquanto a pessoa digita
 * depois do @. A API grava a marcação e o post aparece na aba Marcações de quem foi marcado.
 */

/** @fulano no texto: o que vem antes não pode ser letra, número, ponto, sublinhado ou @. */
const MENTION_RE = /(^|[^a-zA-Z0-9._@])@([a-zA-Z0-9._]{3,24})/g;

/** Texto com os @ virando links para o perfil. */
export function MentionText({ text }: { text: string }) {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(MENTION_RE)) {
    // Ponto no fim é pontuação da frase, não do @.
    const handle = m[2]!.replace(/\.+$/, '');
    if (handle.length < 3) continue;
    const start = m.index! + m[1]!.length;
    if (start > last) out.push(text.slice(last, start));
    out.push(
      <Link
        key={start}
        to={`/pedir/perfil/${handle.toLowerCase()}`}
        className="cy-at"
        onClick={(e) => e.stopPropagation()}
      >
        @{handle}
      </Link>,
    );
    last = start + 1 + handle.length;
  }
  if (!out.length) return <>{text}</>;
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}

/** O @ que está sendo digitado (texto até o cursor) e onde ele começa. */
export function typingMention(value: string, caret: number) {
  const m = /(^|\s)@([a-zA-Z0-9._]{0,24})$/.exec(value.slice(0, caret));
  if (!m) return null;
  return { query: m[2]!, start: caret - m[2]!.length - 1 };
}

/**
 * Sugestões do @ para um campo de texto: lista as pessoas enquanto a pessoa digita depois do @;
 * tocar (ou Enter) troca o @ digitado pelo @ completo. `place` diz se a lista abre acima do campo
 * (comentário, preso no pé da tela) ou abaixo (legenda do post).
 */
export function useMentionPicker(
  value: string,
  setValue: (v: string) => void,
  field: RefObject<HTMLTextAreaElement | null>,
  place: 'above' | 'below' = 'above',
) {
  const [at, setAt] = useState<{ query: string; start: number } | null>(null);
  const [people, setPeople] = useState<C.PersonResult[]>([]);
  const [active, setActive] = useState(0);
  const seq = useRef(0);

  const sync = useCallback(() => {
    const el = field.current;
    if (!el || document.activeElement !== el) return setAt(null);
    setAt(typingMention(el.value, el.selectionStart ?? el.value.length));
  }, [field]);

  // Texto mudou (digitou ou colou): confere se o cursor está num @.
  useEffect(() => {
    sync();
  }, [value, sync]);
  // Cursor andou sem mudar o texto (toque, setas).
  useEffect(() => {
    const on = () => sync();
    document.addEventListener('selectionchange', on);
    return () => document.removeEventListener('selectionchange', on);
  }, [sync]);

  const query = at?.query ?? null;
  useEffect(() => {
    if (query === null) {
      setPeople([]);
      return;
    }
    const n = ++seq.current;
    const t = window.setTimeout(
      () =>
        C.people(query).then(
          (list) => {
            if (n !== seq.current) return;
            setPeople(list.filter((p) => !p.mine).slice(0, 6));
            setActive(0);
          },
          () => n === seq.current && setPeople([]),
        ),
      query ? 160 : 0,
    );
    return () => window.clearTimeout(t);
  }, [query]);

  const pick = (p: C.PersonResult) => {
    const el = field.current;
    if (!el || !at) return;
    const caret = el.selectionStart ?? el.value.length;
    const before = value.slice(0, at.start);
    const after = value.slice(caret).replace(/^\S*/, '');
    const add = `@${p.handle} `;
    setValue(before + add + after.replace(/^\s/, ''));
    setAt(null);
    setPeople([]);
    const pos = before.length + add.length;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(pos, pos);
    });
  };

  const open = at !== null && people.length > 0;
  /** Setas escolhem, Enter ou Tab marcam, Esc fecha. Devolve true quando usou a tecla. */
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!open) return false;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const d = e.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => (i + d + people.length) % people.length);
      return true;
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      pick(people[active] ?? people[0]!);
      return true;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      setAt(null);
      return true;
    }
    return false;
  };

  const list = open ? (
    <div className="cy-atpick" data-place={place} role="listbox" aria-label="Marcar pessoa">
      {people.map((p, i) => (
        <button
          key={p.handle}
          type="button"
          role="option"
          aria-selected={i === active}
          className="cy-atpick__row"
          // Sem perder o foco do campo (o teclado do celular não fecha).
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => pick(p)}
        >
          <Avatar avatar={p.avatar} size={32} />
          <span className="cy-atpick__text">
            <strong>
              {p.name}
              {p.posts > 0 && <BadgeCheck size={13} aria-hidden className="cy-atpick__badge" />}
            </strong>
            <small>@{p.handle}</small>
          </span>
        </button>
      ))}
    </div>
  ) : null;
  // Acima do campo: preso a uma âncora de altura zero no topo do formulário, por cima da lista.
  const picker = list && place === 'above' ? <div className="cy-atanchor">{list}</div> : list;

  return { picker, onKeyDown };
}
