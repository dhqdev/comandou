import { assertKitchenDone } from './kitchen-guard';
import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { fromCents, paymentStatusFor, toCents } from '@comandou/shared';
import { AuditService } from '../audit/audit.service';
import {
  assertNoOrderOnlinePending,
  assertNoTabOnlinePending,
  CashService,
  changeFor,
  PaymentInput,
  pixPendingMessage,
  TAB_PIX_PENDING_MESSAGE,
} from '../cash/cash.service';
import type { Ctx } from '../common/context';
import { withIdempotency } from '../common/idempotency';
import { one, q } from '../common/sql';
import { DatabaseService, Tx } from '../database/database.service';
import {
  ON_ACCOUNT_SQL,
  ORDER_SELECT,
  OrderRow,
  OrdersService,
  serviceFeeCents,
} from '../orders/orders.service';
import { RealtimeService } from '../realtime/realtime.service';
import { completeSeatedForTab } from '../reservations/seated';

const TAB_SELECT = `
  SELECT tb.id, tb.number, tb.status, tb.customer_name AS "customerName", tb.table_id AS "tableId",
         dt.label AS "tableLabel", tb.opened_at AS "openedAt", tb.closed_at AS "closedAt",
         tb.bill_requested_at AS "billRequestedAt", tb.bill_split_parts AS "billSplitParts",
         (SELECT max(r.created_at) FROM tab_pix_receipts r
           WHERE r.tab_id = tb.id AND r.status = 'submitted') AS "pixReceiptAt",
         tb.service_fee_percent::text AS "serviceFeePercent",
         COALESCE(sum(o.surcharge) FILTER (WHERE o.status <> 'cancelled'), 0)::text AS "serviceFee",
         COALESCE(sum(o.total) FILTER (WHERE o.status <> 'cancelled'), 0)::text AS total,
         COALESCE(sum(o.paid_amount), 0)::text AS paid,
         COALESCE(sum(o.total - o.paid_amount)
           FILTER (WHERE o.status <> 'cancelled' AND NOT ${ON_ACCOUNT_SQL}), 0)::text AS balance,
         count(o.id) FILTER (WHERE o.status <> 'cancelled')::int AS "orderCount"
    FROM tabs tb
    LEFT JOIN dining_tables dt ON dt.id = tb.table_id
    LEFT JOIN orders o ON o.tab_id = tb.id`;

const awaitingMessage = (number: number, action: string) =>
  `O pedido #${number}, feito pelo cliente no celular, ainda espera aceite. Aceite ou recuse antes de ${action}.`;

/**
 * Comandas (atendimentos de mesa/balcão). Uma comanda agrupa pedidos até a conta ser fechada.
 * Divisão de conta: o cliente pode pagar a comanda em várias partes (por valor, ou escolhendo
 * pedidos específicos); cada parte vira pagamentos nos pedidos, do mais antigo ao mais novo.
 */
