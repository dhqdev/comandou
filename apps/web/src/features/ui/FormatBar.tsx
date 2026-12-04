import {
  Bold,
  Code,
  Italic,
  List,
  ListOrdered,
  Strikethrough,
  TextQuote,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { applyFormat, type FormatKind } from './format-text';
import './format-bar.css';

/**
 * Barra de formatação ao selecionar texto, igual à do WhatsApp (0.326): B, I, riscado, código,
 * lista numerada, lista e citação. Aparece em cima do campo de mensagem (textarea com
 * `data-format="wa"`) quando há texto selecionado: WhatsApp conectado, conversas com o cliente,
 * chat e mural da equipe. Um único componente para o app inteiro (`installFormatBar`).
 */
const TOOLS: { kind: FormatKind; label: string; Icon: LucideIcon }[] = [
  { kind: 'bold', label: 'Negrito', Icon: Bold },
  { kind: 'italic', label: 'Itálico', Icon: Italic },
  { kind: 'strike', label: 'Riscado', Icon: Strikethrough },
  { kind: 'mono', label: 'Código', Icon: Code },
  { kind: 'numbered', label: 'Lista numerada', Icon: ListOrdered },
  { kind: 'bullet', label: 'Lista', Icon: List },
  { kind: 'quote', label: 'Citação', Icon: TextQuote },
];

/** Campo com formatação e texto selecionado (ou null). */
function selectedField(): HTMLTextAreaElement | null {
  const el = document.activeElement;
  if (!(el instanceof HTMLTextAreaElement) || el.dataset.format !== 'wa') return null;
  if (el.disabled || el.readOnly) return null;
  return el.selectionEnd > el.selectionStart ? el : null;
}

const GAP = 8;

function FormatBar() {
  const [field, setField] = useState<HTMLTextAreaElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const bar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let raf = 0;
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setField(selectedField()));
    };
    document.addEventListener('selectionchange', update);
    document.addEventListener('select', update, true);
    document.addEventListener('focusout', update, true);
    document.addEventListener('keyup', update, true);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('selectionchange', update);
      document.removeEventListener('select', update, true);
      document.removeEventListener('focusout', update, true);
      document.removeEventListener('keyup', update, true);
    };
  }, []);

  // Em cima do campo (embaixo, se não couber), centrada nele e dentro da tela.
  useEffect(() => {
    if (!field) return setPos(null);
    const place = () => {
      const r = field.getBoundingClientRect();
      const w = bar.current?.offsetWidth ?? 300;
      const h = bar.current?.offsetHeight ?? 44;
      const vv = window.visualViewport;
      const vTop = vv?.offsetTop ?? 0;
      const vW = vv?.width ?? window.innerWidth;
      let top = r.top - h - GAP;
      if (top < vTop + GAP) top = r.bottom + GAP;
      const left = Math.min(Math.max(GAP, r.left + r.width / 2 - w / 2), vW - w - GAP);
      setPos({ top, left });
    };
    place();
    const raf = requestAnimationFrame(place);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    window.visualViewport?.addEventListener('resize', place);
    window.visualViewport?.addEventListener('scroll', place);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('scroll', place);
    };
  }, [field]);

  if (!field) return null;
  return (
    <div
      ref={bar}
      className="fmt-bar"
      role="toolbar"
      aria-label="Formatar texto"
      style={pos ? { top: pos.top, left: pos.left } : { visibility: 'hidden' }}
      // Tocar na barra não tira o foco (nem a seleção) do campo.
      onPointerDown={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
    >
      {TOOLS.map(({ kind, label, Icon }) => (
        <button
          key={kind}
          type="button"
          className="fmt-bar__btn"
          aria-label={label}
          title={label}
          onClick={() => {
            applyFormat(field, kind);
            setField(selectedField());
          }}
        >
          <Icon size={18} strokeWidth={kind === 'bold' ? 2.75 : 2} aria-hidden />
        </button>
      ))}
    </div>
  );
}

let installed = false;

/** Liga a barra no app inteiro (uma vez, em main.tsx). */
export function installFormatBar() {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  const host = document.createElement('div');
  host.className = 'fmt-bar-host';
  document.body.appendChild(host);
  createRoot(host).render(<FormatBar />);
}
