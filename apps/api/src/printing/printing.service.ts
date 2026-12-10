import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  CHANNEL_LABELS,
  formatDocument,
  normalizeAccessKey,
  fromCents,
  OrderChannel,
  PAYMENT_METHOD_LABELS,
  channelInfo,
  recordedPaymentLabel,
  type RecordedPaymentMethod,
  PaymentMethod,
  toCents,
  qtyTicket,
  agentSupportsMarks,
  plainPrintText,
} from '@comandou/shared';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { hashToken } from '../auth/session.service';
import type { Ctx } from '../common/context';
import { one, q } from '../common/sql';
import { DatabaseService, Tx } from '../database/database.service';
import { RealtimeService } from '../realtime/realtime.service';
import {
  checkTemplate,
  DEFAULT_TEMPLATES,
  formatMoney,
  renderTemplate,
  sampleData,
  TemplateError,
  TemplateKind,
} from './templates';

/**
 * Linha especial do texto de impressão: o agente troca por um QR Code ESC/POS nativo.
 * Agentes antigos imprimem a linha como texto (o endereço continua legível).
 */
export const QR_MARK = '@@QR@@';
/** Separa as vias do cupom fiscal: cada via vira um trabalho (o agente corta o papel entre elas). */
export const VIA_BREAK = '\n@@VIA@@\n';

/** Forma de pagamento da NFC-e (código tPag) em palavras, como no DANFE. */
const TPAG_LABELS: Record<string, string> = {
  '01': 'Dinheiro',
  '02': 'Cheque',
  '03': 'Cartão de Crédito',
  '04': 'Cartão de Débito',
  '05': 'Crédito Loja',
  '10': 'Vale Alimentação',
  '11': 'Vale Refeição',
  '12': 'Vale Presente',
  '13': 'Vale Combustível',
  '15': 'Boleto',
  '16': 'Depósito Bancário',
  '17': 'PIX Dinâmico',
  '18': 'Transferência bancária',
  '19': 'Fidelidade, Cashback',
  '20': 'PIX Estático',
  '21': 'Crédito em Loja',
  '90': 'Sem pagamento',
  '99': 'Outros',
};

/**
 * Tempo que um agente tem para confirmar a impressão antes de o trabalho voltar para a fila.
 * O aplicativo desiste de cada impressão bem antes disso (PRINT_TIMEOUT de core.mjs, 60 s): um
 * computador vivo sempre responde dentro do prazo, e só o que ficou com um computador que caiu
 * volta para outro. Prazo curto aqui fazia a impressora lenta (jato de tinta pelo Windows)
 * receber o mesmo trabalho de novo.
 */
export const PRINT_LEASE_SECONDS = 150;
export const PRINT_MAX_ATTEMPTS = 5;
/** Validade padrão do que espera para imprimir (minutos). */
export const DEFAULT_PRINT_MAX_AGE = 30;

/**
 * Impressoras do computador que estão desligadas (o aplicativo confere sem imprimir): `off` são
 * os setores com impressora própria desligada, `on` os com impressora própria ligada e `mainOn`
 * diz se a principal (que recebe o resto) responde.
 */
export type PrintHold = { mainOn: boolean; on: string[]; off: string[] };

/** Documento na fila do Windows do computador (o do Comandou traz o id do trabalho). */
export type SpoolDoc = {
  printer: string;
  name: string;
  jobId?: string | null;
  status: string;
  at?: string | null;
  pages?: number | null;
  ours: boolean;
};
export type SpoolSnapshot = {
  jobs: SpoolDoc[];
  removed: { id: string; reason: 'expired' | 'purged' }[];
};
const WIDTH = 42;
const num = (v: string | null | undefined) => Number(v ?? 0) || 0;

export const JOB_SELECT = `
  SELECT j.id, j.kind, j.target, j.status, j.attempts, j.order_id AS "orderId", o.number AS "orderNumber",
         j.last_error AS "lastError", j.created_at AS "createdAt", j.done_at AS "doneAt",
         j.claimed_by AS "agentId", j.printer_label AS "printerLabel", j.retry_at AS "retryAt",
         j.spooled, a.name AS "agentName"
    FROM print_jobs j
    LEFT JOIN orders o ON o.id = j.order_id
    LEFT JOIN print_agents a ON a.id = j.claimed_by`;

/** Conferência de um pedido ou da comanda inteira (mesa com várias rodadas). */
export type ReceiptScope = { kind: 'order' | 'tab'; id: string };

/**
 * Parte da chave da comanda com as cozinhas dela. A chave tem até 200 letras: com muitas cozinhas
 * juntas vira um resumo, senão o banco recusaria o trabalho e o pedido inteiro não entraria.
 */
const sectorsKey = (ids: string[]) => {
  const key = [...ids].sort().join('+');
  return key.length <= 150
    ? key
    : `h${createHash('sha256').update(key).digest('hex').slice(0, 40)}`;
};

interface TicketItem {
  name: string;
  quantity: string;
  /** 'kg' no item vendido por peso (a quantidade é o peso). */
  unit?: string;
  notes: string | null;
  options: string[];
}

const line = (ch = '-') => ch.repeat(WIDTH);
const center = (s: string) => {
  const t = s.slice(0, WIDTH);
  return ' '.repeat(Math.floor((WIDTH - t.length) / 2)) + t;
};
/** "0.500" → "0.5" (nota fiscal). */
const fmtQty = (q: string) => (q.includes('.') ? q.replace(/\.?0+$/, '') : q);
const wrap = (s: string, indent = '') => {
  const out: string[] = [];
  let cur = '';
  for (const w of s.split(/\s+/)) {
    if ((cur + ' ' + w).trim().length > WIDTH - indent.length) {
      out.push(indent + cur);
      cur = w;
    } else cur = (cur + ' ' + w).trim();
  }
  if (cur) out.push(indent + cur);
  return out;
};

/**
 * Fila de impressão. Os trabalhos ficam no banco (fonte da verdade) e o agente local de cada
 * restaurante busca, imprime e confirma. A impressão nunca bloqueia o pedido: se não houver
 * agente ativo, nada é enfileirado; se a impressora falhar, o trabalho volta para a fila
 * (até PRINT_MAX_ATTEMPTS) e aparece como falha na tela de impressão.
 */
@Injectable()
export class PrintingService {
  constructor(
    private readonly db: DatabaseService,
    private readonly realtime: RealtimeService,
  ) {}

  newAgentToken() {
    const token = `pma_${randomBytes(32).toString('base64url')}`;
    return { token, hash: hashToken(token) };
  }

  /** Há impressora da loja ligada (agente ativo)? A tela da cozinha usa para escolher onde imprimir. */
  hasPrinter(tx: Tx) {
    return this.hasActiveAgent(tx);
  }

  private async hasActiveAgent(tx: Tx) {
    return !!(await one(tx, `SELECT 1 FROM print_agents WHERE active LIMIT 1`));
  }

  private async orderHeader(tx: Tx, orderId: string) {
    const o = await one<{
      number: number;
      channel: OrderChannel;
      customer_name: string | null;
      tab_number: number | null;
      table_label: string | null;
      notes: string | null;
      created_at: Date;
      timezone: string;
      total: string;
      delivery_address: string | null;
      customer_phone: string | null;
      local_time: string;
      subtotal: string;
      discount: string;
      surcharge: string;
      delivery_fee: string;
      payment_hint: PaymentMethod | null;
      change_for: string | null;
      /** CPF/CNPJ que o cliente pediu na nota (só dígitos). */
      tax_document: string | null;
      store_name: string;
      /** Data e hora completas do pedido (via de entrega). A comanda inteira não tem. */
      full_time?: string;
    }>(
      tx,
      `SELECT o.number, o.channel, t.name AS store_name, o.customer_name, tb.number AS tab_number, dt.label AS table_label, o.notes,
              o.total::text, o.delivery_address, o.customer_phone,
              o.subtotal::text, o.discount::text, o.surcharge::text, o.delivery_fee::text,
              o.payment_hint, o.change_for::text, o.tax_document,
              to_char(o.created_at AT TIME ZONE t.timezone, 'DD/MM HH24:MI') AS local_time,
              to_char(o.created_at AT TIME ZONE t.timezone, 'DD/MM/YYYY HH24:MI') AS full_time
         FROM orders o JOIN tenants t ON t.id = o.tenant_id
         LEFT JOIN tabs tb ON tb.id = o.tab_id LEFT JOIN dining_tables dt ON dt.id = tb.table_id
        WHERE o.id = $1`,
      [orderId],
    );
    if (!o) throw new NotFoundException('Pedido não encontrado');
    return o;
  }

  private async items(tx: Tx, orderId: string, sectorId?: string | null) {
    return q<TicketItem & { sector_id: string | null; sector_name: string | null; total: string }>(
      tx,
      `SELECT i.name, i.quantity::text, i.unit, i.notes, i.total::text, i.sector_id, s.name AS sector_name,
              COALESCE((SELECT array_agg(io.name ORDER BY io.name) FROM order_item_options io WHERE io.order_item_id = i.id), '{}') AS options
         FROM order_items i LEFT JOIN production_sectors s ON s.id = i.sector_id
        WHERE i.order_id = $1 AND i.status <> 'cancelled'
          AND ($2::boolean IS FALSE OR i.sector_id IS NOT DISTINCT FROM $3::uuid)
        ORDER BY i.created_at, i.id`,
      [orderId, sectorId !== undefined, sectorId ?? null],
    );
  }

