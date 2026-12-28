import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { ORDER_CHANNELS, ORDER_STATUSES, ordersLimitedToOwn, roleHas } from '@comandou/shared';
import { AgendaService } from '../agenda/agenda.service';
import { normalizePhone } from '../messaging/messaging.service';
import { CashService } from '../cash/cash.service';
import { ctxOf } from '../common/context';
import {
  AllowWhenBlocked,
  BlockWhenBilling,
  CurrentTenant,
  CurrentUser,
  RequirePermission,
} from '../common/decorators';
import { requireKey, validIdempotencyKey } from '../common/idempotency';
import {
  Adjust,
  CreateOrder,
  EditOrderItems,
  FiadoIn,
  money,
  Payment,
  reason,
  Transition,
  uuid,
} from '../common/schemas';
import { ZodPipe } from '../common/zod.pipe';
import type { AuthenticatedUser, ResolvedTenant } from '../tenancy/tenant.types';
import { OrdersService } from './orders.service';

const ListQuery = z.object({
  status: z
    .string()
    .optional()
    .transform((s) => (s ? s.split(',') : undefined))
    .pipe(z.array(z.enum(ORDER_STATUSES)).optional()),
  channel: z.enum(ORDER_CHANNELS).optional(),
  active: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  /** Só os pedidos lançados por quem pede (app do garçom: "Meus pedidos"). */
  mine: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  /** Concluídos com saldo a pagar ("a receber" ou aguardando o acerto do entregador). */
  openBalance: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  /** Prontos para levar à mesa (app do garçom). */
  toServe: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  /** Cancelados com Pix a devolver (aviso do PDV). */
  pixRefund: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

const isoTs = z.string().datetime({ offset: true });
const Period = z
  .string()
  .transform((s) => s.split(','))
  .pipe(z.tuple([z.string().regex(/^[\w-]{1,40}$/), isoTs, isoTs]))
  .transform(([key, from, to]) => ({ key, from, to }));
const CountsQuery = z.object({
  r: z
    .union([z.string(), z.array(z.string())])
    .transform((v) => (Array.isArray(v) ? v : [v]))
    .pipe(z.array(Period).min(1).max(16)),
});

/** Período dos concluídos e cancelados (em geral hoje, no relógio do navegador). */
const StatusCountsQuery = z
  .object({ from: isoTs.optional(), to: isoTs.optional() })
  .refine((f) => !f.from === !f.to, { message: 'Informe o começo e o fim do período' });

const Refund = z.object({ cashSessionId: uuid, amount: money, reason });
/** Trocar o cliente do pedido (0.323): da ficha (id) ou só nome e telefone. */
const SetCustomer = z
  .object({
    customerId: z.string().uuid().nullable(),
    name: z.string().trim().max(80).optional(),
    phone: z.string().trim().max(30).optional(),
  })
  .refine((b) => b.customerId || (b.name && b.name.length > 0), {
    message: 'Escolha um cliente ou digite o nome',
  });

/** Bloqueio por cobrança não trava o que termina a venda já feita (só pedidos novos). */
@AllowWhenBlocked()
@Controller({ path: 'orders', version: '1' })
export class OrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly cash: CashService,
    private readonly agenda: AgendaService,
  ) {}

  /**
   * Vender fiado num pedido já lançado (menu de ações do pedido): quem deve, o WhatsApp e quando
   * paga. Na venda nova vai junto no POST /orders (`fiado`). Vai para a Agenda pessoal de quem vendeu
   * (tag Fiado) e, no dia e hora, o WhatsApp do restaurante cobra o cliente. Dar fiado é o mesmo
   * poder do "a receber" (gerente).
   */
  @Post(':id/fiado')
  @RequirePermission('orders:write')
  @HttpCode(200)
  async fiado(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(FiadoIn)) b: z.infer<typeof FiadoIn>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    if (!roleHas(u.role, 'orders:cancel'))
      throw new ForbiddenException('Vender fiado exige o gerente');
    const ctx = ctxOf(t, u, req);
    const r = await this.agenda.fiado(ctx, id, b);
    return { ...r, order: await this.orders.get(ctx, id) };
  }

  @Get()
  @RequirePermission('orders:read')
  list(
    @Query(new ZodPipe(ListQuery)) f: z.infer<typeof ListQuery>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.orders.list(ctxOf(t, u), f);
  }

  /** Pedidos por período: `r=chave,deISO,ateISO` (repetido, até 16 períodos). */
  @Get('period-counts')
  @RequirePermission('orders:read')
  periodCounts(
    @Query(new ZodPipe(CountsQuery)) f: z.infer<typeof CountsQuery>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.orders.periodCounts(ctxOf(t, u), f.r);
  }

  /**
   * Quantos pedidos há em cada situação, sem baixar as listas: todos os que estão em aberto e, com
   * `from`/`to`, os concluídos e cancelados do período (rodapé do PDV, bolinha de Pedidos, Menu).
   */
  @Get('status-counts')
  @RequirePermission('orders:read')
  statusCounts(
    @Query(new ZodPipe(StatusCountsQuery)) f: z.infer<typeof StatusCountsQuery>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.orders.statusCounts(ctxOf(t, u), f);
  }

  @Get(':id')
  @RequirePermission('orders:read')
  get(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.orders.get(ctxOf(t, u), id);
  }

  /** Percurso do pedido (aba Histórico): o registro do pedido, dos pagamentos e da corrida. */
  @Get(':id/timeline')
  @RequirePermission('orders:read')
  timeline(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.orders.timeline(ctxOf(t, u), id);
  }

  /** Cria pedido. Envie `Idempotency-Key` para que reenvios (rede instável) não dupliquem o pedido. */
  @Post()
  @BlockWhenBilling()
  @RequirePermission('orders:write')
  async create(
    @Body(new ZodPipe(CreateOrder)) b: z.infer<typeof CreateOrder>,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    const { fiado, ...input } = b;
    const ctx = ctxOf(t, u, req);
    // Pontos e cupons do cliente: as mesmas pessoas que usam o PIN no balcão.
    if ((input.rewardId || input.couponCode) && !roleHas(u.role, 'orders:manage'))
      throw new ForbiddenException('Usar pontos e cupons do cliente fica com o caixa ou o gerente');
    // Venda fiado: confere tudo ANTES de lançar, para não sobrar pedido sem o fiado.
    if (fiado) {
      if (!roleHas(u.role, 'orders:cancel'))
        throw new ForbiddenException('Vender fiado exige o gerente');
      if (!normalizePhone(fiado.phone))
        throw new UnprocessableEntityException('WhatsApp do cliente inválido: use DDD + número');
    }
    const order = await this.orders.create(ctx, input, validIdempotencyKey(key));
    if (!fiado) return order;
    await this.agenda.fiado(ctx, order.id, fiado);
    return this.orders.get(ctx, order.id);
  }

  /** O garçom só pede cancelamento (com motivo); quem gere pedidos faz as demais transições. */
  @Post(':id/status')
  @RequirePermission('orders:write')
  async status(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(Transition)) b: z.infer<typeof Transition>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    const ctx = ctxOf(t, u, req);
    if (ordersLimitedToOwn(u.role)) {
      if (b.to !== 'cancel_requested')
        throw new ForbiddenException('O garçom só pode solicitar o cancelamento');
      await this.orders.get(ctx, id); // fora do alcance do garçom: 404
    }
    return this.orders.transition(ctx, id, b.to, b);
  }

  /** Pedido de mesa entregue na mesa ("Entreguei"). Pago, conclui; ver OrdersService.markServed. */
  @Post(':id/served')
  @RequirePermission('orders:write')
  @HttpCode(200)
  served(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.orders.markServed(ctxOf(t, u, req), id);
  }

  @Patch(':id/adjustments')
  @RequirePermission('orders:manage')
  adjust(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(Adjust)) b: z.infer<typeof Adjust>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.orders.adjust(ctxOf(t, u, req), id, b);
  }

  /** Troca o cliente do pedido (0.323): outro da ficha, ou só nome e telefone. */
  @Patch(':id/customer')
  @RequirePermission('orders:manage')
  async setCustomer(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(SetCustomer)) b: z.infer<typeof SetCustomer>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    const phone = b.phone ? normalizePhone(b.phone) : null;
    if (b.phone && b.phone.replace(/\D/g, '') && !phone)
      throw new UnprocessableEntityException('Telefone inválido: use DDD + número');
    return this.orders.setCustomer(ctxOf(t, u, req), id, {
      customerId: b.customerId,
      name: b.name ?? null,
      phone,
    });
  }

  /**
   * Edita os itens do pedido (acrescentar, quantidade, observação, tirar). Tirar e diminuir
   * exigem `orders:cancel` (conferido no serviço).
   */
  @Patch(':id/items')
  @RequirePermission('orders:manage')
  editItems(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(EditOrderItems)) b: z.infer<typeof EditOrderItems>,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.orders.editItems(ctxOf(t, u, req), id, b);
  }

  /** Cancela um item do pedido (com motivo). Exige gerente. */
  @Post(':id/items/:itemId/cancel')
  @RequirePermission('orders:cancel')
  cancelItem(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('itemId', new ParseUUIDPipe()) itemId: string,
    @Body(new ZodPipe(z.object({ reason: z.string().trim().max(300).optional() })))
    b: { reason?: string },
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.orders.cancelItem(ctxOf(t, u, req), id, itemId, b.reason);
  }

  @Post(':id/move')
  @RequirePermission('tables:operate')
  move(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(z.object({ tabId: uuid }))) b: { tabId: string },
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.orders.moveToTab(ctxOf(t, u, req), id, b.tabId);
  }

  /** Pagamento de um pedido. Exige caixa aberto e `Idempotency-Key`. */
  @Post(':id/payments')
  @RequirePermission('payments:create')
  pay(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(Payment)) b: z.infer<typeof Payment>,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.cash.payOrder(ctxOf(t, u, req), id, b, requireKey(key));
  }
}

/** Bloqueio por cobrança não trava o que termina a venda já feita (só pedidos novos). */
@AllowWhenBlocked()
@Controller({ path: 'payments', version: '1' })
export class PaymentsController {
  constructor(private readonly cash: CashService) {}

  @Post(':id/refunds')
  @RequirePermission('payments:refund')
  refund(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(Refund)) b: z.infer<typeof Refund>,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentTenant() t: ResolvedTenant,
    @CurrentUser() u: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.cash.refund(ctxOf(t, u, req), id, b, requireKey(key));
  }
}
