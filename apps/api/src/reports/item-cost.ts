import type { Tx } from '../database/database.service';

/**
 * Custo estimado do que foi vendido, pela ficha técnica (produto + opções escolhidas) e pelo custo
 * médio de agora dos insumos. Item sem ficha custa zero (`has_recipe` falso: a tela avisa).
 *
 * Uma conta só para todos os relatórios, feita por conjunto: soma a ficha de cada produto e de cada
 * opção uma vez e junta com os itens do período. Antes a ficha era somada de novo para cada item
 * vendido, e um mês de Análise passava de 2 segundos.
 *
 * `from` e `to` são o período em SQL (ex.: `$1` e `$2`), nunca texto vindo de fora.
 */

/** Uma linha por item não cancelado do período: `id`, `order_id`, `cost`, `has_recipe`. */
export function itemCosts(from: string, to: string): string {
  const period = (o: string) => `${o}.created_at >= ${from} AND ${o}.created_at < ${to}`;
  return `(SELECT ci.id, ci.order_id, cp.product_id IS NOT NULL AS has_recipe,
             ci.quantity * (COALESCE(cp.cost, 0) + COALESCE(cx.cost, 0)) AS cost
        FROM orders co
        JOIN order_items ci ON ci.order_id = co.id AND ci.status <> 'cancelled'
        LEFT JOIN (SELECT pr.product_id, sum(pr.quantity * si.avg_cost) AS cost
                     FROM product_recipes pr JOIN stock_items si ON si.id = pr.stock_item_id
                    GROUP BY pr.product_id) cp ON cp.product_id = ci.product_id
        LEFT JOIN (SELECT oio.order_item_id, sum(k.cost) AS cost
                     FROM (SELECT orc.option_id, sum(orc.quantity * si.avg_cost) AS cost
                             FROM option_recipes orc JOIN stock_items si ON si.id = orc.stock_item_id
                            GROUP BY orc.option_id) k
                     JOIN order_item_options oio ON oio.option_id = k.option_id
                     JOIN order_items xi ON xi.id = oio.order_item_id
                     JOIN orders xo ON xo.id = xi.order_id
                    WHERE ${period('xo')}
                    GROUP BY oio.order_item_id) cx ON cx.order_item_id = ci.id
       WHERE ${period('co')})`;
}

/** Uma linha por pedido do período: `order_id` e `cost` (só dos itens não cancelados). */
export function orderCosts(from: string, to: string): string {
  return `(SELECT c.order_id, sum(c.cost) AS cost FROM ${itemCosts(from, to)} c GROUP BY c.order_id)`;
}

/**
 * Rode as consultas que usam `itemCosts`/`orderCosts` aqui dentro. Sem estatística das tabelas
 * (restaurante novo, muita venda desde o último ANALYZE) o Postgres acha que o período tem uma
 * linha e refaz a soma inteira para cada pedido: 30 dias passavam de 20 s. Sem "nested loop" ele
 * soma uma vez e junta por hash, com ou sem estatística.
 */
export async function withCosts<T>(tx: Tx, run: () => Promise<T>): Promise<T> {
  const nestloop = (v: 'on' | 'off') =>
    tx.$client.query("SELECT set_config('enable_nestloop', $1, true)", [v]);
  await nestloop('off');
  const result = await run();
  // Se `run` falhar, a transação é desfeita e o ajuste (local) some com ela.
  await nestloop('on');
  return result;
}
