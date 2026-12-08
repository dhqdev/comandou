/** Formatos do Brasil usados nos cadastros (painel e restaurante). */
import { normalizeDocument } from '@comandou/shared';

export const UFS = [
  'AC',
  'AL',
  'AM',
  'AP',
  'BA',
  'CE',
  'DF',
  'ES',
  'GO',
  'MA',
  'MG',
  'MS',
  'MT',
  'PA',
  'PB',
  'PE',
  'PI',
  'PR',
  'RJ',
  'RN',
  'RO',
  'RR',
  'RS',
  'SC',
  'SE',
  'SP',
  'TO',
];

export const onlyDigits = (v: string) => v.replace(/\D/g, '');

/** CPF (000.000.000-00) enquanto digita: só números. */
export function maskCpf(v: string) {
  return onlyDigits(v)
    .slice(0, 11)
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2');
}

/**
 * CNPJ (00.000.000/0000-00) enquanto digita. O CNPJ novo (desde 07/2026) pode ter letras nas 12
 * primeiras posições: elas ficam, em maiúsculas (12.ABC.345/01DE-35).
 */
export function maskCnpj(v: string) {
  return normalizeDocument(v)
    .slice(0, 14)
    .replace(/^(\w{2})(\w)/, '$1.$2')
    .replace(/^(\w{2})\.(\w{3})(\w)/, '$1.$2.$3')
    .replace(/\.(\w{3})(\w)/, '.$1/$2')
    .replace(/(\w{4})(\w)/, '$1-$2');
}

/**
 * CPF ou CNPJ enquanto digita: com até 11 números é CPF; com letra ou mais de 11, CNPJ (que pode
 * ter letras). Para gravar, use `normalizeDocument` (nunca `onlyDigits`: tiraria as letras).
 */
export function maskDocument(v: string) {
  const d = normalizeDocument(v).slice(0, 14);
  return d.length <= 11 && /^\d*$/.test(d) ? maskCpf(d) : maskCnpj(d);
}

/**
 * Teclado de campo que aceita CNPJ: com letras (o CNPJ novo pode ter), maiúsculas e sem corretor.
 * `<TextField {...DOCUMENT_KEYBOARD} />` no lugar de `inputMode="numeric"`.
 */
export const DOCUMENT_KEYBOARD = {
  inputMode: 'text',
  autoCapitalize: 'characters',
  autoCorrect: 'off',
  spellCheck: false,
} as const;

/** (11) 98765-4321 ou (11) 3456-7890 enquanto digita. */
export function maskPhone(v: string) {
  const d = onlyDigits(v).slice(0, 11);
  if (d.length <= 2) return d ? `(${d}` : '';
  const rest = d.slice(2);
  const split = d.length === 11 ? 5 : 4;
  return `(${d.slice(0, 2)}) ${rest.length > split ? `${rest.slice(0, split)}-${rest.slice(split)}` : rest}`;
}
