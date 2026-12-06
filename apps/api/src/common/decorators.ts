import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Permission, PlanModule as PlanModuleKey } from '@comandou/shared';
import type { Request } from 'express';

/** Rota não exige tenant (ex.: health check da plataforma). */
export const SKIP_TENANT = 'cm:skip-tenant';
export const SkipTenant = () => SetMetadata(SKIP_TENANT, true);

/** Rota não exige sessão (ex.: login). Ainda exige tenant, salvo @SkipTenant. */
export const PUBLIC = 'cm:public';
export const Public = () => SetMetadata(PUBLIC, true);

/** Rota sem o cabeçalho anti-CSRF (webhook de terceiro, autenticado por token próprio). */
export const SKIP_CSRF = 'cm:skip-csrf';
export const SkipCsrf = () => SetMetadata(SKIP_CSRF, true);

/** Rota que continua funcionando com o restaurante bloqueado pela cobrança (entrar, pagar). */
export const ALLOW_BLOCKED = 'cm:allow-blocked';
export const AllowWhenBlocked = () => SetMetadata(ALLOW_BLOCKED, true);
/**
 * Restaurante bloqueado pela cobrança: rotas de controladores liberados (receber, fechar caixa,
 * nota fiscal, impressão, cozinha, entregas) continuam; esta marca bloqueia uma rota mesmo
 * assim (o que começa venda nova: pedido novo, comanda nova).
 */
export const BlockWhenBilling = () => SetMetadata(ALLOW_BLOCKED, false);

/**
 * Parte do sistema que precisa estar ligada na assinatura (Super Admin › Preço). Sem ela, a rota
 * responde 403 `plan_module_off` (leitura também). Ver PLAN_MODULES em @comandou/shared.
 */
export const PLAN_MODULE = 'cm:plan-module';
export const PlanModule = (m: PlanModuleKey) => SetMetadata(PLAN_MODULE, m);

export const PERMISSION = 'cm:permission';
/** Exige ao menos UMA das permissões informadas. */
export const RequirePermission = (...p: [Permission, ...Permission[]]) =>
  SetMetadata(PERMISSION, p);

export const CurrentTenant = createParamDecorator((_: unknown, ctx: ExecutionContext) => {
  const req = ctx.switchToHttp().getRequest<Request>();
  return req.tenant!;
});

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext) => {
  const req = ctx.switchToHttp().getRequest<Request>();
  return req.user!;
});