@Injectable()
export class TabsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly orders: OrdersService,
    private readonly cash: CashService,
    private readonly realtime: RealtimeService,
  ) {}

  list(ctx: Ctx, status: 'open' | 'closed' = 'open') {
    return this.db.withTenant(ctx, (tx) =>
      q(
        tx,
        `${TAB_SELECT} WHERE tb.status = $1 GROUP BY tb.id, dt.label ORDER BY tb.opened_at DESC LIMIT 200`,
        [status],
      ),
    );
  }

  /**
   * Histórico das mesas (0.323, pedido do David: "crie um histórico de cada mesa, qual cliente
   * ficou em cada mesa e quanto tempo até fechar a conta, quais os pedidos de cada mesa"): as
   * comandas já fechadas (ou canceladas), da mais nova para a mais antiga, com quem abriu e quem
   * fechou, os clientes, o tempo, o total, as formas de pagamento e os pedidos com os itens.
   */
  history(ctx: Ctx, f: { tableId?: string; days: number; limit: number }) {
    return this.db.withTenant(ctx, (tx) =>
      q(
        tx,
        `SELECT tb.id, tb.number, tb.status, tb.customer_name AS "customerName",
                tb.table_id AS "tableId", dt.label AS "tableLabel",
                tb.opened_at AS "openedAt", tb.closed_at AS "closedAt",
                uo.name AS "openedBy", uc.name AS "closedBy",
                COALESCE(x.total, 0)::text AS total, COALESCE(x.fee, 0)::text AS "serviceFee",
                COALESCE(x.n, 0)::int AS "orderCount",
                COALESCE(x.customers, '{}') AS customers,
                COALESCE(x.orders, '[]') AS orders,
                COALESCE(pm.methods, '{}') AS methods
           FROM tabs tb
           LEFT JOIN dining_tables dt ON dt.id = tb.table_id
           LEFT JOIN users uo ON uo.id = tb.opened_by
           LEFT JOIN users uc ON uc.id = tb.closed_by
           LEFT JOIN LATERAL (
             SELECT sum(o.total) FILTER (WHERE o.status <> 'cancelled') AS total,
                    sum(o.surcharge) FILTER (WHERE o.status <> 'cancelled') AS fee,
                    count(*) FILTER (WHERE o.status <> 'cancelled') AS n,
                    array_remove(array_agg(DISTINCT NULLIF(trim(o.customer_name), '')), NULL) AS customers,
                    json_agg(json_build_object(
                      'id', o.id, 'number', o.number, 'status', o.status,
                      'total', o.total::text, 'createdAt', o.created_at,
                      'by', (SELECT u.name FROM users u WHERE u.id = o.created_by),
                      'items', (SELECT string_agg(
                                  rtrim(rtrim(i.quantity::text, '0'), '.') || '× ' || i.name, ', '
                                  ORDER BY i.created_at, i.id)
                                  FROM order_items i
                                 WHERE i.order_id = o.id AND i.status <> 'cancelled'))
                      ORDER BY o.created_at, o.id) AS orders
               FROM orders o WHERE o.tab_id = tb.id) x ON true
           LEFT JOIN LATERAL (
             SELECT array_agg(DISTINCT p.method) AS methods
               FROM payments p JOIN orders o ON o.id = p.order_id
              WHERE o.tab_id = tb.id) pm ON true
          WHERE tb.status IN ('closed', 'cancelled')
            AND ($1::uuid IS NULL OR tb.table_id = $1)
            AND tb.opened_at >= now() - make_interval(days => $2)
          ORDER BY COALESCE(tb.closed_at, tb.opened_at) DESC, tb.id
          LIMIT $3`,
        [f.tableId ?? null, f.days, f.limit],
      ),
    );
  }

  async detail(tx: Tx, id: string) {
    const tab = await one<{ id: string; status: string }>(
      tx,
      `${TAB_SELECT} WHERE tb.id = $1 GROUP BY tb.id, dt.label`,
      [id],
    );
    if (!tab) return undefined;
    const orders = await q(tx, `${ORDER_SELECT} WHERE o.tab_id = $1 ORDER BY o.created_at, o.id`, [
      id,
    ]);
    return { ...tab, orders };
  }

  async get(ctx: Ctx, id: string) {
    const t = await this.db.withTenant(ctx, (tx) => this.detail(tx, id));
    if (!t) throw new NotFoundException('Comanda não encontrada');
    return t;
  }

  async open(ctx: Ctx, b: { tableId?: string; customerName?: string }) {
    const res = await this.db.withTenant(ctx, async (tx) => {
      if (b.tableId) {
        // Trava a mesa (como o primeiro pedido nela): quem chega junto vê a comanda já aberta.
        const table = await one(
          tx,
          `SELECT id FROM dining_tables WHERE id = $1 AND active FOR UPDATE`,
          [b.tableId],
        );
        if (!table) throw new NotFoundException('Mesa não encontrada');
        const busy = await one(tx, `SELECT id FROM tabs WHERE table_id = $1 AND status = 'open'`, [
          b.tableId,
        ]);
        if (busy) throw new ConflictException('Mesa já está ocupada');
      }
      const tab = await this.orders.openTab(tx, ctx, b);
      return this.detail(tx, tab.id);
    });
    this.realtime.publish(ctx.tenantId, { type: 'tab.changed', tabId: res!.id });
    return res;
  }

  private async lockTab(tx: Tx, id: string) {
    const tab = await one<{ id: string; status: string; table_id: string | null; number: number }>(
      tx,
      `SELECT id, status, table_id, number FROM tabs WHERE id = $1 FOR UPDATE`,
      [id],
    );
    if (!tab) throw new NotFoundException('Comanda não encontrada');
    return tab;
  }

  private lockOrders(tx: Tx, tabId: string) {
    return q<OrderRow & { created_at: string; pix_status: string | null; on_account: boolean }>(
      tx,
      `SELECT o.id, o.number, o.channel, o.status, o.total::text, o.subtotal::text, o.discount::text,
              o.surcharge::text, o.delivery_fee::text, o.paid_amount::text, o.payment_status,
              o.tab_id, o.version, o.pix_status, ${ON_ACCOUNT_SQL} AS on_account
         FROM orders o WHERE o.tab_id = $1 ORDER BY o.created_at, o.id FOR UPDATE`,
      [tabId],
    );
  }

  /**
   * Garçom marca (ou desmarca) que a mesa pediu a conta. O salão mostra a mesa "em pagamento"
   * e o caixa vê quem está esperando para pagar.
   */
  async requestBill(ctx: Ctx, id: string, requested: boolean, splitParts: number | null = null) {
    const res = await this.db.withTenant(ctx, async (tx) => {
      const tab = await this.lockTab(tx, id);
      if (tab.status !== 'open') throw new ConflictException('Comanda não está aberta');
      await q(
        tx,
        `UPDATE tabs SET bill_requested_at = CASE WHEN $2 THEN COALESCE(bill_requested_at, now()) END,
                bill_requested_by = CASE WHEN $2 THEN $3::uuid END,
                bill_split_parts = CASE WHEN $2 AND $4::int > 1 THEN $4::int END WHERE id = $1`,
        [id, requested, ctx.userId, splitParts],
      );
      await this.audit.record(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: requested ? 'tab.bill_requested' : 'tab.bill_request_cleared',
        entity: 'tab',
        entityId: id,
        ip: ctx.ip,
      });
      return this.detail(tx, id);
    });
    this.realtime.publish(ctx.tenantId, { type: 'tab.changed', tabId: id });
    return res;
  }

  /**
   * Liga, muda ou tira a taxa de serviço da comanda (o cliente pode recusar). Refaz o acréscimo
   * de cada pedido da comanda; pedido já pago acima do novo total precisa de estorno antes.
   */
  async setServiceFee(ctx: Ctx, id: string, percent: string | null) {
    const changed: string[] = [];
    const res = await this.db.withTenant(ctx, async (tx) => {
      const tab = await this.lockTab(tx, id);
      if (tab.status !== 'open') throw new ConflictException('Comanda não está aberta');
      const value = percent && toCents(percent) > 0 ? percent : null;
      // Pedido já encerrado (concluído e pago, fiado ou a receber) não muda mais de valor, e
      // retirada nunca tem taxa de serviço: só os pedidos ainda em aberto da mesa entram na conta.
      const orders = (await this.lockOrders(tx, id)).filter(
        (o) =>
          o.status !== 'cancelled' &&
          !(o.status === 'completed' && toCents(o.paid_amount) >= toCents(o.total)) &&
          o.channel !== 'pickup' &&
          !o.on_account,
      );
      for (const o of orders) {
        const base = toCents(o.subtotal) - toCents(o.discount);
        const surcharge = serviceFeeCents(base, value);
        if (surcharge === toCents(o.surcharge)) continue;
        await this.orders.assertNoLiveFiscalDocument(tx, o.id, 'mudar a taxa de serviço');
        const total = base + surcharge + toCents(o.delivery_fee);
        const paid = toCents(o.paid_amount);
        if (total < paid)
          throw new ConflictException(
            `Pedido #${o.number} já foi pago com a taxa: estorne a diferença antes de tirar a taxa`,
          );
        await q(
          tx,
          `UPDATE orders SET surcharge = $2, total = $3, payment_status = $4, version = version + 1 WHERE id = $1`,
          [o.id, fromCents(surcharge), fromCents(total), paymentStatusFor(total, paid)],
        );
        changed.push(o.id);
      }
      await q(tx, `UPDATE tabs SET service_fee_percent = $2 WHERE id = $1`, [id, value]);
      await this.audit.record(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: value ? 'tab.service_fee_set' : 'tab.service_fee_removed',
        entity: 'tab',
        entityId: id,
        data: { percent: value, orders: changed.length },
        ip: ctx.ip,
      });
      return this.detail(tx, id);
    });
    for (const oid of changed)
      this.realtime.publish(ctx.tenantId, { type: 'order.changed', orderId: oid });
    this.realtime.publish(ctx.tenantId, { type: 'tab.changed', tabId: id });
    return res;
  }

  /** Taxa de serviço padrão das comandas novas (0 = sem taxa). */
  async salonSettings(ctx: Ctx) {
    const r = await this.db.withTenant(ctx, (tx) =>
      one<{ serviceFeePercent: string }>(
        tx,
        `SELECT service_fee_percent::text AS "serviceFeePercent" FROM salon_settings`,
      ),
    );
    return { serviceFeePercent: r?.serviceFeePercent ?? '0.00' };
  }

  async saveSalonSettings(ctx: Ctx, b: { serviceFeePercent: string }) {
    await this.db.withTenant(ctx, async (tx) => {
      await q(
        tx,
        `INSERT INTO salon_settings (tenant_id, service_fee_percent) VALUES ($1, $2)
         ON CONFLICT (tenant_id) DO UPDATE SET service_fee_percent = EXCLUDED.service_fee_percent`,
        [ctx.tenantId, b.serviceFeePercent],
      );
      await this.audit.record(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'salon.settings_updated',
        entity: 'salon_settings',
        entityId: ctx.tenantId,
        data: b,
        ip: ctx.ip,
      });
    });
    return this.salonSettings(ctx);
  }

  /** Renomeia a comanda (nome do cliente que aparece no salão e no PDV); vazio tira o nome. */
  async rename(ctx: Ctx, id: string, customerName: string | null) {
    const name = customerName?.trim() || null;
    const res = await this.db.withTenant(ctx, async (tx) => {
      const tab = await this.lockTab(tx, id);
      if (tab.status !== 'open') throw new ConflictException('Comanda não está aberta');
      await q(tx, `UPDATE tabs SET customer_name = $2 WHERE id = $1`, [id, name]);
      await this.audit.record(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'tab.renamed',
        entity: 'tab',
        entityId: id,
        data: { customerName: name },
        ip: ctx.ip,
      });
      return this.detail(tx, id);
    });
    this.realtime.publish(ctx.tenantId, { type: 'tab.changed', tabId: id });
    return res;
  }

  /** Transferência de mesa: a comanda inteira vai para outra mesa livre. */
  async transfer(ctx: Ctx, id: string, tableId: string) {
    const res = await this.db.withTenant(ctx, async (tx) => {
      const tab = await this.lockTab(tx, id);
      if (tab.status !== 'open') throw new ConflictException('Comanda não está aberta');
      if (tab.table_id === tableId) throw new ConflictException('A comanda já está nesta mesa');
      const table = await one(tx, `SELECT id FROM dining_tables WHERE id = $1 AND active`, [
        tableId,
      ]);
      if (!table) throw new NotFoundException('Mesa não encontrada');
      const busy = await one(tx, `SELECT id FROM tabs WHERE table_id = $1 AND status = 'open'`, [
        tableId,
      ]);
      if (busy) throw new ConflictException('Mesa de destino está ocupada');
      await q(tx, `UPDATE tabs SET table_id = $2 WHERE id = $1`, [id, tableId]);
      await this.audit.record(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'tab.transferred',
        entity: 'tab',
        entityId: id,
        data: { fromTable: tab.table_id, toTable: tableId },
        ip: ctx.ip,
      });
      return this.detail(tx, id);
    });
    this.realtime.publish(ctx.tenantId, { type: 'tab.changed', tabId: id });
    return res;
  }

  /**
   * Paga parte (ou todo) o saldo da comanda. O valor é distribuído entre os pedidos em aberto,
   * do mais antigo ao mais novo (ou só entre `orderIds`, para dividir por consumo).
   */
  async pay(ctx: Ctx, id: string, b: PaymentInput & { orderIds?: string[] }, idemKey?: string) {
    const touched: string[] = [];
    const res = await this.db.withTenant(ctx, (tx) =>
      withIdempotency(tx, ctx.tenantId, 'tab.pay', idemKey, { id, ...b }, async () => {
        const session = await one<{ status: string }>(
          tx,
          `SELECT status FROM cash_sessions WHERE id = $1 FOR SHARE`,
          [b.cashSessionId],
        );
        if (!session) throw new NotFoundException('Sessão de caixa não encontrada');
        if (session.status !== 'open')
          throw new ConflictException('Caixa fechado: abra um caixa para continuar');
        const tab = await this.lockTab(tx, id);
        if (tab.status !== 'open') throw new ConflictException('Comanda não está aberta');
        const orders = (await this.lockOrders(tx, id)).filter(
          (o) =>
            o.status !== 'cancelled' &&
            toCents(o.total) > toCents(o.paid_amount) &&
            // Sem escolher pedidos, o "a receber" fica de fora (é cobrado à parte, se escolhido).
            (b.orderIds ? b.orderIds.includes(o.id) : !o.on_account),
        );
        if (b.orderIds && b.orderIds.some((oid) => !orders.find((o) => o.id === oid))) {
          throw new UnprocessableEntityException('Pedido inválido ou já pago para esta comanda');
        }
        // Pedido do cliente (QR Code da mesa) ainda em análise: não se cobra o que não foi aceito.
        const waiting = orders.find((o) => o.status === 'awaiting');
        if (waiting) throw new ConflictException(awaitingMessage(waiting.number, 'cobrar'));
        // Comprovante do Pix esperando conferência: cobrar de novo faria o cliente pagar duas vezes.
        const pixPending = orders.find((o) => o.pix_status === 'submitted');
        if (pixPending) throw new ConflictException(pixPendingMessage(pixPending.number));
        // A mesa mandou o comprovante do Pix da conta inteira pelo celular.
        if (
          await one(
            tx,
            `SELECT 1 FROM tab_pix_receipts WHERE tab_id = $1 AND status = 'submitted'`,
            [id],
          )
        )
          throw new ConflictException(TAB_PIX_PENDING_MESSAGE);
        // A mesa está pagando (ou já pagou) a conta inteira pelo PagBank no celular.
        await assertNoTabOnlinePending(tx, id);
        // Algum pedido da mesa sendo pago (ou já pago) pelo app, avulso, fora da conta da mesa.
        for (const o of orders) await assertNoOrderOnlinePending(tx, o);
        // Cozinha ainda preparando: a conta só se recebe com tudo pronto (kitchen-guard.ts). Depois
        // dos avisos do Pix e do PagBank, que dizem mais ao caixa (o cliente já está pagando).
        assertKitchenDone(orders);
        const balance = orders.reduce((s, o) => s + toCents(o.total) - toCents(o.paid_amount), 0);
        let remaining = toCents(b.amount);
        if (remaining <= 0) throw new UnprocessableEntityException('Valor deve ser maior que zero');
        if (remaining > balance)
          throw new ConflictException(`Valor maior que o saldo (${fromCents(balance)})`);
        const change = changeFor(b, remaining);
        if (b.taxDocument)
          await tx.$client.query(`UPDATE orders SET tax_document = $2 WHERE id = ANY($1)`, [
            orders.map((o) => o.id),
            b.taxDocument,
          ]);
        const payments = [];
        for (const o of orders) {
          if (remaining === 0) break;
          const part = Math.min(remaining, toCents(o.total) - toCents(o.paid_amount));
          payments.push(
            await this.cash.applyPayment(tx, ctx, o, {
              cashSessionId: b.cashSessionId,
              method: b.method,
              amountCents: part,
              cardBrand: b.cardBrand,
              cardAuth: b.cardAuth,
            }),
          );
          touched.push(o.id);
          remaining -= part;
        }
        return { payments, change, tab: await this.detail(tx, id) };
      }),
    );
    for (const oid of touched)
      this.realtime.publish(ctx.tenantId, { type: 'order.changed', orderId: oid });
    this.realtime.publish(ctx.tenantId, { type: 'tab.changed', tabId: id });
    this.realtime.publish(ctx.tenantId, { type: 'cash.changed', sessionId: b.cashSessionId });
    for (const p of res.payments ?? [])
      if (p.paymentStatus === 'paid') this.cash.notifyPaid(ctx, p.orderId);
    return res;
  }

  /**
   * Fecha a conta: todos os pedidos não cancelados precisam estar pagos e fora de produção.
   * Pedidos prontos/entregues passam a "concluído". A mesa fica livre.
   */
  async close(ctx: Ctx, id: string) {
    const changed: string[] = [];
    let seated: string[] = [];
    const res = await this.db.withTenant(ctx, async (tx) => {
      const tab = await this.lockTab(tx, id);
      if (tab.status !== 'open') throw new ConflictException('Comanda não está aberta');
      const orders = (await this.lockOrders(tx, id)).filter((o) => o.status !== 'cancelled');
      const waiting = orders.find((o) => o.status === 'awaiting');
      if (waiting) throw new ConflictException(awaitingMessage(waiting.number, 'fechar a conta'));
      // Concluído "a receber" ou fiado: a dívida segue no pedido e a conta da mesa fecha.
      const unpaid = orders.filter(
        (o) => !o.on_account && toCents(o.paid_amount) < toCents(o.total),
      );
      if (unpaid.length)
        throw new ConflictException(`Há saldo em aberto em ${unpaid.length} pedido(s)`);
      const pending = orders.filter((o) =>
        ['new', 'in_production', 'cancel_requested'].includes(o.status),
      );
      if (pending.length)
        throw new ConflictException(`Há ${pending.length} pedido(s) ainda em produção`);
      for (const o of orders) {
        if (o.status === 'ready' || o.status === 'dispatched') {
          await this.orders.transitionInTx(tx, ctx, o, 'completed', 'Conta fechada');
          changed.push(o.id);
        }
      }
      await q(
        tx,
        `UPDATE tabs SET status = 'closed', closed_by = $2, closed_at = now() WHERE id = $1`,
        [id, ctx.userId],
      );
      seated = await completeSeatedForTab(tx, id);
      await this.audit.record(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'tab.closed',
        entity: 'tab',
        entityId: id,
        data: { number: tab.number, orders: orders.length },
        ip: ctx.ip,
      });
      return this.detail(tx, id);
    });
    for (const oid of changed)
      this.realtime.publish(ctx.tenantId, {
        type: 'order.changed',
        orderId: oid,
        status: 'completed',
      });
    this.realtime.publish(ctx.tenantId, { type: 'tab.changed', tabId: id });
    for (const rid of seated)
      this.realtime.publish(ctx.tenantId, { type: 'reservation.changed', reservationId: rid });
    this.orders.notifyTabClosed(ctx, id);
    return res;
  }
}
