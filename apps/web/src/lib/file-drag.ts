import { RefObject, useEffect, useRef, useState } from 'react';

/**
 * Arrastar arquivo para uma área (0.364.1): o aviso "Solte aqui" acende e **sempre** apaga.
 *
 * O jeito antigo (apagar no `dragleave` só quando o alvo era a própria área) ficava preso: cada
 * filho dispara a sua saída, e soltar fora, desistir com Esc ou sair pela janela não avisava a
 * área. Aqui:
 * - conta as entradas e saídas (cada filho dispara as suas) para saber quando o arquivo saiu;
 * - apaga no `drop` e no `dragend` da janela inteira, mesmo soltando fora da área;
 * - apaga sozinho se nada de `dragover` chegar em `DRAG_IDLE_MS` (o navegador manda um a cada
 *   fração de segundo enquanto o arquivo está em cima; parou de mandar = o arrasto acabou);
 * - apaga quando a aba some.
 * Só reage a arquivo: texto ou link arrastado de dentro da página segue normal.
 */
export const DRAG_IDLE_MS = 900;

export const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');

export interface FileDragOptions {
  /** Muda quando o arquivo entra ou sai da área. */
  onChange: (over: boolean) => void;
  /** Soltou na área. */
  onDrop?: (e: DragEvent) => void;
  /** Recusa este arrasto (ex.: campo desligado). Sem ele, todo arquivo vale. */
  accept?: (e: DragEvent) => boolean;
}

export function watchFileDrag(area: HTMLElement | Window, opts: FileDragOptions): () => void {
  const win: Window = 'ownerDocument' in area ? (area.ownerDocument.defaultView ?? window) : area;
  let depth = 0;
  let over = false;
  let idle: ReturnType<typeof setTimeout> | undefined;
  const set = (v: boolean) => {
    if (v === over) return;
    over = v;
    opts.onChange(v);
  };
  const reset = () => {
    depth = 0;
    if (idle) clearTimeout(idle);
    idle = undefined;
    set(false);
  };
  const bump = () => {
    if (idle) clearTimeout(idle);
    idle = setTimeout(reset, DRAG_IDLE_MS);
  };
  const ok = (e: DragEvent) => hasFiles(e) && (opts.accept ? opts.accept(e) : true);

  const enter = (e: Event) => {
    const d = e as DragEvent;
    if (!ok(d)) return;
    d.preventDefault();
    depth += 1;
    set(true);
    bump();
  };
  const dragover = (e: Event) => {
    const d = e as DragEvent;
    if (!ok(d)) return;
    d.preventDefault();
    if (d.dataTransfer) d.dataTransfer.dropEffect = 'copy';
    set(true);
    bump();
  };
  const leave = (e: Event) => {
    if (!hasFiles(e as DragEvent)) return;
    depth = Math.max(0, depth - 1);
    if (!depth) reset();
  };
  const drop = (e: Event) => {
    const d = e as DragEvent;
    if (!hasFiles(d)) return;
    const mine = ok(d);
    reset();
    if (!mine) return;
    d.preventDefault();
    opts.onDrop?.(d);
  };
  // Soltou fora da área, desistiu ou o arrasto terminou: na janela inteira, antes de tudo.
  const anywhere = () => reset();
  const hidden = () => document.visibilityState === 'hidden' && reset();
  // Saiu pela borda da janela: sem elemento de destino e o ponto fora da tela (alguns navegadores
  // mandam a troca de um filho para outro sem `relatedTarget`, então só isso não basta).
  const winLeave = (e: Event) => {
    const d = e as DragEvent;
    if (d.relatedTarget) return;
    const { clientX: x, clientY: y } = d;
    if (x <= 0 || y <= 0 || x >= win.innerWidth || y >= win.innerHeight) reset();
  };

  area.addEventListener('dragenter', enter);
  area.addEventListener('dragover', dragover);
  area.addEventListener('dragleave', leave);
  area.addEventListener('drop', drop);
  win.addEventListener('drop', anywhere, true);
  win.addEventListener('dragend', anywhere, true);
  document.addEventListener('visibilitychange', hidden);
  if (area !== win) win.addEventListener('dragleave', winLeave, true);
  return () => {
    area.removeEventListener('dragenter', enter);
    area.removeEventListener('dragover', dragover);
    area.removeEventListener('dragleave', leave);
    area.removeEventListener('drop', drop);
    win.removeEventListener('drop', anywhere, true);
    win.removeEventListener('dragend', anywhere, true);
    document.removeEventListener('visibilitychange', hidden);
    if (area !== win) win.removeEventListener('dragleave', winLeave, true);
    if (idle) clearTimeout(idle);
    if (over) opts.onChange(false);
  };
}

/**
 * `watchFileDrag` numa área da tela (`ref`) ou na janela inteira (`ref` = `'window'`).
 * Devolve se o arquivo está em cima agora. `on` = false desliga e apaga o aviso.
 */
export function useFileDrag(
  ref: RefObject<HTMLElement | null> | 'window',
  on: boolean,
  onDrop: (e: DragEvent) => void,
  accept?: (e: DragEvent) => boolean,
): boolean {
  const [over, setOver] = useState(false);
  const got = useRef({ onDrop, accept });
  got.current = { onDrop, accept };
  useEffect(() => {
    if (!on) {
      setOver(false);
      return;
    }
    const area = ref === 'window' ? window : ref.current;
    if (!area) return;
    return watchFileDrag(area, {
      onChange: setOver,
      onDrop: (e) => got.current.onDrop(e),
      accept: (e) => got.current.accept?.(e) ?? true,
    });
  }, [on, ref]);
  return over;
}