  // ----------------------------------------------------------- modelos (Liquid)
  /**
   * Texto do modelo salvo pelo restaurante, ou null para usar o leiaute embutido. Um modelo com
   * erro nunca deixa de imprimir: cai no leiaute padrão.
   */
  private async custom(
    tx: Tx,
    kind: TemplateKind,
    data: Record<string, unknown>,
  ): Promise<string | null> {
    const t = await one<{ body: string }>(tx, `SELECT body FROM print_templates WHERE kind = $1`, [
      kind,
    ]);
    // Sem modelo salvo, o modelo padrão (estilo cupom). Modelo com erro cai no padrão e, se até
    // o padrão falhar, no leiaute embutido abaixo de cada impressão.
    for (const body of t ? [t.body, DEFAULT_TEMPLATES[kind]] : [DEFAULT_TEMPLATES[kind]]) {
      try {
        return await renderTemplate(body, { largura: WIDTH, ...data });
      } catch {
        /* tenta o próximo */
      }
    }
    return null;
  }

  /** Dados da loja para o topo do papel: endereço, telefone e se tem logo (a da Loja online). */
  private async storeInfo(tx: Tx) {
    const r = await one<{ address: string | null; phone: string | null; logo: string | null }>(
      tx,
      `SELECT address, whatsapp AS phone, logo_image_id AS logo FROM tenant_store_settings LIMIT 1`,
    );
    return { endereco: r?.address ?? null, telefone: r?.phone ?? null, logo: !!r?.logo };
  }

  /** Endereço da logo para a prévia da tela desenhar igual ao papel. */
  private async logoUrl(tx: Tx) {
    const r = await one<{ logo: string | null }>(
      tx,
      `SELECT logo_image_id AS logo FROM tenant_store_settings LIMIT 1`,
    );
    return r?.logo ? `/api/v1/media/${r.logo}` : null;
  }

  private orderData(o: Awaited<ReturnType<PrintingService['orderHeader']>>) {
    const local = o.table_label
      ? `Mesa ${o.table_label}`
      : o.tab_number
        ? `Comanda ${o.tab_number}`
        : CHANNEL_LABELS[o.channel];
    const trocoPara =
      o.payment_hint === 'cash' && o.change_for && num(o.change_for) > num(o.total)
        ? num(o.change_for)
        : 0;
    return {
      numero: o.number,
      hora: o.local_time,
      data: o.full_time ?? o.local_time,
      canal: CHANNEL_LABELS[o.channel],
      local,
      mesa: o.table_label,
      comanda: o.tab_number,
      cliente: o.customer_name,
      telefone: o.customer_phone,
      endereco: o.delivery_address,
      entrega: o.channel === 'delivery',
      observacao: o.notes,
      pagar_na_entrega: o.payment_hint ? PAYMENT_METHOD_LABELS[o.payment_hint] : null,
      troco_para: trocoPara,
      troco_para_formatado: formatMoney(trocoPara),
      cpf_cnpj: o.tax_document ? formatDocument(o.tax_document) : null,
      levar_de_troco: trocoPara ? trocoPara - num(o.total) : 0,
    };
  }

  private itemData(i: TicketItem & { total?: string }) {
    return {
      nome: i.name,
      quantidade: i.quantity,
      /** "un" ou "kg" (item vendido por peso) e a quantidade pronta: "2x" ou "0,350kg". */
      unidade: i.unit ?? 'un',
      quantidade_formatada: qtyTicket(i.quantity, i.unit),
      total: num(i.total),
      total_formatado: formatMoney(i.total ?? '0'),
      opcoes: i.options,
      observacao: i.notes,
    };
  }

  async listTemplates(ctx: Ctx) {
    return this.db.withTenant(ctx, async (tx) => {
      const rows = await q<{ kind: TemplateKind; body: string; updated_at: Date }>(
        tx,
        `SELECT kind, body, updated_at FROM print_templates`,
      );
      return (Object.keys(DEFAULT_TEMPLATES) as TemplateKind[]).map((kind) => {
        const r = rows.find((x) => x.kind === kind);
        return {
          kind,
          body: r?.body ?? null,
          updatedAt: r?.updated_at ?? null,
          default: DEFAULT_TEMPLATES[kind],
        };
      });
    });
  }

  /** Valida e salva o modelo. Erro de sintaxe volta como 422 com a explicação. */
  async saveTemplate(tx: Tx, ctx: Ctx, kind: TemplateKind, body: string) {
    try {
      checkTemplate(body);
      await renderTemplate(body, sampleData(kind, 'Restaurante'));
    } catch (err) {
      if (err instanceof TemplateError) throw new UnprocessableEntityException(err.message);
      throw err;
    }
    await tx.$client.query(
      `INSERT INTO print_templates (tenant_id, kind, body, updated_by) VALUES ($1,$2,$3,$4)
       ON CONFLICT (tenant_id, kind) DO UPDATE SET body = excluded.body, updated_by = excluded.updated_by`,
      [ctx.tenantId, kind, body, ctx.userId ?? null],
    );
  }

  /**
   * Prévia do modelo com um pedido de verdade (o último, ou o escolhido) ou com dados de exemplo.
   * `order` diz qual pedido foi usado (null = exemplo), para a tela contar de onde vem o papel.
   */
  async previewTemplate(ctx: Ctx, kind: TemplateKind, body: string, orderId?: string | null) {
    return this.db.withTenant(ctx, async (tx) => {
      let data: Record<string, unknown> | null = null;
      let order: number | null = null;
      if (kind !== 'fiscal_footer') {
        const o = orderId
          ? await one<{ id: string; number: number }>(
              tx,
              `SELECT id, number FROM orders WHERE id = $1`,
              [orderId],
            )
          : await one<{ id: string; number: number }>(
              tx,
              `SELECT id, number FROM orders WHERE status <> 'cancelled' AND ($1::boolean IS FALSE OR channel = 'delivery')
                ORDER BY created_at DESC LIMIT 1`,
              [kind === 'delivery_slip'],
            );
        if (o) {
          data = await this.templateData(tx, kind, o.id);
          order = o.number;
        }
      }
      if (!data) {
        const t = await one<{ name: string }>(tx, `SELECT name FROM tenants LIMIT 1`);
        data = sampleData(kind, t?.name ?? 'Restaurante');
        const store = await this.storeInfo(tx);
        // O rodapé da NFC-e não tem logo (o cupom fiscal tem o cabeçalho próprio).
        data.loja =
          kind === 'fiscal_footer'
            ? { ...(data.loja as object), endereco: store.endereco, telefone: store.telefone }
            : { ...(data.loja as object), ...store };
      }
      const logoUrl = await this.logoUrl(tx);
      try {
        return {
          text: await renderTemplate(body, { largura: WIDTH, ...data }),
          width: WIDTH,
          logoUrl,
          order,
        };
      } catch (err) {
        if (err instanceof TemplateError) throw new UnprocessableEntityException(err.message);
        throw err;
      }
    });
  }

  /**
   * Comprovante de fechamento (conferência) como texto, para mostrar na tela antes de imprimir.
   * Usa o modelo do restaurante, se houver.
   */
  async receiptPreview(ctx: Ctx, scope: ReceiptScope) {
    return this.db.withTenant(ctx, async (tx) => {
      if (
        scope.kind === 'order' &&
        !(await one(tx, `SELECT 1 FROM orders WHERE id = $1`, [scope.id]))
      )
        throw new NotFoundException('Pedido não encontrado');
      const agent = await this.hasActiveAgent(tx);
      return {
        text: await this.receipt(tx, scope),
        width: WIDTH,
        agent,
        logoUrl: await this.logoUrl(tx),
      };
    });
  }

  /** Manda a conferência da comanda inteira para a impressora do caixa. */
  async printTabReceipt(ctx: Ctx, tabId: string) {
    const res = await this.db.withTenant(ctx, async (tx) => {
      if (!(await this.hasActiveAgent(tx)))
        throw new ConflictException('Nenhum agente de impressão ativo. Configure em Impressão.');
      const payload = await this.receipt(tx, { kind: 'tab', id: tabId });
      const r = await one<{ id: string }>(
        tx,
        `INSERT INTO print_jobs (tenant_id, dedupe_key, kind, target, payload, created_by)
         VALUES ($1,$2,'receipt','Caixa',$3,$4) RETURNING id`,
        [ctx.tenantId, `tab:${tabId}:receipt:${randomUUID()}`, payload, ctx.userId],
      );
      return one(tx, `${JOB_SELECT} WHERE j.id = $1`, [r!.id]);
    });
    this.realtime.publish(ctx.tenantId, { type: 'print.changed' });
    return res;
  }

  /** Mesmos dados que a impressão usa, para a prévia. */
  private async templateData(tx: Tx, kind: TemplateKind, orderId: string) {
    if (kind === 'receipt')
      return (await this.receiptData(tx, { kind: 'order', id: orderId })).data;
    if (kind === 'delivery_slip') return (await this.deliveryData(tx, orderId)).data;
    const o = await this.orderHeader(tx, orderId);
    const items = await this.items(tx, orderId);
    return this.kitchenData(o, 'Cozinha', [{ name: 'Cozinha', items }], await this.storeInfo(tx));
  }

  private kitchenData(
    o: Awaited<ReturnType<PrintingService['orderHeader']>>,
    sectorName: string,
    groups: { name: string; items: TicketItem[] }[],
    store: Awaited<ReturnType<PrintingService['storeInfo']>>,
  ) {
    const grupos = groups.map((g) => ({
      nome: g.name,
      itens: g.items.map((i) => this.itemData(i)),
    }));
    return {
      loja: { nome: o.store_name, ...store },
      setor: sectorName,
      pedido: this.orderData(o),
      itens: grupos.flatMap((g) => g.itens),
      /** Cozinhas da ficha (pedido de entrega junta várias): cada uma com os itens dela. */
      grupos,
    };
  }

