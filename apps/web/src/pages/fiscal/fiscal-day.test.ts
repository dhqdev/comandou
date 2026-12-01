import { describe, expect, it } from 'vitest';
import type { FiscalDocument } from '../../lib/types';
import { fiscalDay, fiscalNeeds, whenShort } from './fiscal-day';

const NOW = new Date(2026, 11, 1, 20, 40);
const doc = (over: Partial<FiscalDocument>): FiscalDocument =>
  ({
    id: Math.random().toString(36).slice(2),
    orderId: 'o',
    orderNumber: 18500,
    orderChannel: 'table',
    kind: 'nfce',
    issues: [],
    recipient: null,
    recipientName: null,
    customerId: null,
    protocol: null,
    updatedAt: new Date(2026, 11, 1, 20, 0).toISOString(),
    discardedAt: null,
    discardReason: null,
    environment: 'producao',
    status: 'authorized',
    attempts: 1,
    total: '10.00',
    sefazStatus: null,
    sefazMessage: null,
    accessKey: null,
    number: '1',
    series: '1',
    qrcodeUrl: null,
    cancelReason: null,
    lastError: null,
    createdAt: new Date(2026, 11, 1, 20, 0).toISOString(),
    authorizedAt: new Date(2026, 11, 1, 20, 0).toISOString(),
    cancelledAt: null,
    xmlUrl: null,
    danfeUrl: null,
    ...over,
  }) as FiscalDocument;

describe('fiscalDay', () => {
  it('conta e soma só as emitidas hoje e as contingências que a SEFAZ ainda não recebeu', () => {
    const day = fiscalDay(
      [
        doc({ total: '88.77' }),
        doc({ total: '50.70', contingency: true, contingencySettledAt: null }),
        doc({ total: '10.00', authorizedAt: new Date(2026, 10, 30, 22, 0).toISOString() }),
        doc({ total: '99.00', status: 'rejected', authorizedAt: null }),
        doc({ contingency: true, contingencySettledAt: new Date(2026, 11, 1).toISOString() }),
      ],
      NOW,
    );
    expect(day).toEqual({ count: 3, total: '149.47', contingency: 1 });
  });
});

describe('fiscalNeeds', () => {
  it('recusada e com erro pedem Corrigir; contingência pendente pede Ver; emitida não entra', () => {
    const needs = fiscalNeeds(
      [
        doc({ number: '4812', orderNumber: 18593 }),
        doc({
          number: null,
          orderNumber: 18571,
          status: 'rejected',
          issues: [{ title: 'NCM inválido', detail: '' } as FiscalDocument['issues'][number]],
          updatedAt: new Date(2026, 11, 1, 20, 30).toISOString(),
        }),
        doc({ number: '4810', orderNumber: 18587, contingency: true }),
      ],
      'NFC-e',
    );
    expect(needs.map((n) => [n.title, n.label, n.sub])).toEqual([
      ['NFC-e sem número · #18571 recusada', 'Corrigir', 'NCM inválido'],
      ['NFC-e 4810 · #18587 em contingência', 'Ver', 'A SEFAZ ainda não recebeu esta nota'],
    ]);
  });

  it('mostra no máximo cinco', () => {
    const many = Array.from({ length: 8 }, () => doc({ status: 'error' }));
    expect(fiscalNeeds(many, 'NF-e')).toHaveLength(5);
  });
});

describe('whenShort', () => {
  it('só a hora hoje; dia e hora nos outros dias', () => {
    expect(whenShort(new Date(2026, 11, 1, 9, 5).toISOString(), NOW)).toBe('09:05');
    expect(whenShort(new Date(2026, 10, 30, 21, 31).toISOString(), NOW)).toBe('30/11 21:31');
  });
});
