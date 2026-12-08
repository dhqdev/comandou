/** Tipos da Focus simulada (ver sim.mjs), para os testes da API. */
export const MODES: Record<string, string>;
export const CENTS_RULES: Record<number, string>;

export interface SimNote {
  ref: string;
  kind: 'nfce' | 'nfe';
  status: string;
  numero: string;
  serie: string;
  chave: string;
  total: number;
  offline?: boolean;
  settledAt?: string;
  payload: Record<string, unknown>;
}

export class FocusSim {
  constructor(opts?: {
    publicUrl?: string;
    uf?: string;
    delayMs?: number;
    now?: () => Date;
    random?: () => number;
  });
  mode: string;
  cancelRefuse: boolean;
  notes: Map<string, SimNote>;
  log: { at: string; method: string; path: string; status: number; result: string }[];
  setMode(mode: string): boolean;
  settleContingency(): number;
  reset(): void;
}

export function keyDigit(key43: string): number;
export function noteTotal(payload: unknown): number;
