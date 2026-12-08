import { randomInt } from 'node:crypto';
import { ACCESS_KEY_PATTERN, mod11Digit, normalizeDocument } from '@comandou/shared';
import { UF_IBGE, type Uf } from '@comandou/shared/sefaz';

/**
 * Chave de acesso da NF-e/NFC-e (44 posições):
 * cUF(2) AAMM(4) CNPJ(14) modelo(2) série(3) número(9) tpEmis(1) cNF(8) DV(1).
 * O CNPJ pode ter letras (o de 2026); o DV é o módulo 11 com o valor do caractere menos 48,
 * o mesmo do CNPJ com letras (para números dá o cálculo de sempre).
 */
export interface PartesChave {
  uf: Uf;
  /** Ano e mês da emissão (AAMM), da data de emissão no fuso do restaurante. */
  aamm: string;
  /** CNPJ do emitente (14 posições; CPF de produtor rural vai com 3 zeros na frente). */
  cnpj: string;
  modelo: '55' | '65';
  serie: number;
  numero: number;
  /** Forma de emissão: 1 normal, 6 SVC-AN, 7 SVC-RS, 9 contingência off-line da NFC-e. */
  tpEmis: number;
  /** Código numérico de 8 dígitos (sorteado uma vez e guardado com a nota). */
  cNF: string;
}

export class ChaveInvalida extends Error {}

/** As 43 posições antes do dígito verificador. */
function semDv(p: PartesChave): string {
  const cnpj = normalizeDocument(p.cnpj).padStart(14, '0');
  if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(cnpj)) throw new ChaveInvalida('CNPJ do emitente inválido');
  if (!/^\d{4}$/.test(p.aamm)) throw new ChaveInvalida('AAMM inválido');
  if (!Number.isInteger(p.serie) || p.serie < 0 || p.serie > 999)
    throw new ChaveInvalida('série fora de 0 a 999');
  if (!Number.isInteger(p.numero) || p.numero < 1 || p.numero > 999_999_999)
    throw new ChaveInvalida('número fora de 1 a 999.999.999');
  if (!/^\d$/.test(String(p.tpEmis))) throw new ChaveInvalida('tpEmis inválido');
  if (!/^\d{8}$/.test(p.cNF)) throw new ChaveInvalida('cNF com 8 dígitos');
  return (
    String(UF_IBGE[p.uf]) +
    p.aamm +
    cnpj +
    p.modelo +
    String(p.serie).padStart(3, '0') +
    String(p.numero).padStart(9, '0') +
    String(p.tpEmis) +
    p.cNF
  );
}

/** Monta a chave de 44 posições. */
export function montarChave(p: PartesChave): string {
  const base = semDv(p);
  return base + String(mod11Digit(base));
}

/** Dígito verificador (cDV) de uma chave montada. */
export const dvDaChave = (chave: string) => Number(chave.slice(43));

/** A chave tem o formato e o dígito certos? */
export function chaveValida(chave: string): boolean {
  return ACCESS_KEY_PATTERN.test(chave) && mod11Digit(chave.slice(0, 43)) === Number(chave[43]);
}

/** Desmonta a chave (para conferir respostas e a SEFAZ simulada). */
export function lerChave(chave: string) {
  if (!chaveValida(chave)) throw new ChaveInvalida('chave de acesso inválida');
  return {
    cUF: chave.slice(0, 2),
    aamm: chave.slice(2, 6),
    cnpj: chave.slice(6, 20),
    modelo: chave.slice(20, 22),
    serie: Number(chave.slice(22, 25)),
    numero: Number(chave.slice(25, 34)),
    tpEmis: Number(chave.slice(34, 35)),
    cNF: chave.slice(35, 43),
    dv: Number(chave.slice(43)),
  };
}

/**
 * Sorteia o código numérico (cNF): 8 dígitos, diferente do número da nota (a SEFAZ recusa
 * cNF igual ao nNF) e sem todos os dígitos iguais.
 */
export function sortearCnf(numero: number, rand: (max: number) => number = randomInt): string {
  for (;;) {
    const c = String(rand(100_000_000)).padStart(8, '0');
    if (c === String(numero).padStart(8, '0') || /^(\d)\1{7}$/.test(c)) continue;
    return c;
  }
}