  /** Cabeçalho da comanda inteira (mesa): soma dos pedidos não cancelados. */
  private async tabHeader(tx: Tx, tabId: string) {
    const o = await one<
      Awaited<ReturnType<PrintingService['orderHeader']>> & { order_ids: string[] }
    >(
      tx,
      `SELECT tb.number AS number, 'table' AS channel, tb.customer_name, tb.number AS tab_number,
              dt.label AS table_label, NULL AS notes, t.name AS store_name,
              COALESCE(sum(o.total), 0)::text AS total, NULL AS delivery_address, NULL AS customer_phone,
              COALESCE(sum(o.subtotal), 0)::text AS subtotal, COALESCE(sum(o.discount), 0)::text AS discount,
              COALESCE(sum(o.surcharge), 0)::text AS surcharge, COALESCE(sum(o.delivery_fee), 0)::text AS delivery_fee,
              NULL AS payment_hint, NULL AS change_for, max(o.tax_document) AS tax_document,
              to_char(tb.opened_at AT TIME ZONE t.timezone, 'DD/MM HH24:MI') AS local_time,
              to_char(tb.opened_at AT TIME ZONE t.timezone, 'DD/MM/YYYY HH24:MI') AS full_time,
              COALESCE(array_agg(o.id ORDER BY o.created_at) FILTER (WHERE o.id IS NOT NULL), '{}') AS order_ids
         FROM tabs tb JOIN tenants t ON t.id = tb.tenant_id
         LEFT JOIN dining_tables dt ON dt.id = tb.table_id
         LEFT JOIN orders o ON o.tab_id = tb.id AND o.status <> 'cancelled'
        WHERE tb.id = $1
        GROUP BY tb.id, dt.label, t.name, t.timezone`,
      [tabId],
    );
    if (!o) throw new NotFoundException('Comanda não encontrada');
    return o;
  }

  private async receiptData(tx: Tx, scope: ReceiptScope) {
    let o: Awaited<ReturnType<PrintingService['orderHeader']>>;
    let orderIds: string[];
    if (scope.kind === 'tab') {
      const h = await this.tabHeader(tx, scope.id);
      o = h;
      orderIds = h.order_ids;
    } else {
      o = await this.orderHeader(tx, scope.id);
      orderIds = [scope.id];
    }
    // Um pedido por vez: a transação tem uma conexão só.
    const items = [];
    for (const id of orderIds) items.push(...(await this.items(tx, id)));
    const paid = await q<{
      method: RecordedPaymentMethod;
      amount: string;
      tendered: string | null;
      change: string | null;
      app_channel: string | null;
      app_method: PaymentMethod | null;
    }>(
      tx,
      // Troco sobre o valor pago na hora: um estorno depois não muda o troco que o cliente levou.
      `SELECT method, (amount - refunded_amount)::text AS amount, tendered::text,
              GREATEST(tendered - amount, 0)::text AS change, app_channel, app_method
         FROM payments WHERE order_id = ANY($1::uuid[]) AND amount > refunded_amount ORDER BY created_at`,
      [orderIds],
    );
    const extra = await one<{ now: string }>(
      tx,
      `SELECT to_char(now() AT TIME ZONE (SELECT timezone FROM tenants LIMIT 1), 'DD/MM/YYYY HH24:MI:SS') AS now`,
    );
    const store = await this.storeInfo(tx);
    const received = paid.reduce((a, p) => a + num(p.amount), 0);
    const falta = Math.max(0, Math.round((num(o.total) - received) * 100) / 100);
    const t = {
      subtotal: num(o.subtotal),
      desconto: num(o.discount),
      acrescimo: num(o.surcharge),
      entrega: num(o.delivery_fee),
      total: num(o.total),
      falta,
    };
    const data = {
      loja: { nome: o.store_name, ...store },
      impresso_em: extra?.now ?? null,
      comanda_inteira: scope.kind === 'tab',
      pedidos: orderIds.length,
      pedido: this.orderData(o),
      itens: items.map((i) => this.itemData(i)),
      totais: {
        ...t,
        tem_extras: t.desconto > 0 || t.acrescimo > 0 || t.entrega > 0,
        ...Object.fromEntries(
          Object.entries(t).map(([k, v]) => [`${k}_formatado`, formatMoney(v)]),
        ),
      },
      pagamentos: paid.map((p) => {
        const troco = p.change ? num(p.change) : 0;
        return {
          forma: paidLabel(p),
          valor: num(p.amount),
          valor_formatado: formatMoney(p.amount),
          troco,
          troco_formatado: formatMoney(troco),
        };
      }),
    };
    return { o, items, paid, data };
  }

  /**
   * Comanda de cozinha. Com mais de uma cozinha (`sectors`), sai numa ficha só, com o nome de
   * cada cozinha antes dos itens dela: é o pedido de entrega/retirada que vai inteiro para a
   * mesma impressora (0.220, pedido do David: "imprime uma vez para cada item").
   */
  private async kitchenTicket(
    tx: Tx,
    orderId: string,
    sectors: { id: string | null; name: string }[],
  ) {
    const o = await this.orderHeader(tx, orderId);
    const groups: { name: string; items: Awaited<ReturnType<PrintingService['items']>> }[] = [];
    for (const s of sectors) {
      const items = await this.items(tx, orderId, s.id);
      if (items.length) groups.push({ name: s.name, items });
    }
    const all = groups.flatMap((g) => g.items);
    const title = groups.map((g) => g.name).join(' + ') || sectors[0]?.name || 'Cozinha';
    const custom = await this.custom(
      tx,
      'kitchen_ticket',
      this.kitchenData(o, title, groups, await this.storeInfo(tx)),
    );
    if (custom !== null) return { text: custom, count: all.length };
    const where = o.table_label
      ? `Mesa ${o.table_label}`
      : o.tab_number
        ? `Comanda ${o.tab_number}`
        : CHANNEL_LABELS[o.channel];
    const out = [
      ...wrap(title.toUpperCase()).map(center),
      line('='),
      `PEDIDO #${o.number}`.padEnd(WIDTH - 11) + o.local_time.padStart(11),
      where + (o.customer_name ? ` - ${o.customer_name}` : ''),
      line(),
    ];
    for (const g of groups) {
      if (groups.length > 1) out.push(center(`-- ${g.name.toUpperCase()} --`.slice(0, WIDTH)));
      for (const i of g.items) {
        out.push(...wrap(`${qtyTicket(i.quantity, i.unit)} ${i.name}`));
        for (const op of i.options) out.push(...wrap(`+ ${op}`, '   '));
        if (i.notes) out.push(...wrap(`OBS: ${i.notes}`, '   '));
      }
    }
    if (o.notes) out.push(line(), ...wrap(`OBS DO PEDIDO: ${o.notes}`));
    out.push(line('='));
    return { text: out.join('\n'), count: all.length };
  }

  /**
   * Qual impressora cada destino usa, pelo que os aplicativos de impressão ativos contam no
   * heartbeat (destino sem rota própria cai na principal). Devolve null quando nenhum contou
   * (agente de linha de comando): aí não dá para saber e nada é juntado.
   */
  private async printerOf(tx: Tx): Promise<((target: string) => string) | null> {
    const agents = await q<{ printers: { target: string | null; label: string }[] | null }>(
      tx,
      `SELECT printers FROM print_agents WHERE active AND printers IS NOT NULL`,
    );
    const known = agents.filter((a) => Array.isArray(a.printers) && a.printers.length > 0);
    if (!known.length) return null;
    return (target) =>
      known
        .map((a) => {
          const p = a.printers!;
          return (p.find((r) => r.target === target) ?? p.find((r) => r.target === null))?.label;
        })
        .join('|');
  }

  /**
   * Junta as cozinhas que saem na mesma impressora (pedido de entrega e retirada: tudo numa
   * ficha). Sem saber as impressoras, junta tudo: o pedido vai embalado de uma vez.
   */
  private async groupByPrinter<T extends { name: string }>(tx: Tx, sectors: T[]): Promise<T[][]> {
    const printer = await this.printerOf(tx);
    const groups = new Map<string, T[]>();
    for (const s of sectors) {
      const key = printer ? printer(s.name.slice(0, 60)) : '';
      groups.set(key, [...(groups.get(key) ?? []), s]);
    }
    return [...groups.values()];
  }

