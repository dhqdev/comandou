import type { PlanModule } from '@comandou/shared';

/**
 * Partes do sistema fora da assinatura do restaurante (Super Admin › Preço), vindas do
 * `/auth/me`. Guardadas aqui também para o código sem React (contadores do menu, importação do
 * cardápio) não chamar rota que a API recusa com `plan_module_off`.
 */
let off: readonly string[] = [];

export function setPlanModulesOff(list: readonly string[] | undefined | null): void {
  off = list ?? [];
}

export function planModuleOn(m: PlanModule): boolean {
  return !off.includes(m);
}
