import { fromCents, toCents } from '@comandou/shared';
import type { Uf } from '@comandou/shared/sefaz';

/** Fuso de cada estado (sem horário de verão desde 2019). Fernando de Noronha fica de fora. */
const FUSO_UF: Partial<Record<Uf, string>> = {
  AC: 'America/Rio_Branco',
  AM: 'America/Manaus',
  RO: 'America/Porto_Velho',
  RR: 'America/Boa_Vista',
  MT: 'America/Cuiaba',
  MS: 'America/Campo_Grande',
};

export const fusoDaUf = (uf: Uf) => FUSO_UF[uf] ?? 'America/Sao_Paulo';

/**
 * Data e hora no formato da SEFAZ (`AAAA-MM-DDThh:mm:ss-03:00`), no fuso do restaurante.
 * A NFC-e é recusada com hora atrasada (704) ou adiantada (703): use sempre o relógio do servidor.
 */
export function dataHoraSefaz(d: Date, timeZone = 'America/Sao_Paulo'): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  ) as Record<string, string>;
  const local = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  const offMin = Math.round((local - Math.floor(d.getTime() / 1000) * 1000) / 60_000);
  const sign = offMin < 0 ? '-' : '+';
  const abs = Math.abs(offMin);
  const off = `${sign}${String(Math.trunc(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}${off}`;
}

/** AAMM da chave a partir do dhEmi (a data já está no fuso do restaurante). */
export const aammDe = (dhEmi: string) => dhEmi.slice(2, 4) + dhEmi.slice(5, 7);

/** Dia (01 a 31) do dhEmi, para o QR Code da contingência. */
export const diaDe = (dhEmi: string) => dhEmi.slice(8, 10);

/** Centavos de um valor do conteúdo da nota ('12.90'); vazio é 0. */
export function centavos(v: unknown): number {
  if (v === null || v === undefined || v === '') return 0;
  return toCents(String(v));
}

/** Valor com 2 casas (TDec_1302). */
export const dinheiro = (cents: number) => fromCents(cents);

/** Valor que só vai no XML quando é maior que zero (TDec_1302Opc: vDesc, vOutro, vFrete). */
export const dinheiroOpc = (cents: number) => (cents > 0 ? fromCents(cents) : null);

/**
 * Alíquota em percentual com 2 a 4 casas (TDec_0302a04: '0.90', '18.00', '1.6500' não; '1.65').
 * Arredonda na 4ª casa.
 */
export function aliquota(v: string | number | null | undefined): string {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n) || n < 0 || n >= 1000) throw new RangeError(`alíquota inválida: ${v}`);
  const fixed = (Math.round(n * 10_000) / 10_000).toFixed(4);
  return fixed.replace(/(\.\d\d\d?)0+$/, '$1').replace(/(\.\d\d)0$/, '$1');
}

/** Quantidade com até 4 casas (TDec_1104v): '2.000' fica, '0.33333' vira '0.3333'. */
export function quantidade(v: string): string {
  const [i, f = ''] = v.split('.');
  const frac = f.slice(0, 4).replace(/0+$/, '');
  return frac ? `${Number(i)}.${frac}` : String(Number(i));
}

/** Só os dígitos (CEP, telefone, IE). */
export const digitos = (v: unknown) => String(v ?? '').replace(/\D/g, '');