  private async receipt(tx: Tx, scope: ReceiptScope) {
    const { o, items, paid, data } = await this.receiptData(tx, scope);
    const custom = await this.custom(tx, 'receipt', data);
    if (custom !== null) return custom;
    const money = (v: string) => `R$ ${Number(v).toFixed(2).replace('.', ',')}`;
    const row = (label: string, v: string) =>
      label.slice(0, WIDTH - 15).padEnd(WIDTH - 14) + money(v).padStart(14);
    const nonZero = (v: string) => Number(v) > 0;
    const out: string[] = [];
    if (o.store_name) out.push(...wrap(o.store_name).map(center));
    if (data.loja.endereco) out.push(...wrap(data.loja.endereco).map(center));
    out.push(center('CONFERÊNCIA DE CONTA'), center('NÃO É DOCUMENTO FISCAL'), line('='));
    const head = scope.kind === 'tab' ? `COMANDA ${o.number}` : `PEDIDO #${o.number}`;
    out.push(head.padEnd(WIDTH - 11) + o.local_time.padStart(11));
    if (data.impresso_em) out.push(`Impresso em ${data.impresso_em}`);
    const where = o.table_label
      ? `Mesa ${o.table_label}`
      : o.tab_number
        ? `Comanda ${o.tab_number}`
        : CHANNEL_LABELS[o.channel];
    out.push(where);
    if (o.customer_name) out.push(`Cliente: ${o.customer_name}`);
    if (o.channel === 'delivery') {
      if (o.customer_phone) out.push(`Tel: ${o.customer_phone}`);
      if (o.delivery_address) out.push(...wrap(`Entrega: ${o.delivery_address}`));
    }
    out.push(line());
    for (const i of items) {
      const left = `${qtyTicket(i.quantity, i.unit)} ${i.name}`.slice(0, WIDTH - 13);
      out.push(left.padEnd(WIDTH - 12) + money(i.total).padStart(12));
      for (const op of i.options) out.push(...wrap(`+ ${op}`, '   '));
      if (i.notes) out.push(...wrap(`OBS: ${i.notes}`, '   '));
    }
    out.push(line());
    // Quebra do total: o entregador e o caixa conferem cada parte do valor.
    const extras = [o.discount, o.surcharge, o.delivery_fee].some(nonZero);
    if (extras) out.push(row('Subtotal', o.subtotal));
    if (nonZero(o.discount)) out.push(row('Desconto', `-${o.discount}`));
    if (nonZero(o.surcharge)) out.push(row('Taxa de serviço', o.surcharge));
    if (nonZero(o.delivery_fee)) out.push(row('Taxa de entrega', o.delivery_fee));
    out.push(row('TOTAL', o.total));
    if (paid.length) {
      out.push(line());
      let received = 0;
      for (const p of paid) {
        received += Number(p.amount);
        out.push(row(`Pago (${paidLabel(p)})`, p.amount));
        if (p.change && Number(p.change) > 0) out.push(row('  Troco', p.change));
      }
      const due = Number(o.total) - received;
      if (due > 0.004) out.push(row('FALTA PAGAR', String(due)));
    } else if (o.payment_hint) {
      out.push(line(), `Pagamento na entrega: ${PAYMENT_METHOD_LABELS[o.payment_hint]}`);
      if (o.payment_hint === 'cash' && o.change_for && Number(o.change_for) > Number(o.total)) {
        out.push(row('Troco para', o.change_for));
        out.push(row('Levar de troco', String(Number(o.change_for) - Number(o.total))));
      }
    }
    if (data.pedido.cpf_cnpj) out.push(`CPF/CNPJ na nota: ${data.pedido.cpf_cnpj}`);
    if (o.notes) out.push(line(), ...wrap(`OBS DO PEDIDO: ${o.notes}`));
    out.push(line('='));
    return out.join('\n');
  }

  /** Variáveis da via de entrega: as da conferência + data completa e quanto cobrar na porta. */
  private async deliveryData(tx: Tx, orderId: string) {
    const r = await this.receiptData(tx, { kind: 'order', id: orderId });
    const cobrar = r.data.totais.falta;
    const trocoPara = r.data.pedido.troco_para > cobrar ? r.data.pedido.troco_para : 0;
    const data = {
      ...r.data,
      pedido: {
        ...r.data.pedido,
        data: r.o.full_time ?? r.o.local_time,
        cobrar,
        cobrar_formatado: formatMoney(cobrar),
        pago: cobrar <= 0,
        levar_de_troco: trocoPara ? Math.round((trocoPara - cobrar) * 100) / 100 : 0,
        levar_de_troco_formatado: formatMoney(trocoPara ? trocoPara - cobrar : 0),
      },
    };
    return { ...r, data };
  }

  /**
   * Via de entrega: vai com o motoboy. Loja, pedido, cliente com telefone e endereço completo,
   * itens, quanto cobrar na porta, como o cliente vai pagar, troco e a observação do pedido.
   * Personalizável em Impressão > Modelos (tipo "delivery_slip").
   */
  private async deliverySlip(tx: Tx, orderId: string) {
    const { o, items, paid, data } = await this.deliveryData(tx, orderId);
    const custom = await this.custom(tx, 'delivery_slip', data);
    if (custom !== null) return custom;
    const money = (v: string | number) => formatMoney(v);
    const row = (label: string, v: string | number) =>
      label.slice(0, WIDTH - 15).padEnd(WIDTH - 14) + money(v).padStart(14);
    const nonZero = (v: string) => Number(v) > 0;
    const out = [...wrap(o.store_name).map(center), center('VIA DE ENTREGA'), line('=')];
    out.push(`Pedido: #${o.number}`, `Data: ${data.pedido.data}`, line());
    if (o.customer_name) out.push(...wrap(`Cliente: ${o.customer_name}`));
    if (o.customer_phone) out.push(`Telefone: ${o.customer_phone}`);
    if (o.delivery_address) out.push(...wrap(o.delivery_address));
    if (o.channel !== 'delivery') out.push(CHANNEL_LABELS[o.channel]);
    out.push(line());
    for (const i of items) {
      const left = `${qtyTicket(i.quantity, i.unit)} ${i.name}`.slice(0, WIDTH - 13);
      out.push(left.padEnd(WIDTH - 12) + money(i.total).padStart(12));
      for (const op of i.options) out.push(...wrap(`+ ${op}`, '   '));
      if (i.notes) out.push(...wrap(`OBS: ${i.notes}`, '   '));
    }
    out.push(line());
    out.push(row('Subtotal:', o.subtotal));
    if (nonZero(o.discount)) out.push(row('Desconto:', `-${o.discount}`));
    if (nonZero(o.surcharge)) out.push(row('Acréscimo:', o.surcharge));
    if (nonZero(o.delivery_fee)) out.push(row('Taxa de entrega:', o.delivery_fee));
    const due = data.pedido.cobrar;
    if (due > 0) {
      out.push(row('TOTAL A COBRAR:', due));
      if (paid.length) out.push(row('Já pago:', num(o.total) - due));
      if (o.payment_hint) out.push(`Pagamento: ${PAYMENT_METHOD_LABELS[o.payment_hint]}`);
      if (data.pedido.levar_de_troco > 0) {
        out.push(row('Troco para:', data.pedido.troco_para));
        out.push(row('Levar de troco:', data.pedido.levar_de_troco));
      }
    } else {
      out.push(row('TOTAL:', o.total), center('*** PAGO - NÃO COBRAR ***'));
      const methods = [...new Set(paid.map((p) => paidLabel(p)))];
      if (methods.length) out.push(`Pago com: ${methods.join(', ')}`);
    }
    if (o.notes) out.push(...wrap(`Obs.: ${o.notes}`));
    out.push(line('='));
    return out.join('\n');
  }

  /** Via de entrega como texto, para a prévia na tela antes de imprimir. */
  async deliverySlipPreview(ctx: Ctx, orderId: string) {
    return this.db.withTenant(ctx, async (tx) => {
      if (!(await one(tx, `SELECT 1 FROM orders WHERE id = $1`, [orderId])))
        throw new NotFoundException('Pedido não encontrado');
      const agent = await this.hasActiveAgent(tx);
      return {
        text: await this.deliverySlip(tx, orderId),
        width: WIDTH,
        agent,
        logoUrl: await this.logoUrl(tx),
      };
    });
  }

