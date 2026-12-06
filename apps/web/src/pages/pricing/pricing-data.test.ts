import { describe, expect, it } from 'vitest';
import { includedList, singlePlanList, type PublicPlan } from './pricing-data';

const plan: PublicPlan = {
  id: 'p',
  name: 'Comandou',
  priceMonthly: '400.00',
  maxUsers: null,
  maxProducts: null,
  maxOrdersMonth: null,
  featureFiscal: true,
  featureWhatsapp: true,
  featureCustomDomain: true,
  highlights: ['Suporte pelo WhatsApp'],
};

describe('lista do valor único (site, /precos e Assinatura)', () => {
  it('tudo ligado: a base, todas as partes e o suporte, sem os destaques antigos', () => {
    const l = singlePlanList({ ...plan, modulesOff: [] });
    expect(l[0]).toBe('Sem limite de equipe, produtos e pedidos');
    expect(l).not.toContain('Suporte pelo WhatsApp');
    expect(l).toContain('Estoque e ficha técnica');
    expect(l).toContain('Nota fiscal (NFC-e e NF-e)');
    expect(l.at(-1)).toBe('Suporte pelo chat');
  });

  it('parte desligada no Super Admin some da lista, também pelas colunas antigas', () => {
    const l = singlePlanList({
      ...plan,
      featureFiscal: false,
      modulesOff: ['stock', 'reservations'],
    });
    expect(l).not.toContain('Estoque e ficha técnica');
    expect(l).not.toContain('Reservas de mesa');
    expect(l).not.toContain('Nota fiscal (NFC-e e NF-e)');
    expect(l).toContain('PDV e caixa');
    expect(includedList(null)).toContain('Tela da cozinha');
  });
});
