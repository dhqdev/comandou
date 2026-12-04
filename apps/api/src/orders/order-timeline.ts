/**
 * Percurso do pedido (0.322, pedido do David: "no histórico todo o percurso do pedido"): o que o
 * registro (audit_log) guardou do pedido, dos pagamentos dele e da entrega, pronto para a tela.
 *
 * O registro tem ids internos e às vezes quem do Comandou agiu pelo acesso de suporte; para a
 * tela do restaurante vão só os campos que contam a história (valores, nomes, motivos) e um
 * `viaSupport` no lugar dos dados do suporte.
 */
export interface TimelineEntry {
  at: string;
  action: string;
  actor: string | null;
  /** Entregador da corrida (despacho). */
  courier?: string;
  viaSupport?: boolean;
  data: Record<string, unknown>;
}

/** Chave de id interno (orderId, sessionId, item…) ou do suporte: fica fora da tela. */
const HIDDEN = /(^id$|Id$|^item$|^fromTab$|^toTab$|^support$|^ip$)/;

function clean(v: unknown, depth = 0): unknown {
  if (Array.isArray(v)) return v.slice(0, 50).map((x) => clean(x, depth + 1));
  if (v && typeof v === 'object' && depth < 4) {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (HIDDEN.test(k) || x === undefined) continue;
      // Edição do pedido: `removed` guarda o id do item tirado; a tela só precisa saber que saiu.
      out[k] = k === 'removed' ? true : clean(x, depth + 1);
    }
    return out;
  }
  return v;
}

export function timelineEntry(row: {
  at: Date | string;
  action: string;
  actor: string | null;
  courier?: string | null;
  data: unknown;
}): TimelineEntry {
  const raw = (row.data && typeof row.data === 'object' ? row.data : {}) as Record<string, unknown>;
  const e: TimelineEntry = {
    at: row.at instanceof Date ? row.at.toISOString() : row.at,
    action: row.action,
    actor: row.actor ?? null,
    data: clean(raw) as Record<string, unknown>,
  };
  if (row.courier) e.courier = row.courier;
  if (raw.support) e.viaSupport = true;
  return e;
}
