import type { ReactNode } from 'react';
import { PHONE_MQ, useMedia } from '../../design-system';

/** Celular (até 640px): as listas trocam a tabela pelas linhas compactas do `PhoneList`. */
export function usePhone(): boolean {
  return useMedia(PHONE_MQ);
}

/**
 * Lista do celular (0.344, pedido do David: "mesma coisa no formato de listas… só pro móbile"):
 * no lugar dos cartões "rótulo: valor" que a tabela virava, uma linha por registro (`ListRow`)
 * num quadro só, com linha fina entre elas, no jeito de Pedidos e Insumos. Tablet e computador
 * seguem com a tabela.
 */
export function PhoneList<T>({
  rows,
  label,
  children,
}: {
  rows: readonly T[];
  /** Nome da lista para o leitor de tela (ex.: "Fichas técnicas"). */
  label: string;
  children: (row: T, index: number) => ReactNode;
}) {
  return (
    <div className="lv-phone" aria-label={label} role="region">
      <div className="cm-list">{rows.map(children)}</div>
    </div>
  );
}

/** Lado direito da linha: o número principal em cima e um texto curto embaixo. */
export function PhoneSide({
  value,
  note,
  tone,
}: {
  value?: ReactNode;
  note?: ReactNode;
  tone?: 'danger' | 'success' | 'warning';
}) {
  return (
    <>
      {value !== undefined && value !== null && (
        <span className="lv-phone__v cm-money" data-tone={tone}>
          {value}
        </span>
      )}
      {note && <span className="lv-phone__n">{note}</span>}
    </>
  );
}
