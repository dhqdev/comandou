/**
 * Momento do dia do desenho ao lado do "Boa noite, David" (DayGlyph.tsx): quando muda, o nome e as
 * cores do céu. Sem React: a primeira tela da abertura (`src/boot/first-menu.ts`) pinta o mesmo
 * céu antes de o desenho chegar.
 *
 * madrugada 0–4 · manhã 5–11 · tarde 12–16 · fim de tarde 17 e 18 · noite 19–23
 */
export type DayPart = 'madrugada' | 'manha' | 'tarde' | 'entardecer' | 'noite';

export function dayPart(hour: number): DayPart {
  if (hour < 5) return 'madrugada';
  if (hour < 12) return 'manha';
  if (hour < 17) return 'tarde';
  if (hour < 19) return 'entardecer';
  return 'noite';
}

export const DAY_LABEL: Record<DayPart, string> = {
  madrugada: 'Madrugada',
  manha: 'Manhã',
  tarde: 'Tarde',
  entardecer: 'Fim de tarde',
  noite: 'Noite',
};

/** Céu de cada momento: de cima para baixo. */
export const SKY: Record<DayPart, [string, string, string]> = {
  manha: ['#7CC8FF', '#B9E3FF', '#FFE2BD'],
  tarde: ['#2F8CFF', '#5EB4FF', '#A9DCFF'],
  entardecer: ['#5B4BC4', '#E0569B', '#FFA562'],
  noite: ['#141B4A', '#26306E', '#3F3F92'],
  madrugada: ['#060A22', '#131A45', '#2A2462'],
};
