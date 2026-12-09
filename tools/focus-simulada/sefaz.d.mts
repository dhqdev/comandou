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

export interface SefazReceived {
  chave: string;
  cnpjDest: string;
  emitCnpj: string;
  nome: string;
  vNF: string;
  numero: number;
  dhEmi: string;
  nProt: string;
  /** Manifestações registradas (210200, 210210, 210220, 210240). */
  manif: string[];
  cancelled: boolean;
  /** Nota completa liberada (depois da ciência ou da confirmação). */
  full: boolean;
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
  received: Map<string, SefazReceived>;
  dfe: { nsu: number; cnpj: string; schema: string; xml: string }[];
  /** Espera depois do "nenhum documento" (137); 0 deixa buscar de novo na hora. */
  dfeWaitMs: number;
  addReceived(o: {
    cnpjDest: string;
    emitCnpj?: string;
    nome?: string;
    vNF?: string;
    numero?: number;
  }): string;
  cancelReceived(chave: string, xJust?: string): boolean;
  setMode(mode: string): boolean;
  settle(): void;
  reset(): void;
}

export function operationOf(path: string, contentType?: string): string;
