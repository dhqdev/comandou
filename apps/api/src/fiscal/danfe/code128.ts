/**
 * Código de barras Code 128 da chave de acesso no DANFE (Manual de Orientação do Contribuinte,
 * Anexo II: "código de barras unidimensional padrão CODE-128C"). A chave de hoje tem só números
 * e sai inteira no conjunto C (dois números por símbolo). A chave com o CNPJ de letras
 * (NT 2025.001) tem letras: os trechos de números seguem no conjunto C e as letras vão no B,
 * trocando no meio, para o código não ficar fino demais.
 */

/** Larguras barra/espaço de cada símbolo (0 a 105) e a parada (106). */
const PATTERNS = [
  '212222',
  '222122',
  '222221',
  '121223',
  '121322',
  '131222',
  '122213',
  '122312',
  '132212',
  '221213',
  '221312',
  '231212',
  '112232',
  '122132',
  '122231',
  '113222',
  '123122',
  '123221',
  '223211',
  '221132',
  '221231',
  '213212',
  '223112',
  '312131',
  '311222',
  '321122',
  '321221',
  '312212',
  '322112',
  '322211',
  '212123',
  '212321',
  '232121',
  '111323',
  '131123',
  '131321',
  '112313',
  '132113',
  '132311',
  '211313',
  '231113',
  '231311',
  '112133',
  '112331',
  '132131',
  '113123',
  '113321',
  '133121',
  '313121',
  '211331',
  '231131',
  '213113',
  '213311',
  '213131',
  '311123',
  '311321',
  '331121',
  '312113',
  '312311',
  '332111',
  '314111',
  '221411',
  '431111',
  '111224',
  '111422',
  '121124',
  '121421',
  '141122',
  '141221',
  '112214',
  '112412',
  '122114',
  '122411',
  '142112',
  '142211',
  '241211',
  '221114',
  '413111',
  '241112',
  '134111',
  '111242',
  '121142',
  '121241',
  '114212',
  '124112',
  '124211',
  '411212',
  '421112',
  '421211',
  '212141',
  '214121',
  '412121',
  '111143',
  '111341',
  '131141',
  '114113',
  '114311',
  '411113',
  '411311',
  '113141',
  '114131',
  '311141',
  '411131',
  '211412',
  '211214',
  '211232',
  '2331112',
];
export const CODE128_PATTERNS: readonly string[] = PATTERNS;

const START_B = 104;
const START_C = 105;
const TO_C = 99;
const TO_B = 100;
const STOP = 106;

/** Símbolos (valores 0 a 106) da mensagem, com início, troca de conjunto, conferência e parada. */
export function code128Values(text: string): number[] {
  if (!/^[\x20-\x7e]*$/.test(text)) throw new Error('Code 128: só caracteres ASCII visíveis');
  // Trechos de números com 4 ou mais (ou a mensagem inteira, se for só números em par) vão no C.
  const digitsAt = (i: number) => {
    let n = 0;
    while (i + n < text.length && /\d/.test(text[i + n]!)) n++;
    return n;
  };
  const values: number[] = [];
  let set: 'B' | 'C' | null = null;
  let i = 0;
  while (i < text.length) {
    const run = digitsAt(i);
    const useC = run >= 4 || (i === 0 && run === text.length && run % 2 === 0 && run > 0);
    if (useC) {
      // Número ímpar de dígitos: o primeiro vai no B, o resto em pares no C.
      if (run % 2 === 1) {
        if (set !== 'B') {
          values.push(set === null ? START_B : TO_B);
          set = 'B';
        }
        values.push(text.charCodeAt(i) - 32);
        i++;
      }
      if (set !== 'C') {
        values.push(set === null ? START_C : TO_C);
        set = 'C';
      }
      const end = i + (run - (run % 2 === 1 ? 1 : 0));
      for (; i < end; i += 2) values.push(Number(text.slice(i, i + 2)));
      continue;
    }
    if (set !== 'B') {
      values.push(set === null ? START_B : TO_B);
      set = 'B';
    }
    values.push(text.charCodeAt(i) - 32);
    i++;
  }
  if (set === null) values.push(START_B);
  const check = values.reduce((sum, v, k) => sum + v * (k === 0 ? 1 : k), 0) % 103;
  return [...values, check, STOP];
}

/** Larguras alternadas barra, espaço, barra… (em módulos), com a margem de silêncio fora. */
export function code128Widths(text: string): number[] {
  return code128Values(text).flatMap((v) => [...PATTERNS[v]!].map(Number));
}
