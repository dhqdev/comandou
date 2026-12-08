import { trialSlugOf } from '@comandou/shared';

/** Endereço a partir do nome, sem hífen: "Fumaça Burger & Co." -> "fumacaburgerco". */
export function trialSlug(name: string): string {
  return trialSlugOf(name) || 'restaurante';
}
