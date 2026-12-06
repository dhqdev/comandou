import { cleanup, fireEvent, render, screen, act } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Order, OrderPrint } from '../../lib/types';

const TIMELINE = [
  {
    at: '2026-12-04T12:05:00.000Z',
    action: 'order.adjusted',
    actor: 'Ana',
    data: {
      from: { discount: '0.00', surcharge: '0.00', deliveryFee: '0.00' },
      to: { discount: '5.00', surcharge: '0.00', deliveryFee: '0.00' },
      reason: 'cliente fiel',
    },
  },
  {
    at: '2026-12-04T12:06:00.000Z',
    action: 'order.edited',
    actor: 'Ana',
    data: {
      changes: [
        { removed: true, name: 'Coca', quantity: '1' },
        { added: 'Batata', quantity: 2 },
        { name: 'X-Burger', from: '1', to: 2, notes: 'sem cebola' },
      ],
      newTotal: '60.00',
    },
  },
  { at: '2026-12-04T12:07:00.000Z', action: 'order.created', actor: 'Ana', data: {} },
  { at: '2026-12-04T12:08:00.000Z', action: 'misterio.qualquer', actor: null, data: {} },
];
const PRINTS: OrderPrint[] = [
  {
    id: 'pr1',
    kind: 'kitchen_ticket',
    target: 'kitchen',
    status: 'done',
    createdAt: '2026-12-04T12:01:00.000Z',
    doneAt: null,
    lastError: null,
    printerLabel: 'Cozinha',
    agentName: null,
    byName: 'Ana',
    text: 'COZINHA\nPEDIDO #10',
  },
];

vi.mock('../../lib/api', () => ({
  api: vi.fn(async (url: string) => {
    if (url.endsWith('/timeline')) return TIMELINE;
    if (url.endsWith('/prints')) return PRINTS;
    if (url.endsWith('/prints/upcoming'))
      return {
        agent: true,
        rows: [
          {
            key: 'receipt',
            kind: 'receipt',
            print: 'receipt',
            target: 'Caixa',
            text: 'CONFERENCIA\nTOTAL 60,00',
          },
        ],
      };
    return {};
  }),
  ApiError: class extends Error {},
}));
vi.mock('../../lib/realtime', () => ({ useRealtime: () => undefined }));
vi.mock('../../app/auth', () => ({ useCan: () => true, useModuleOn: () => true }));

import { buildTrail } from './OrderTrail';
import { OrderSideTabs } from './OrderSideTabs';

const order = {
  id: 'o1',
  number: 10,
  status: 'completed',
  channel: 'table',
  total: '60.00',
  balance: '0.00',
  createdAt: '2026-12-04T12:00:00.000Z',
  history: [
    { from: null, to: 'new', reason: null, at: '2026-12-04T12:00:00.000Z', actorName: 'Ana' },
    {
      from: 'ready',
      to: 'completed',
      reason: 'Conta fechada',
      at: '2026-12-04T12:20:00.000Z',
      actorName: 'Ana',
    },
  ],
  payments: [
    {
      id: 'p1',
      method: 'pix',
      amount: '60.00',
      refundedAmount: '0.00',
      createdAt: '2026-12-04T12:19:00.000Z',
      createdByName: 'Ana',
    },
  ],
  items: [
    {
      id: 'i1',
      name: 'X-Burger',
      quantity: '2',
      status: 'ready',
      startedAt: '2026-12-04T12:02:00.000Z',
      readyAt: '2026-12-04T12:10:00.000Z',
      options: [],
    },
  ],
} as unknown as Order;

afterEach(cleanup);
const sp = (s: string) => s.replace(/\u00a0/g, ' ');

describe('Percurso do pedido (aba Histórico, 0.322)', () => {
  it('junta situação, registro, pagamento, cozinha e impressões em ordem de hora', () => {
    const steps = buildTrail(order, TIMELINE, PRINTS);
    expect(steps.map((s) => s.title)).toEqual([
      'Pedido feito',
      'Impressão · Comanda da cozinha',
      'Começou a preparar',
      'Desconto e acréscimo',
      'Pedido alterado',
      'Pronto na cozinha',
      'Pagamento · PIX',
      'Concluído',
    ]);
    const adjust = steps.find((s) => s.title === 'Desconto e acréscimo')!;
    expect(adjust.lines.map(sp)).toEqual(['Desconto: R$ 0,00 → R$ 5,00', 'Motivo: cliente fiel']);
    const edit = steps.find((s) => s.title === 'Pedido alterado')!;
    expect(edit.lines.map(sp)).toEqual([
      'Tirou 1× Coca',
      'Acrescentou 2× Batata',
      'X-Burger: de 1 para 2',
      'X-Burger: obs. "sem cebola"',
      'Total: R$ 60,00',
    ]);
    // Registro sem rótulo (código interno) não aparece; o "criado" já vem da situação.
    expect(steps.some((s) => /misterio|order\./.test(s.title))).toBe(false);
  });

  it('as abas deslizam para o Histórico e para as Impressões com a prévia do papel', async () => {
    render(<OrderSideTabs order={order} account={<p>conta aqui</p>} />);
    expect(screen.getByText('conta aqui')).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('tab', { name: /Histórico/ }));
    });
    const view = document.querySelector('.od-tabs__view')!;
    expect(view.hasAttribute('data-sliding')).toBe(true);
    expect(document.querySelector('[data-tab="conta"]')!.getAttribute('data-state')).toBe('out');
    expect(await screen.findByText('Pedido alterado')).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('tab', { name: /Impressões/ }));
    });
    expect(screen.getByText('Comanda da cozinha')).toBeTruthy();
    // A mais nova já vem aberta com a prévia da bobina.
    expect(document.querySelector('.od-slip[data-open] .od-slip__text')!.textContent).toContain(
      'PEDIDO #10',
    );
    // O que ainda vai sair vem em cima, marcado "A imprimir", com a prévia ao tocar (0.323).
    expect(await screen.findByText('A imprimir', { selector: '.cm-badge' })).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Conferência de conta/ }));
    });
    expect(screen.getByText(/TOTAL 60,00/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Imprimir agora/ })).toBeTruthy();
    // A conta segue montada (o botão de fechar do rodapé envia o formulário dela).
    expect(document.querySelector('[data-tab="conta"]')).toBeTruthy();
  });
});