  /**
   * DANFE da NFC-e em 42 colunas (leiaute do Manual do DANFE NFC-e, versão resumida para bobina):
   * emitente, itens, totais, pagamentos, chave de acesso, consumidor, número/protocolo e QR Code.
   */
  async fiscalReceipt(tx: Tx, documentId: string): Promise<string | null> {
    const d = await one<{
      kind: string;
      status: string;
      environment: string;
      payload: {
        items?: Record<string, string>[];
        formas_pagamento?: { forma_pagamento: string; valor_pagamento: string }[];
        valor_troco?: string;
        informacoes_adicionais_contribuinte?: string;
        cpf_destinatario?: string;
        cnpj_destinatario?: string;
        nome_destinatario?: string;
        logradouro_destinatario?: string;
        numero_destinatario?: string;
        bairro_destinatario?: string;
        municipio_destinatario?: string;
        uf_destinatario?: string;
      };
      access_key: string | null;
      number: string | null;
      series: string | null;
      protocol: string | null;
      qrcode_url: string | null;
      consult_url: string | null;
      authorized: string | null;
      total: string;
      cnpj: string | null;
      company: Record<string, string> | null;
      contingency: boolean;
      settled: boolean;
      emitted: string | null;
      store_name: string;
    }>(
      tx,
      `SELECT d.kind, d.status, d.environment, d.request_payload AS payload, d.access_key, d.number, d.series,
              d.protocol, d.qrcode_url, d.consult_url, d.total::text,
              to_char(d.authorized_at AT TIME ZONE t.timezone, 'DD/MM/YYYY HH24:MI:SS') AS authorized,
              s.cnpj, s.company, d.contingency, d.contingency_settled_at IS NOT NULL AS settled,
              to_char(COALESCE(d.issued_at, d.created_at) AT TIME ZONE t.timezone,
                      'DD/MM/YYYY HH24:MI:SS') AS emitted,
              t.name AS store_name
         FROM fiscal_documents d JOIN tenants t ON t.id = d.tenant_id
         LEFT JOIN tenant_fiscal_settings s ON s.tenant_id = d.tenant_id
        WHERE d.id = $1`,
      [documentId],
    );
    if (!d || d.kind !== 'nfce' || d.status !== 'authorized') return null;
    const brl = (cents: number) => fromCents(cents).replace('.', ',');
    const cents = (v: string | undefined) => (v ? toCents(v) : 0);
    const row = (label: string, v: string) =>
      label.slice(0, WIDTH - 15).padEnd(WIDTH - 14) + v.padStart(14);
    const c = d.company ?? {};
    const cnpj = formatDocument(d.cnpj);
    const out: string[] = [];
    out.push(...wrap(String(c.nomeFantasia || c.nome || '')).map(center));
    if (c.nomeFantasia && c.nome) out.push(...wrap(String(c.nome)).map(center));
    out.push(center(`CNPJ ${cnpj}${c.inscricaoEstadual ? ` IE ${c.inscricaoEstadual}` : ''}`));
    const addr = [
      [c.logradouro, c.numero].filter(Boolean).join(', '),
      c.bairro,
      [c.municipio, c.uf].filter(Boolean).join('/'),
    ]
      .filter(Boolean)
      .join(' - ');
    if (addr) out.push(...wrap(addr).map(center));
    out.push(line('='));
    out.push(center('DANFE NFC-e - Documento Auxiliar da Nota'));
    out.push(center('Fiscal de Consumidor Eletrônica'));
    if (d.environment !== 'producao') {
      out.push(center('EMITIDA EM AMBIENTE DE HOMOLOGAÇÃO'));
      out.push(center('SEM VALOR FISCAL'));
    }
    // Contingência offline (Manual do DANFE NFC-e): aviso logo no começo do cupom.
    const pendingContingency = d.contingency && !d.settled;
    if (d.contingency) {
      out.push(center('EMITIDA EM CONTINGÊNCIA'));
      if (pendingContingency) out.push(center('Pendente de autorização'));
    }
    out.push(line());
    out.push('#  DESCRIÇÃO                                '.slice(0, WIDTH));
    out.push('   QTD UN x VL UNIT                 VL TOTAL'.slice(0, WIDTH));
    out.push(line());
    let gross = 0;
    let discount = 0;
    let other = 0;
    let taxes = 0;
    const items = d.payload.items ?? [];
    for (const i of items) {
      const total = cents(i.valor_bruto);
      gross += total;
      discount += cents(i.valor_desconto);
      other += cents(i.valor_outras_despesas) + cents(i.valor_frete);
      taxes += cents(i.valor_total_tributos);
      out.push(...wrap(`${i.numero_item} ${i.codigo_produto?.slice(0, 8) ?? ''} ${i.descricao}`));
      const unit = Number(i.valor_unitario_comercial ?? 0)
        .toFixed(2)
        .replace('.', ',');
      out.push(
        `   ${fmtQty(i.quantidade_comercial ?? '1')} ${i.unidade_comercial ?? 'UN'} x ${unit}`.padEnd(
          WIDTH - 12,
        ) + brl(total).padStart(12),
      );
    }
    out.push(line());
    out.push(row('Qtde. total de itens', String(items.length)));
    out.push(row('Valor total R$', brl(gross)));
    if (discount) out.push(row('Descontos R$', brl(discount)));
    if (other) out.push(row('Acréscimos R$', brl(other)));
    out.push(row('Valor a pagar R$', brl(gross - discount + other)));
    out.push(row('FORMA DE PAGAMENTO', 'VALOR PAGO R$'));
    for (const p of d.payload.formas_pagamento ?? [])
      out.push(
        row(TPAG_LABELS[p.forma_pagamento] ?? p.forma_pagamento, brl(cents(p.valor_pagamento))),
      );
    const change = cents(d.payload.valor_troco);
    if (change) out.push(row('Troco R$', brl(change)));
    out.push(line());
    out.push(center('Consulte pela Chave de Acesso em'));
    if (d.consult_url) out.push(...wrap(d.consult_url).map(center));
    // A chave pode ter letras no lugar do CNPJ (CNPJ alfanumérico): grupos de 4, sem o "NFe".
    const key = normalizeAccessKey(d.access_key);
    if (key) out.push(...wrap(key.replace(/(.{4})(?=.)/g, '$1 ')).map(center));
    out.push(line());
    const doc = d.payload.cnpj_destinatario
      ? `CNPJ ${formatDocument(d.payload.cnpj_destinatario)}`
      : d.payload.cpf_destinatario
        ? `CPF ${d.payload.cpf_destinatario.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4')}`
        : null;
    if (!doc) out.push(center('CONSUMIDOR NÃO IDENTIFICADO'));
    else {
      out.push(
        ...wrap(
          `CONSUMIDOR - ${doc}${d.payload.nome_destinatario ? ` - ${d.payload.nome_destinatario}` : ''}`,
        ).map(center),
      );
      const dest = [
        [d.payload.logradouro_destinatario, d.payload.numero_destinatario]
          .filter(Boolean)
          .join(', '),
        d.payload.bairro_destinatario,
        [d.payload.municipio_destinatario, d.payload.uf_destinatario].filter(Boolean).join('/'),
      ]
        .filter(Boolean)
        .join(' - ');
      if (dest) out.push(...wrap(dest).map(center));
    }
    out.push(line());
    // Manual do DANFE NFC-e: o número e a série vêm com a data e hora da emissão.
    out.push(
      center(`NFC-e nº ${d.number ?? '-'} Série ${d.series ?? '-'} ${d.emitted ?? ''}`.trim()),
    );
    if (!pendingContingency) {
      if (d.protocol) out.push(center(`Protocolo de autorização: ${d.protocol}`));
      if (d.authorized) out.push(center(`Data de autorização: ${d.authorized}`));
    }
    if (d.qrcode_url) out.push(`${QR_MARK}${d.qrcode_url}`);
    if (taxes)
      out.push(
        ...wrap(`Tributos totais incidentes (Lei Federal 12.741/2012): R$ ${brl(taxes)}`).map(
          center,
        ),
      );
    // Informações complementares da nota (observação da Configuração e a da venda).
    const extra = d.payload.informacoes_adicionais_contribuinte?.trim();
    if (extra) out.push(line(), ...wrap(extra));
    // Rodapé livre do restaurante (modelo), depois de todos os campos obrigatórios. Enxerga o
    // endereço e o telefone da Loja online (a prévia já mostrava; a impressão saía sem eles).
    const store = await this.storeInfo(tx);
    const footer = await this.custom(tx, 'fiscal_footer', {
      loja: { nome: d.store_name, endereco: store.endereco, telefone: store.telefone },
      nota: { numero: d.number, serie: d.series, chave: key, contingencia: d.contingency },
    });
    if (footer) out.push(line(), footer);
    out.push(line('='));
    const text = out.join('\n');
    // Em contingência saem duas vias: a do consumidor e a que fica no estabelecimento.
    if (pendingContingency)
      return [
        `${text}\n${center('VIA DO CONSUMIDOR')}`,
        `${text}\n${center('VIA DO ESTABELECIMENTO')}`,
      ].join(VIA_BREAK);
    return text;
  }

  /**
   * Cupom da NFC-e autorizada na impressora do caixa. Automático só uma vez por nota; a
   * reimpressão (pela tela) sempre gera um trabalho novo. Sem agente ativo, não faz nada.
   */
  async enqueueFiscalReceipt(
    tenantId: string,
    documentId: string,
    by: string | null,
    reprint = false,
  ): Promise<boolean> {
    const queued = await this.db.withTenant({ tenantId }, async (tx) => {
      if (!(await this.hasActiveAgent(tx))) {
        if (reprint)
          throw new ConflictException('Nenhum agente de impressão ativo. Configure em Impressão.');
        return false;
      }
      const text = await this.fiscalReceipt(tx, documentId);
      if (!text) {
        if (reprint) throw new ConflictException('Só NFC-e autorizada tem cupom para imprimir');
        return false;
      }
      const order = await one<{ order_id: string }>(
        tx,
        `SELECT order_id FROM fiscal_documents WHERE id = $1`,
        [documentId],
      );
      let any = false;
      const vias = text.split(VIA_BREAK);
      for (const [n, via] of vias.entries()) {
        const r = await one(
          tx,
          `INSERT INTO print_jobs (tenant_id, dedupe_key, kind, target, order_id, payload, created_by)
           VALUES ($1,$2,'fiscal_receipt','Caixa',$3,$4,$5) ON CONFLICT (tenant_id, dedupe_key) DO NOTHING RETURNING id`,
          [
            tenantId,
            reprint
              ? `fiscal:${documentId}:${randomUUID()}`
              : `fiscal:${documentId}${n ? `:via${n + 1}` : ''}`,
            order?.order_id ?? null,
            reprint ? `*** 2ª VIA ***\n${via}` : via,
            by,
          ],
        );
        any ||= !!r;
      }
      return any;
    });
    if (queued) this.realtime.publish(tenantId, { type: 'print.changed' });
    return queued;
  }

