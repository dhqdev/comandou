/**
 * Formatação do WhatsApp no texto selecionado (0.326): *negrito*, _itálico_, ~riscado~,
 * ```monoespaçado```, lista numerada, lista com marcador e citação. Quem lê a mensagem vê
 * formatado (WhatsApp, conversas do cliente e o chat da equipe usam o mesmo `WaText`).
 *
 * Funções puras (texto + seleção → texto novo + seleção nova): o botão da barra aplica no campo.
 */

export type FormatKind = 'bold' | 'italic' | 'strike' | 'mono' | 'numbered' | 'bullet' | 'quote';

export interface Edit {
  /** Pedaço do texto trocado [from, to) pelo `text`. */
  from: number;
  to: number;
  text: string;
  /** Seleção depois da troca. */
  selStart: number;
  selEnd: number;
}

const MARKS: Partial<Record<FormatKind, string>> = {
  bold: '*',
  italic: '_',
  strike: '~',
  mono: '```',
};

/** Pôr ou tirar a marca em volta da seleção (sem pegar os espaços das pontas). */
function wrap(v: string, a: number, b: number, mark: string): Edit | null {
  let s = a;
  let e = b;
  while (s < e && /\s/.test(v[s]!)) s++;
  while (e > s && /\s/.test(v[e - 1]!)) e--;
  if (s === e) return null;
  const sel = v.slice(s, e);
  const m = mark.length;
  // Marca por fora da seleção: tira.
  if (v.slice(s - m, s) === mark && v.slice(e, e + m) === mark)
    return { from: s - m, to: e + m, text: sel, selStart: s - m, selEnd: e - m };
  // Marca dentro da seleção: tira.
  if (sel.length > 2 * m && sel.startsWith(mark) && sel.endsWith(mark))
    return { from: s, to: e, text: sel.slice(m, -m), selStart: s, selEnd: e - 2 * m };
  // Negrito, itálico e riscado não atravessam linhas no WhatsApp: marca cada linha.
  const text =
    mark !== '```' && sel.includes('\n')
      ? sel
          .split('\n')
          .map((l) => {
            const t = l.trim();
            if (!t) return l;
            const lead = l.slice(0, l.indexOf(t));
            return `${lead}${mark}${t}${mark}${l.slice(lead.length + t.length)}`;
          })
          .join('\n')
      : `${mark}${sel}${mark}`;
  return {
    from: s,
    to: e,
    text,
    selStart: s,
    selEnd: s + text.length,
  };
}

const PREFIX: Record<'numbered' | 'bullet' | 'quote', RegExp> = {
  numbered: /^\d+\. /,
  bullet: /^[-*•] /,
  quote: /^> /,
};

/** Lista ou citação: vale para as linhas inteiras da seleção (tira se todas já têm). */
function lines(v: string, a: number, b: number, kind: 'numbered' | 'bullet' | 'quote'): Edit {
  const from = v.lastIndexOf('\n', a - 1) + 1;
  const endNl = v.indexOf('\n', b > a && v[b - 1] === '\n' ? b - 1 : b);
  const to = endNl < 0 ? v.length : endNl;
  const rows = v.slice(from, to).split('\n');
  const re = PREFIX[kind];
  const filled = rows.filter((r) => r.trim());
  const all = filled.length > 0 && filled.every((r) => re.test(r));
  let n = 0;
  const text = rows
    .map((r) => {
      if (!r.trim()) return r;
      if (all) return r.replace(re, '');
      // Troca outro tipo de lista pelo escolhido (marcador vira número, etc.).
      const bare = r
        .replace(PREFIX.numbered, '')
        .replace(PREFIX.bullet, '')
        .replace(PREFIX.quote, '');
      n += 1;
      return `${kind === 'numbered' ? `${n}. ` : kind === 'bullet' ? '- ' : '> '}${bare}`;
    })
    .join('\n');
  return { from, to, text, selStart: from, selEnd: from + text.length };
}

export function formatEdit(value: string, a: number, b: number, kind: FormatKind): Edit | null {
  const mark = MARKS[kind];
  if (mark) return wrap(value, a, b, mark);
  return lines(value, a, b, kind as 'numbered' | 'bullet' | 'quote');
}

/** Aplica no campo com desfazer (Ctrl+Z) quando o navegador deixa; o React recebe o input. */
export function applyFormat(el: HTMLTextAreaElement, kind: FormatKind): boolean {
  const edit = formatEdit(el.value, el.selectionStart, el.selectionEnd, kind);
  if (!edit) return false;
  el.focus();
  el.setSelectionRange(edit.from, edit.to);
  let done = false;
  try {
    done = document.execCommand?.('insertText', false, edit.text) ?? false;
  } catch {
    done = false;
  }
  if (!done || el.value.slice(edit.from, edit.from + edit.text.length) !== edit.text) {
    el.setRangeText(edit.text, edit.from, edit.to);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
  el.setSelectionRange(edit.selStart, edit.selEnd);
  return true;
}
