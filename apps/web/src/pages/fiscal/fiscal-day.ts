import type { FiscalDocument } from '../../lib/types';

/**
 * Regras puras do Fiscal no celular e no tablet (redesenho de 30/11): o dia em três números e o
 * que precisa de você. Sem tela aqui (testado em fiscal-day.test.ts).
 */

export const sameDay = (iso: string, now = new Date()) => {
  const d = new Date(iso);
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
};

/** "20:40" hoje, "30/11 20:40" nos outros dias. */
export function whenShort(iso: string, now = new Date()) {
  const d = new Date(iso);
  const hm = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return sameDay(iso, now)
    ? hm
    : `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${hm}`;
}

const pendingContingency = (d: FiscalDocument) =>
  d.status === 'authorized' && !!d.contingency && !d.contingencySettledAt;

/** O dia em três números: emitidas hoje, quanto somam e quantas esperam a SEFAZ (contingência). */
export function fiscalDay(docs: FiscalDocument[], now = new Date()) {
  const today = docs.filter(
    (d) => d.status === 'authorized' && d.authorizedAt && sameDay(d.authorizedAt, now),
  );
  return {
    count: today.length,
    total: today.reduce((s, d) => s + Number(d.total), 0).toFixed(2),
    contingency: docs.filter(pendingContingency).length,
  };
}

export interface FiscalNeed {
  key: string;
  doc: FiscalDocument;
  kind: 'fix' | 'contingency';
  title: string;
  sub?: string;
  /** O nome do botão que resolve. */
  label: string;
}

/**
 * O que precisa de você: nota recusada ou com erro (Corrigir) e nota emitida em contingência que
 * a SEFAZ ainda não recebeu (Ver), da mais nova para a mais velha, no máximo 5.
 */
export function fiscalNeeds(docs: FiscalDocument[], label: string): FiscalNeed[] {
  const out: FiscalNeed[] = [];
  const newest = [...docs].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  for (const d of newest) {
    const name = `${label} ${d.number ?? 'sem número'} · #${d.orderNumber}`;
    if (d.status === 'rejected' || d.status === 'error')
      out.push({
        key: d.id,
        doc: d,
        kind: 'fix',
        title: `${name} ${d.status === 'rejected' ? 'recusada' : 'com erro'}`,
        sub: d.issues[0]?.title ?? d.sefazMessage ?? d.lastError ?? undefined,
        label: 'Corrigir',
      });
    else if (pendingContingency(d))
      out.push({
        key: d.id,
        doc: d,
        kind: 'contingency',
        title: `${name} em contingência`,
        sub: 'A SEFAZ ainda não recebeu esta nota',
        label: 'Ver',
      });
    if (out.length === 5) break;
  }
  return out;
}