  /** Aviso de item cancelado para o setor que produz o item (a cozinha para de fazer). */
  async enqueueItemCancel(
    tx: Tx,
    ctx: Ctx,
    orderId: string,
    itemId: string,
    reason: string | undefined,
  ): Promise<number> {
    if (!(await this.hasActiveAgent(tx))) return 0;
    const i = await one<{
      name: string;
      quantity: string;
      unit: string;
      sector: string | null;
      options: string[];
    }>(
      tx,
      `SELECT i.name, i.quantity::text, i.unit, s.name AS sector,
              COALESCE((SELECT array_agg(io.name ORDER BY io.name) FROM order_item_options io WHERE io.order_item_id = i.id), '{}') AS options
         FROM order_items i LEFT JOIN production_sectors s ON s.id = i.sector_id WHERE i.id = $1`,
      [itemId],
    );
    if (!i) return 0;
    const o = await this.orderHeader(tx, orderId);
    const where = o.table_label
      ? `Mesa ${o.table_label}`
      : o.tab_number
        ? `Comanda ${o.tab_number}`
        : CHANNEL_LABELS[o.channel];
    const text = [
      center('*** ITEM CANCELADO ***'),
      center((i.sector ?? 'Cozinha').toUpperCase()),
      line('='),
      `PEDIDO #${o.number}`.padEnd(WIDTH - 11) + o.local_time.padStart(11),
      where,
      line(),
      ...wrap(`${qtyTicket(i.quantity, i.unit)} ${i.name}`),
      ...i.options.flatMap((op) => wrap(`+ ${op}`, '   ')),
      ...(reason ? wrap(`MOTIVO: ${reason}`) : []),
      line('='),
    ].join('\n');
    const r = await one(
      tx,
      `INSERT INTO print_jobs (tenant_id, dedupe_key, kind, target, order_id, payload, created_by)
       VALUES ($1,$2,'kitchen_cancel',$3,$4,$5,$6) ON CONFLICT (tenant_id, dedupe_key) DO NOTHING RETURNING id`,
      [
        ctx.tenantId,
        `order:${orderId}:item:${itemId}:cancel`,
        (i.sector ?? 'Cozinha').slice(0, 60),
        orderId,
        text,
        ctx.userId,
      ],
    );
    return r ? 1 : 0;
  }

  /**
   * Aviso para a cozinha de um item acrescentado ou alterado num pedido já lançado (edição do
   * pedido). `fromQty` presente = alteração (mostra de quanto para quanto). Sem agente, nada.
   */
  async enqueueItemChange(
    tx: Tx,
    ctx: Ctx,
    orderId: string,
    itemId: string,
    change: { kind: 'added' } | { kind: 'changed'; fromQty: string; fromNotes: string | null },
  ): Promise<number> {
    if (!(await this.hasActiveAgent(tx))) return 0;
    const i = await one<{
      name: string;
      quantity: string;
      unit: string;
      notes: string | null;
      sector: string | null;
      options: string[];
    }>(
      tx,
      `SELECT i.name, i.quantity::text, i.unit, i.notes, s.name AS sector,
              COALESCE((SELECT array_agg(io.name ORDER BY io.name) FROM order_item_options io WHERE io.order_item_id = i.id), '{}') AS options
         FROM order_items i LEFT JOIN production_sectors s ON s.id = i.sector_id WHERE i.id = $1`,
      [itemId],
    );
    if (!i) return 0;
    const o = await this.orderHeader(tx, orderId);
    const where = o.table_label
      ? `Mesa ${o.table_label}`
      : o.tab_number
        ? `Comanda ${o.tab_number}`
        : CHANNEL_LABELS[o.channel];
    const changed = change.kind === 'changed';
    const text = [
      center(changed ? '*** ITEM ALTERADO ***' : '*** ITEM ACRESCENTADO ***'),
      center((i.sector ?? 'Cozinha').toUpperCase()),
      line('='),
      `PEDIDO #${o.number}`.padEnd(WIDTH - 11) + o.local_time.padStart(11),
      where + (o.customer_name ? ` - ${o.customer_name}` : ''),
      line(),
      ...(changed && change.fromQty !== i.quantity
        ? wrap(`ERA ${qtyTicket(change.fromQty, i.unit)} -> AGORA ${qtyTicket(i.quantity, i.unit)}`)
        : []),
      ...wrap(`${qtyTicket(i.quantity, i.unit)} ${i.name}`),
      ...i.options.flatMap((op) => wrap(`+ ${op}`, '   ')),
      ...(i.notes ? wrap(`OBS: ${i.notes}`, '   ') : []),
      ...(changed && change.fromNotes && change.fromNotes !== i.notes
        ? wrap(`(OBS ANTERIOR: ${change.fromNotes})`, '   ')
        : []),
      line('='),
    ].join('\n');
    const r = await one(
      tx,
      `INSERT INTO print_jobs (tenant_id, dedupe_key, kind, target, order_id, payload, created_by)
       VALUES ($1,$2,'kitchen_ticket',$3,$4,$5,$6) ON CONFLICT (tenant_id, dedupe_key) DO NOTHING RETURNING id`,
      [
        ctx.tenantId,
        `order:${orderId}:item:${itemId}:${change.kind}:${Date.now()}`,
        (i.sector ?? 'Cozinha').slice(0, 60),
        orderId,
        text,
        ctx.userId,
      ],
    );
    return r ? 1 : 0;
  }

  /**
   * Enfileira as comandas de cozinha de um pedido novo: uma por cozinha. Pedido de entrega e de
   * retirada sai numa ficha só por impressora (as cozinhas que dividem a impressora vão juntas),
   * para não sair um papel por item. Sem agente ativo, não faz nada.
   */
  async enqueueKitchenTickets(tx: Tx, ctx: Ctx, orderId: string): Promise<number> {
    if (!(await this.hasActiveAgent(tx))) return 0;
    const groups = await this.kitchenGroups(tx, orderId);
    let n = 0;
    for (const g of groups) {
      const t = await this.kitchenTicket(tx, orderId, g);
      if (!t.count) continue;
      const ids = g.map((s) => s.id ?? 'none');
      const r = await one(
        tx,
        `INSERT INTO print_jobs (tenant_id, dedupe_key, kind, target, order_id, payload, created_by)
         VALUES ($1,$2,'kitchen_ticket',$3,$4,$5,$6) ON CONFLICT (tenant_id, dedupe_key) DO NOTHING RETURNING id`,
        [
          ctx.tenantId,
          `order:${orderId}:sector:${sectorsKey(ids)}`,
          g[0]!.name.slice(0, 60),
          orderId,
          t.text,
          ctx.userId,
        ],
      );
      if (r) n++;
    }
    return n;
  }

  /** Cozinhas com itens no pedido, já juntadas por impressora quando é entrega ou retirada. */
  private async kitchenGroups(tx: Tx, orderId: string, onlySector?: string) {
    const rows = await q<{ sector_id: string | null; name: string | null; channel: OrderChannel }>(
      tx,
      `SELECT DISTINCT i.sector_id, s.name, o.channel
         FROM order_items i JOIN orders o ON o.id = i.order_id
         LEFT JOIN production_sectors s ON s.id = i.sector_id
        WHERE i.order_id = $1 AND i.status <> 'cancelled'
        ORDER BY s.name NULLS LAST`,
      [orderId],
    );
    const sectors = rows
      .filter(
        (r) =>
          onlySector === undefined || r.sector_id === (onlySector === 'none' ? null : onlySector),
      )
      .map((r) => ({ id: r.sector_id, name: r.name ?? 'Cozinha' }));
    const bagged = rows[0] && (rows[0].channel === 'delivery' || rows[0].channel === 'pickup');
    return bagged && sectors.length > 1
      ? this.groupByPrinter(tx, sectors)
      : sectors.map((s) => [s]);
  }

