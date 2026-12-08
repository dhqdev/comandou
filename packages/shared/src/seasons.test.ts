import { describe, expect, it } from 'vitest';
import {
  seasonAddDays,
  seasonDaysBetween,
  easterSunday,
  localDay,
  pickSeason,
  releasedSeasons,
  seasonDates,
  seasonDayText,
  seasonHeadline,
  SEASON_KEYS,
  SEASONS,
  seasonsOn,
  upcomingSeasons,
} from './seasons';

describe('datas das épocas', () => {
  it('acha o domingo de Páscoa', () => {
    expect(easterSunday(2024)).toBe('2024-03-31');
    expect(easterSunday(2025)).toBe('2025-04-20');
    expect(easterSunday(2026)).toBe('2026-04-05');
    expect(easterSunday(2027)).toBe('2027-03-28');
    expect(easterSunday(2028)).toBe('2028-04-16');
  });

  it('calcula as datas móveis', () => {
    expect(seasonDates('carnaval', 2027)).toMatchObject({ start: '2027-02-06', end: '2027-02-09' });
    expect(seasonDates('maes', 2027).start).toBe('2027-05-09');
    expect(seasonDates('maes', 2026).start).toBe('2026-05-10');
    expect(seasonDates('pais', 2027).start).toBe('2027-08-08');
    expect(seasonDates('pais', 2026).start).toBe('2026-08-09');
    expect(seasonDates('black-friday', 2026).start).toBe('2026-11-27');
    expect(seasonDates('black-friday', 2027).start).toBe('2027-11-26');
    expect(seasonDates('black-friday', 2025).start).toBe('2025-11-28');
  });

  it('abre 30 dias antes do começo', () => {
    expect(seasonDates('natal', 2026)).toEqual({
      key: 'natal',
      start: '2026-12-24',
      end: '2026-12-25',
      from: '2026-11-24',
    });
    expect(seasonDates('ano-novo', 2026)).toMatchObject({ from: '2026-12-01', end: '2027-01-01' });
  });

  it('conta dias entre datas e soma dias', () => {
    expect(seasonDaysBetween('2026-12-08', '2026-12-24')).toBe(16);
    expect(seasonAddDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(seasonAddDays('2027-03-01', -1)).toBe('2027-02-28');
  });

  it('escreve o dia de hoje no fuso pedido', () => {
    // 02:00 UTC do dia 9 ainda é dia 8 em São Paulo.
    expect(localDay(new Date('2026-12-09T02:00:00Z'))).toBe('2026-12-08');
    expect(localDay(new Date('2026-12-09T02:00:00Z'), 'UTC')).toBe('2026-12-09');
  });
});

describe('qual época enfeita a tela', () => {
  it('fica de fora antes dos 30 dias e sai no dia seguinte', () => {
    expect(pickSeason('2026-11-23', ['natal']).season).toBeNull();
    expect(pickSeason('2026-11-24', ['natal']).season?.key).toBe('natal');
    expect(pickSeason('2026-12-25', ['natal']).season).toMatchObject({ key: 'natal', today: true });
    expect(pickSeason('2026-12-26', ['natal']).season).toBeNull();
  });

  it('a que acontece primeiro vence e a outra vira "Depois"', () => {
    // 08/12: Natal (24/12) e Ano Novo (31/12) abertos; Natal vem antes.
    const dec = pickSeason('2026-12-08');
    expect(dec.season?.key).toBe('natal');
    expect(dec.season?.daysLeft).toBe(16);
    expect(dec.next?.key).toBe('ano-novo');
    // Dia 26 o Natal sai e o Ano Novo assume.
    expect(pickSeason('2026-12-26').season?.key).toBe('ano-novo');
    expect(pickSeason('2027-01-01').season).toMatchObject({ key: 'ano-novo', today: true });
    expect(pickSeason('2027-01-02').season).toBeNull();
  });

  it('Black Friday segura até a sexta e depois entra o Natal', () => {
    expect(pickSeason('2026-11-25').season?.key).toBe('black-friday');
    expect(pickSeason('2026-11-25').next?.key).toBe('natal');
    expect(pickSeason('2026-11-27').season?.key).toBe('black-friday');
    expect(pickSeason('2026-11-28').season?.key).toBe('natal');
  });

  it('Namorados vem antes da Festa Junina e cada época de maio a junho', () => {
    expect(pickSeason('2027-06-01').season?.key).toBe('namorados');
    expect(pickSeason('2027-06-13').season?.key).toBe('junina');
    expect(pickSeason('2027-06-29').season?.key).toBe('junina');
    expect(pickSeason('2027-06-30').season).toBeNull();
    expect(pickSeason('2027-05-09').season).toMatchObject({ key: 'maes', today: true });
    expect(pickSeason('2027-05-10').season).toBeNull();
    expect(pickSeason('2027-05-13').season?.key).toBe('namorados');
    expect(pickSeason('2027-06-01').next?.key).toBe('junina');
    // Carnaval sai na Quarta de Cinzas; a Páscoa entra 30 dias antes dela.
    expect(pickSeason('2027-02-09').season?.key).toBe('carnaval');
    expect(pickSeason('2027-02-10').season).toBeNull();
    expect(pickSeason('2027-02-26').season?.key).toBe('pascoa');
  });

  it('só considera as épocas liberadas', () => {
    expect(pickSeason('2026-12-08', ['ano-novo']).season?.key).toBe('ano-novo');
    expect(pickSeason('2026-12-08', []).season).toBeNull();
  });

  it('em todo dia do ano há no máximo uma época na tela', () => {
    let day = '2027-01-01';
    while (day < '2028-01-01') {
      const list = seasonsOn(day);
      expect(new Set(list.map((s) => s.key)).size).toBe(list.length);
      day = seasonAddDays(day, 1);
    }
  });
});

describe('textos', () => {
  it('monta a frase da saudação', () => {
    expect(seasonHeadline({ key: 'natal', daysLeft: 16, today: false })).toBe(
      'Faltam 16 dias para o Natal',
    );
    expect(seasonHeadline({ key: 'pascoa', daysLeft: 1, today: false })).toBe('Amanhã é Páscoa');
    expect(seasonHeadline({ key: 'maes', daysLeft: 0, today: true })).toBe('Feliz Dia das Mães!');
  });

  it('escreve o dia ou o período', () => {
    expect(seasonDayText(seasonDates('natal', 2026))).toBe('24 a 25/12');
    expect(seasonDayText(seasonDates('ano-novo', 2026))).toBe('31/12 a 01/01');
    expect(seasonDayText(seasonDates('pascoa', 2027))).toBe('28/03');
  });

  it('tem texto para todas as épocas', () => {
    for (const k of SEASON_KEYS) {
      expect(SEASONS[k].name.length).toBeGreaterThan(3);
      expect(SEASONS[k].tip.length).toBeGreaterThan(10);
    }
  });

  it('lista as próximas em ordem de data', () => {
    const list = upcomingSeasons('2026-12-08');
    expect(list).toHaveLength(SEASON_KEYS.length);
    expect(list[0].key).toBe('natal');
    expect(list[1].key).toBe('ano-novo');
    expect(list.at(-1)?.key).toBe('black-friday');
  });
});

describe('épocas liberadas', () => {
  it('a escolha do restaurante vence o padrão', () => {
    expect(releasedSeasons({ natal: true, pascoa: true }, { pascoa: false, maes: true })).toEqual([
      'maes',
      'natal',
    ]);
    expect(releasedSeasons({}, {})).toEqual([]);
  });
});
