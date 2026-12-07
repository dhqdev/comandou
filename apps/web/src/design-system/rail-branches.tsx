/**
 * Galhos dos subitens do menu lateral aberto (0.348, pedido do dono), no jeito do BranchedMenu do
 * React Bits (https://reactbits.dev, de David Haz; licença MIT + Commons Clause: pode ser usado
 * dentro do Comandou, não pode ser revendido como componente). Um tronco sai do ícone do grupo e
 * cada subitem ganha um galho com a curva; o do item aberto é um traço na cor da marca que corre
 * do topo do tronco até ele (`stroke-dashoffset`, só traço). Abrir o grupo desenha o traço; trocar
 * de tela recolhe o antigo e desenha o novo. Sem a biblioteca de ícones do original e sem o
 * dobrar próprio: o grupo já abre e fecha pelo `.cm-rail__subwrap`.
 *
 * As linhas leem a posição real de cada subitem (a altura muda com a tela baixa e o aperto do
 * `rail-fit.ts`), por isso o desenho é medido, não calculado de uma altura fixa.
 */
import { useLayoutEffect, useState, type ReactNode } from 'react';

/** Onde fica o tronco (px, dentro do `.cm-rail__sub`): na linha do meio do ícone do grupo. */
const TRUNK = 1;
/** Fim do galho, logo antes da pílula do subitem. */
const END = 15;
const RADIUS = 8;

export function RailBranches({
  host,
  active,
  show,
}: {
  /** O `.cm-rail__sub` (chega depois da 1ª pintura: o efeito do filho roda antes da ref do pai). */
  host: HTMLDivElement | null;
  /** Posição do subitem aberto (-1 = nenhum). */
  active: number;
  /** Grupo aberto: sem ele, o traço volta para o topo e redesenha ao abrir. */
  show: boolean;
}) {
  const [rows, setRows] = useState<number[]>([]);
  const [height, setHeight] = useState(0);

  useLayoutEffect(() => {
    const el = host;
    if (!el) return;
    const read = () => {
      const items = [...el.querySelectorAll<HTMLElement>(':scope > .cm-rail__subitem')];
      const next = items.map((it) => Math.round(it.offsetTop + it.offsetHeight / 2));
      setRows((prev) =>
        prev.length === next.length && prev.every((v, i) => v === next[i]) ? prev : next,
      );
      setHeight(el.offsetHeight);
    };
    read();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read);
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [host]);

  if (!rows.length) return null;
  const r = Math.min(RADIUS, (rows[0] ?? 16) / 2);
  const branch = (y: number) => `M ${TRUNK} ${y - r} A ${r} ${r} 0 0 0 ${TRUNK + r} ${y} H ${END}`;
  const reach = (y: number) =>
    `M ${TRUNK} 0 V ${y - r} A ${r} ${r} 0 0 0 ${TRUNK + r} ${y} H ${END}`;
  const length = (y: number) => y - r + (Math.PI * r) / 2 + (END - TRUNK - r);
  const last = rows[rows.length - 1];

  return (
    <svg
      className="cm-rail__branches"
      width={END + 2}
      height={height}
      aria-hidden="true"
      focusable="false"
    >
      <path className="cm-rail__branch" d={`M ${TRUNK} 0 V ${last - r}`} />
      {rows.map((y, i) => (
        <path key={`b${i}`} className="cm-rail__branch" d={branch(y)} />
      ))}
      {rows.map((y, i) => {
        const len = length(y);
        return (
          <path
            key={`r${i}`}
            className="cm-rail__reach"
            d={reach(y)}
            style={{
              strokeDasharray: len,
              strokeDashoffset: show && i === active ? 0 : len,
            }}
          />
        );
      })}
    </svg>
  );
}

/** O `.cm-rail__sub` do grupo com os galhos dentro. */
export function RailSub({
  label,
  active,
  show,
  children,
}: {
  label: string;
  active: number;
  show: boolean;
  children: ReactNode;
}) {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  return (
    <div ref={setHost} className="cm-rail__sub" role="group" aria-label={label}>
      <RailBranches host={host} active={active} show={show} />
      {children}
    </div>
  );
}