  /**
   * Reimpressão (comanda de cozinha), conferência de conta ou via de entrega, sob demanda.
   * `onlySector` (só comanda de cozinha): imprime só os itens daquela cozinha ('none' = itens
   * sem cozinha). É o que a tela do KDS usa, para cada cozinha imprimir só o que ela faz.
   */
  async printOrder(
    ctx: Ctx,
    orderId: string,
    kind: 'kitchen' | 'receipt' | 'delivery',
    onlySector?: string,
    pending = false,
  ) {
    const res = await this.db.withTenant(ctx, async (tx) => {
      if (!(await this.hasActiveAgent(tx)))
        throw new ConflictException('Nenhum agente de impressão ativo. Configure em Impressão.');
      const o = await one(tx, `SELECT id FROM orders WHERE id = $1`, [orderId]);
      if (!o) throw new NotFoundException('Pedido não encontrado');
      const jobs: { target: string; payload: string; kind: string }[] = [];
      if (kind === 'receipt') {
        jobs.push({
          target: 'Caixa',
          payload: await this.receipt(tx, { kind: 'order', id: orderId }),
          kind: 'receipt',
        });
      } else if (kind === 'delivery') {
        jobs.push({
          target: 'Caixa',
          payload: await this.deliverySlip(tx, orderId),
          kind: 'delivery_slip',
        });
      } else {
        let groups = await this.kitchenGroups(tx, orderId, onlySector);
        // "Imprimir o que falta" (aba Impressões, 0.323): só as cozinhas que ainda não receberam
        // a comanda, e sem a marca de reimpressão (é a primeira vez daquele papel).
        const printed = pending ? await this.printedTargets(tx, orderId) : null;
        if (printed) groups = groups.filter((g) => !printed.has(g[0]!.name.slice(0, 60)));
        if (!groups.length) throw new ConflictException('Nada desta cozinha para imprimir');
        for (const g of groups) {
          const t = await this.kitchenTicket(tx, orderId, g);
          if (t.count)
            jobs.push({
              target: g[0]!.name,
              payload: printed ? t.text : `*** REIMPRESSÃO ***\n${t.text}`,
              kind: 'kitchen_ticket',
            });
        }
      }
      const ids: string[] = [];
      for (const j of jobs) {
        const r = await one<{ id: string }>(
          tx,
          `INSERT INTO print_jobs (tenant_id, dedupe_key, kind, target, order_id, payload, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
          [
            ctx.tenantId,
            `order:${orderId}:${j.kind}:${randomUUID()}`,
            j.kind,
            j.target.slice(0, 60),
            orderId,
            j.payload,
            ctx.userId,
          ],
        );
        ids.push(r!.id);
      }
      return q(tx, `${JOB_SELECT} WHERE j.id = ANY($1::uuid[])`, [ids]);
    });
    this.realtime.publish(ctx.tenantId, { type: 'print.changed' });
    return res;
  }

  /** Destinos que já têm comanda de cozinha deste pedido (na fila, imprimindo ou impressa). */
  private async printedTargets(tx: Tx, orderId: string) {
    const rows = await q<{ target: string }>(
      tx,
      `SELECT DISTINCT target FROM print_jobs
        WHERE order_id = $1 AND kind = 'kitchen_ticket' AND status NOT IN ('failed','cancelled')`,
      [orderId],
    );
    return new Set(rows.map((r) => r.target));
  }

  /**
   * O que ainda vai para a impressora neste pedido (aba Impressões, 0.323, pedido do David:
   * "coloque o que ainda vai ser impresso de acordo com o pedido, coloque uma prévia"): a comanda
   * de cada cozinha que ainda não saiu, a conferência de conta e, na entrega, a via do motoboy.
   * Cada papel vem com o texto, para a prévia. O que já saiu fica de fora (está em `orderPrints`).
   */
  async upcomingPrints(ctx: Ctx, orderId: string) {
    return this.db.withTenant(ctx, async (tx) => {
      const o = await one<{ channel: OrderChannel; status: string; tab_id: string | null }>(
        tx,
        `SELECT channel, status, tab_id FROM orders WHERE id = $1`,
        [orderId],
      );
      if (!o) throw new NotFoundException('Pedido não encontrado');
      const agent = await this.hasActiveAgent(tx);
      const rows: {
        key: string;
        kind: 'kitchen_ticket' | 'receipt' | 'delivery_slip';
        print: 'kitchen' | 'receipt' | 'delivery';
        target: string;
        text: string;
      }[] = [];
      if (o.status === 'cancelled') return { agent, rows };
      const printed = await this.printedTargets(tx, orderId);
      for (const g of await this.kitchenGroups(tx, orderId)) {
        const target = g[0]!.name.slice(0, 60);
        if (printed.has(target)) continue;
        const t = await this.kitchenTicket(tx, orderId, g);
        if (t.count)
          rows.push({
            key: `kitchen:${sectorsKey(g.map((s) => s.id ?? 'none'))}`,
            kind: 'kitchen_ticket',
            print: 'kitchen',
            target,
            text: t.text,
          });
      }
      const done = await q<{ kind: string }>(
        tx,
        `SELECT DISTINCT kind FROM print_jobs
          WHERE status NOT IN ('failed','cancelled')
            AND (order_id = $1 OR ($2::uuid IS NOT NULL AND order_id IS NULL
                 AND dedupe_key LIKE 'tab:' || $2 || ':receipt:%'))`,
        [orderId, o.tab_id],
      );
      const has = new Set(done.map((d) => d.kind));
      if (!has.has('receipt'))
        rows.push({
          key: 'receipt',
          kind: 'receipt',
          print: 'receipt',
          target: 'Caixa',
          text: await this.receipt(tx, { kind: 'order', id: orderId }),
        });
      if (o.channel === 'delivery' && !has.has('delivery_slip'))
        rows.push({
          key: 'delivery',
          kind: 'delivery_slip',
          print: 'delivery',
          target: 'Caixa',
          text: await this.deliverySlip(tx, orderId),
        });
      return { agent, rows };
    });
  }

  /**
   * Histórico de impressões de um pedido (o que saiu, quando, para onde, por quem e o texto do
   * papel). Inclui a conferência da comanda inteira em que o pedido entrou.
   */
  async orderPrints(ctx: Ctx, orderId: string) {
    return this.db.withTenant(ctx, async (tx) => {
      const o = await one<{ tab_id: string | null }>(
        tx,
        `SELECT tab_id FROM orders WHERE id = $1`,
        [orderId],
      );
      if (!o) throw new NotFoundException('Pedido não encontrado');
      return q(
        tx,
        `SELECT j.id, j.kind, j.target, j.status, j.created_at AS "createdAt", j.done_at AS "doneAt",
                j.last_error AS "lastError", j.printer_label AS "printerLabel", a.name AS "agentName",
                j.spooled, u.name AS "byName", j.payload AS text
           FROM print_jobs j
           LEFT JOIN print_agents a ON a.id = j.claimed_by
           LEFT JOIN users u ON u.id = j.created_by
          WHERE j.order_id = $1
             OR ($2::uuid IS NOT NULL AND j.order_id IS NULL AND j.dedupe_key LIKE 'tab:' || $2 || ':receipt:%')
          ORDER BY j.created_at DESC, j.id DESC LIMIT 50`,
        [orderId, o.tab_id],
      );
    });
  }

  async testPage(ctx: Ctx, target: string) {
    const res = await this.db.withTenant(ctx, async (tx) => {
      const text = [
        center('COMANDOU'),
        center('Teste de impressão'),
        line(),
        `Destino: ${target}`,
        line(),
      ].join('\n');
      const r = await one<{ id: string }>(
        tx,
        `INSERT INTO print_jobs (tenant_id, dedupe_key, kind, target, payload, created_by)
         VALUES ($1,$2,'test',$3,$4,$5) RETURNING id`,
        [ctx.tenantId, `test:${randomUUID()}`, target, text, ctx.userId],
      );
      return one(tx, `${JOB_SELECT} WHERE j.id = $1`, [r!.id]);
    });
    this.realtime.publish(ctx.tenantId, { type: 'print.changed' });
    return res;
  }

  // ----------------------------------------------------------- lado do agente
  /** Identifica o agente pelo token (só o hash fica no banco). */
  async agentFor(tenantId: string, token: string) {
    if (!token || token.length > 200) return undefined;
    return this.db.withTenant({ tenantId }, (tx) =>
      one<{ id: string; name: string }>(
        tx,
        `SELECT id, name FROM print_agents WHERE token_hash = $1 AND active`,
        [hashToken(token)],
      ),
    );
  }

  async heartbeat(
    tenantId: string,
    agentId: string,
    ip: string | undefined,
    version?: string,
    printers?: { target: string | null; label: string; kind: string }[],
  ) {
    // Voltou a ficar online ou trocou de impressora: a tela Impressão e o ícone do topo
    // atualizam na hora (o CTE enxerga a linha como estava antes do UPDATE).
    const r = await this.db.withTenant({ tenantId }, (tx) =>
      one<{ changed: boolean }>(
        tx,
        `WITH old AS (SELECT last_seen_at, printers FROM print_agents WHERE id = $1)
         UPDATE print_agents p SET last_seen_at = now(), last_ip = $2,
                version = COALESCE($3, p.version), printers = COALESCE($4::jsonb, p.printers)
           FROM old
          WHERE p.id = $1
         RETURNING (old.last_seen_at IS NULL OR old.last_seen_at < now() - interval '2 minutes'
                    OR old.printers IS DISTINCT FROM p.printers) AS changed`,
        [agentId, ip ?? null, version ?? null, printers ? JSON.stringify(printers) : null],
      ),
    );
    if (r?.changed) this.realtime.publish(tenantId, { type: 'print.changed' });
  }

  /**
   * Identidade do restaurante para o aplicativo de impressão: cores, tema e ícone (o mesmo do
   * cardápio e do sistema). Cores desligadas no sistema da equipe (brand_staff_app) não vão.
   */
  async branding(tenantId: string) {
    const r = await this.db.withTenant({ tenantId }, (tx) =>
      one<{
        brandColor: string | null;
        accentColor: string | null;
        theme: string | null;
        staffApp: boolean | null;
        logo: string | null;
        icon: string | null;
      }>(
        tx,
        `SELECT brand_color AS "brandColor", accent_color AS "accentColor", theme,
                brand_staff_app AS "staffApp", logo_image_id AS logo,
                COALESCE(favicon_image_id, logo_image_id) AS icon
           FROM tenant_store_settings`,
      ),
    );
    const colors = r?.staffApp !== false;
    const hex = (v: string | null | undefined) => (v && /^#[0-9a-f]{6}$/i.test(v) ? v : null);
    return {
      brandColor: colors ? hex(r?.brandColor) : null,
      accentColor: colors ? hex(r?.accentColor) : null,
      theme: r?.theme === 'light' || r?.theme === 'dark' ? r.theme : 'auto',
      logoUrl: r?.logo ? `/api/v1/media/${r.logo}` : null,
      iconUrl: r?.icon ? `/api/v1/media/${r.icon}` : null,
    };
  }

  /** Destinos possíveis (setores de produção ativos + "Caixa"), para o aplicativo listar as impressoras. */
  async targets(tenantId: string) {
    const rows = await this.db.withTenant({ tenantId }, (tx) =>
      q<{ name: string }>(tx, `SELECT name FROM production_sectors WHERE active ORDER BY name`),
    );
    return [...new Set([...rows.map((r) => r.name.slice(0, 60)), 'Cozinha', 'Caixa'])];
  }

  /**
   * Reserva até `limit` trabalhos. SKIP LOCKED: dois agentes nunca pegam o mesmo trabalho.
   * Trabalho reservado e não confirmado em PRINT_LEASE_SECONDS volta a ficar disponível.
   * Falha que ainda pode ser tentada espera `retry_at` (não volta a cada 3 segundos).
   */
  async claim(tenantId: string, agentId: string, limit: number, hold?: PrintHold) {
    let expired = 0;
    const out = await this.db.withTenant({ tenantId }, async (tx) => {
      await q(tx, `UPDATE print_agents SET last_seen_at = now() WHERE id = $1`, [agentId]);
      // Validade: o que esperou demais (impressora desligada, computador fora) não sai mais
      // sozinho. Quando a impressora volta, não despeja comandas velhas; quem precisar toca em
      // "Voltar para a fila".
      const max = await this.maxAgeMinutes(tx);
      if (max > 0)
        expired = (
          await q(
            tx,
            `UPDATE print_jobs SET status = 'cancelled', retry_at = NULL,
                    last_error = 'Venceu: esperou mais de ' || $1 || ' min para imprimir e não saiu sozinho.'
              WHERE status = 'queued' AND queued_at < now() - make_interval(mins => $1)
              RETURNING id`,
            [max],
          )
        ).length;
      await q(
        tx,
        `UPDATE print_jobs SET status = 'failed',
                last_error = 'O computador não confirmou se imprimiu. Confira se saiu antes de mandar de novo.'
          WHERE status = 'printing' AND claimed_at < now() - make_interval(secs => $1) AND attempts >= $2`,
        [PRINT_LEASE_SECONDS, PRINT_MAX_ATTEMPTS],
      );
      const jobs = await q<{ id: string; kind: string; target: string; payload: string }>(
        tx,
        `UPDATE print_jobs SET status = 'printing', attempts = attempts + 1, claimed_by = $1,
                claimed_at = now(), retry_at = NULL
          WHERE id IN (
            SELECT id FROM print_jobs
             WHERE attempts < $3
               AND ((status = 'queued' AND (retry_at IS NULL OR retry_at <= now()))
                    OR (status = 'printing' AND claimed_at < now() - make_interval(secs => $4)))
               -- Impressora desligada no computador: o que vai para ela espera aqui, no
               -- Comandou (aparece "Na fila"), em vez de parar na fila do Windows.
               AND NOT (target = ANY($5::text[]))
               AND ($6::boolean OR target = ANY($7::text[]))
             ORDER BY created_at, id LIMIT $2 FOR UPDATE SKIP LOCKED)
          RETURNING id, kind, target, payload, attempts`,
        [
          agentId,
          limit,
          PRINT_MAX_ATTEMPTS,
          PRINT_LEASE_SECONDS,
          hold?.off ?? [],
          hold?.mainOn ?? true,
          hold?.on ?? [],
        ],
      );
      if (!jobs.length) return jobs;
      // Aplicativo antigo não entende negrito, letra grande nem logo: recebe o papel sem as
      // marcas (continua legível e alinhado), até ele se atualizar sozinho.
      const a = await one<{ version: string | null }>(
        tx,
        `SELECT version FROM print_agents WHERE id = $1`,
        [agentId],
      );
      return agentSupportsMarks(a?.version)
        ? jobs
        : jobs.map((j) => ({ ...j, payload: plainPrintText(j.payload) }));
    });
    if (expired) this.realtime.publish(tenantId, { type: 'print.changed' });
    return out;
  }

  maxAgeFor(tenantId: string) {
    return this.db.withTenant({ tenantId }, (tx) => this.maxAgeMinutes(tx));
  }

  /** Validade do que espera para imprimir, em minutos (0 = sem validade). */
  async maxAgeMinutes(tx: Tx) {
    const r = await one<{ m: number }>(
      tx,
      `SELECT print_max_age_minutes AS m FROM tenant_store_settings`,
    );
    return r?.m ?? DEFAULT_PRINT_MAX_AGE;
  }

  /**
   * O que está na fila do Windows do computador agora (o aplicativo manda quando muda). Comanda
   * que saiu da fila do Windows vira "Impresso"; a que o aplicativo apagou de lá (venceu ou
   * "Limpar fila do Windows") vira "Tirado da fila", com o motivo.
   */
  async spool(tenantId: string, agentId: string, snap: SpoolSnapshot) {
    const ids = [...new Set(snap.jobs.map((j) => j.jobId).filter((v): v is string => !!v))];
    const changed = await this.db.withTenant({ tenantId }, async (tx) => {
      const before = await one<{ spool: unknown }>(
        tx,
        `SELECT spool FROM print_agents WHERE id = $1`,
        [agentId],
      );
      await q(tx, `UPDATE print_agents SET spool = $2::jsonb, spool_at = now() WHERE id = $1`, [
        agentId,
        JSON.stringify(snap.jobs),
      ]);
      let n = 0;
      for (const reason of ['expired', 'purged'] as const) {
        const gone = snap.removed.filter((r) => r.reason === reason).map((r) => r.id);
        if (!gone.length) continue;
        n += (
          await q(
            tx,
            `UPDATE print_jobs SET status = 'cancelled', spooled = false, last_error = $3
              WHERE id = ANY($1::uuid[]) AND claimed_by = $2 AND status IN ('done','printing')
              RETURNING id`,
            [
              gone,
              agentId,
              reason === 'expired'
                ? 'Venceu: ficou parado na fila do Windows e o computador apagou sem imprimir.'
                : 'Apagado da fila do Windows sem imprimir.',
            ],
          )
        ).length;
      }
      n += (
        await q(
          tx,
          `UPDATE print_jobs SET spooled = true
            WHERE id = ANY($1::uuid[]) AND claimed_by = $2 AND status = 'done' AND NOT spooled
            RETURNING id`,
          [ids, agentId],
        )
      ).length;
      n += (
        await q(
          tx,
          `UPDATE print_jobs SET spooled = false, done_at = now()
            WHERE claimed_by = $2 AND spooled AND NOT (id = ANY($1::uuid[]))
            RETURNING id`,
          [ids, agentId],
        )
      ).length;
      return n > 0 || JSON.stringify(before?.spool ?? null) !== JSON.stringify(snap.jobs);
    });
    if (changed) this.realtime.publish(tenantId, { type: 'print.changed' });
  }

  /**
   * Resultado do agente. `sent`: a falha veio depois de o texto chegar à impressora ou à fila do
   * sistema (ex.: o Windows aceitou e a impressora deu erro, ou o computador desistiu de esperar):
   * pode ter saído, então NÃO volta sozinho para a fila (era o que imprimia várias cópias).
   * Trabalho tirado da fila enquanto imprimia responde 409 (o agente só ignora).
   */
  async result(
    tenantId: string,
    agentId: string,
    jobId: string,
    ok: boolean,
    error?: string,
    sent = false,
    printer?: string,
    spooled = false,
  ) {
    const r = await this.db.withTenant({ tenantId }, (tx) =>
      one(
        tx,
        `UPDATE print_jobs
            SET status = CASE WHEN $3 THEN 'done' WHEN $6 OR attempts >= $5 THEN 'failed' ELSE 'queued' END,
                done_at = CASE WHEN $3 THEN now() ELSE NULL END,
                last_error = CASE WHEN $3 THEN NULL ELSE $4 END,
                -- Espera antes de tentar de novo: 10 s, 20 s, 40 s, 80 s (até 5 min).
                retry_at = CASE WHEN $3 OR $6 OR attempts >= $5 THEN NULL
                                ELSE now() + make_interval(secs => LEAST(300, 10 * power(2, GREATEST(attempts - 1, 0)))) END,
                printer_label = COALESCE($7, printer_label),
                -- Entregue à fila do Windows: "Enviado" até sair de lá (o aplicativo conta).
                spooled = $3 AND $8
          WHERE id = $1 AND claimed_by = $2 AND status = 'printing'
          RETURNING id, status`,
        [
          jobId,
          agentId,
          ok,
          error?.slice(0, 300) ?? 'Falha na impressora',
          PRINT_MAX_ATTEMPTS,
          !ok && sent,
          printer?.slice(0, 80) ?? null,
          spooled,
        ],
      ),
    );
    if (!r) throw new ConflictException('Trabalho não está reservado para este agente');
    this.realtime.publish(tenantId, { type: 'print.changed' });
    return r;
  }

  /**
   * Pedidos da tela Impressão para o computador (vão na resposta do heartbeat): limpar os
   * documentos do Comandou da fila do sistema e tirar impressoras do aplicativo.
   */
  async agentCommands(
    tenantId: string,
    agentId: string,
    ack?: { purgedAt?: string; removed?: (string | null)[] },
  ) {
    return this.db.withTenant({ tenantId }, async (tx) => {
      if (ack?.purgedAt)
        await q(
          tx,
          `UPDATE print_agents SET purge_requested_at = NULL
            WHERE id = $1 AND date_trunc('milliseconds', purge_requested_at) <= $2::timestamptz`,
          [agentId, ack.purgedAt],
        );
      if (ack?.removed?.length)
        await q(
          tx,
          `UPDATE print_agents SET printer_removals = NULLIF((
             SELECT jsonb_agg(x) FROM jsonb_array_elements(COALESCE(printer_removals, '[]')) x
              WHERE NOT (COALESCE((x #>> '{}') = ANY($2::text[]), false)
                         OR (x = 'null'::jsonb AND $3)))
             , '[]'::jsonb)
            WHERE id = $1`,
          [agentId, ack.removed.filter((t): t is string => t !== null), ack.removed.includes(null)],
        );
      const r = await one<{ purge: Date | null; remove: (string | null)[] | null }>(
        tx,
        `SELECT purge_requested_at AS purge, printer_removals AS remove FROM print_agents WHERE id = $1`,
        [agentId],
      );
      return {
        purge: r?.purge ? new Date(r.purge).toISOString() : null,
        remove: Array.isArray(r?.remove) ? r.remove : [],
      };
    });
  }
}

/** Forma impressa: o pago no aplicativo sai como "Pago no iFood · PIX". */
function paidLabel(p: {
  method: RecordedPaymentMethod;
  app_channel: string | null;
  app_method: PaymentMethod | null;
}) {
  return recordedPaymentLabel(p.method, {
    channelLabel: p.app_channel ? channelInfo(p.app_channel).label : null,
    method: p.app_method,
  });
}
