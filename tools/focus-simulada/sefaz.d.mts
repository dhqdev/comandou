/** Tipos da SEFAZ simulada (ver sefaz.mjs), para os testes da API. */
export const SEFAZ_MODES: Record<string, string>;

export interface SefazNote {
  chave: string;
  cStat: string;
  xMotivo: string;
  nProt?: string;
  tpEmis: string;
  vNF: string;
  modelo: string;
  numero: number;
  serie: number;
  cnpj: string;
  cancelled?: boolean;
  events: { tp: string; nSeq: number; nProt: string; evento: string; ret: string }[];
  createdAt: string;
}

export class SefazSim {
  constructor(opts?: { now?: () => Date; random?: () => number });
  mode: string;
  cancelRefuse: boolean;
  held: boolean;
  notes: Map<string, SefazNote>;
  numbers: Map<string, string>;
  voided: { modelo: string; serie: number; de: number; ate: number; nProt: string }[];
  log: { at: string; operation: string; status: number; cStat: string }[];
  setMode(mode: string): boolean;
  settle(): void;
  reset(): void;
}

export function operationOf(path: string, contentType?: string): string;
