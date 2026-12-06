import { cleanup, fireEvent, render, screen, act, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Order } from '../../lib/types';

vi.mock('../../lib/api', () => ({
  api: vi.fn(async (url: string) => {
    if (url.startsWith('/cash/sessions')) return [{ id: 's1', registerName: 'Caixa', number: 1 }];
    // Pontos do cliente (PIN, saldo e recompensas) e os cupons dele.
    if (url.startsWith('/loyalty/customers/'))
      return {
        pin: '123456',
        enabled: true,
        mode: 'points',
        balance: 300,
        earned: 300,
        levels: [],
        rewards: [
          { id: 'r1', name: 'R$ 10 de desconto', cost: 100, kind: 'discount', amount: '10.00' },
        ],
      };
    if (url.startsWith('/coupons/pin/')) return [];
    return {};
  }),
  ApiError: class extends Error {},
}));
vi.mock('../../app/auth', () => ({ useCan: () => true, useModuleOn: () => true }));

import { api } from '../../lib/api';
import { useCloseBill } from './CloseBill';

const order = (o: Partial<Order>) =>
  ({
    id: 'o1',
    number: 18585,
    channel: 'pickup',
    status: 'ready',
    paymentStatus: 'unpaid',
    subtotal: '143.70',
    discount: '0.00',
    surcharge: '0.00',
    deliveryFee: '0.00',
    total: '143.70',
    paidAmount: '0.00',
    balance: '143.70',
    paymentHint: 'meal_voucher',
    version: 1,
    items: [],
    ...o,
  }) as unknown as Order;

/** A janela do pedido em miniatura: a conta no corpo e o botão de fechar no rodapé. */
function Bill({ o, onCancel }: { o: Order; onCancel?: () => void }) {
  const { form, actions } = useCloseBill({ order: o, active: true, onDone: () => {}, onCancel });
  return (
    <>
      {form}
      {actions}
    </>
  );
}

afterEach(cleanup);

describe('Fechar conta na janela do pedido', () => {
  it('desconto refaz o valor do pagamento: não vira troco', async () => {
    render(<Bill o={order({})} />);
    await act(async () => {});
    const value = screen.getByLabelText('Valor recebido') as HTMLInputElement;
    expect(value.value).toBe('143,70');
    fireEvent.click(screen.getByRole('radio', { name: /Dinheiro/ }));
    // O caixa já tinha digitado o valor antes de dar o desconto.
    fireEvent.change(value, { target: { value: '143,70' } });
    fireEvent.change(screen.getByLabelText('Desconto'), { target: { value: '2,00' } });
    expect((screen.getByLabelText('Valor recebido') as HTMLInputElement).value).toBe('141,70');
    expect(screen.queryByText(/Troco/)).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Valor certo');
  });

  it('dinheiro a mais vira troco, e as notas do cliente preenchem o valor', async () => {
    render(<Bill o={order({ subtotal: '51.70', total: '51.70', balance: '51.70' })} />);
    await act(async () => {});
    fireEvent.click(screen.getByRole('radio', { name: /Dinheiro/ }));
    fireEvent.click(screen.getByRole('button', { name: /^R\$\s60$/ }));
    expect((screen.getByLabelText('Valor recebido') as HTMLInputElement).value).toBe('60,00');
    expect(screen.getByRole('status')).toHaveTextContent('Troco R$ 8,30');
    fireEvent.click(screen.getByRole('button', { name: 'Exato' }));
    expect(screen.getByRole('status')).toHaveTextContent('Valor certo');
  });

  it('dividir por pessoa cria uma linha por pessoa com a parte de cada uma', async () => {
    render(<Bill o={order({ subtotal: '74.80', total: '74.80', balance: '74.80' })} />);
    await act(async () => {});
    fireEvent.click(screen.getByRole('button', { name: 'Mais uma pessoa' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mais uma pessoa' }));
    expect(screen.getByText('Pessoa 3')).toBeTruthy();
    expect((screen.getByLabelText('Valor 1') as HTMLInputElement).value).toBe('24,94');
    expect((screen.getByLabelText('Valor 3') as HTMLInputElement).value).toBe('24,93');
    expect(screen.getByText(/por pessoa/)).toHaveTextContent('R$ 24,94 por pessoa · 3 pessoas');
  });

  it('retirada não mostra taxa de serviço nem frete', async () => {
    render(<Bill o={order({})} />);
    await act(async () => {});
    expect(screen.queryByLabelText('Taxa de serviço')).toBeNull();
    expect(screen.queryByLabelText('Frete')).toBeNull();
  });

  it('um botão só para fechar (com o valor) e o "Fechar e imprimir" sem prévia', async () => {
    render(<Bill o={order({ channel: 'counter' })} />);
    await act(async () => {});
    expect(screen.getAllByRole('button', { name: /Fechar conta/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: /Fechar conta/ })).toHaveTextContent('R$ 143,70');
    expect(screen.getByRole('button', { name: 'Fechar e imprimir' })).toBeTruthy();
    expect(screen.queryByText('Comprovante de fechamento')).toBeNull();
    expect(screen.getByLabelText('Acréscimo')).toBeTruthy();
  });

  it('CPF na nota abre e fecha num toque', async () => {
    render(<Bill o={order({})} />);
    await act(async () => {});
    const head = screen.getByRole('button', { name: /CPF na nota/ });
    expect(head.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(head);
    expect(head.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByLabelText('CPF/CNPJ na nota (opcional)')).toBeTruthy();
    fireEvent.click(head);
    expect(head.getAttribute('aria-expanded')).toBe('false');
  });

  it('taxa de serviço, frete e desconto trocam entre R$ e % mantendo o valor', async () => {
    render(<Bill o={order({ channel: 'delivery', subtotal: '100.00', deliveryFee: '10.00' })} />);
    await act(async () => {});
    const freight = screen.getByRole('radiogroup', { name: 'Frete em' });
    fireEvent.click(within(freight).getByRole('radio', { name: '%' }));
    expect((screen.getByLabelText('Frete') as HTMLInputElement).value).toBe('10');
    const fee = screen.getByRole('radiogroup', { name: 'Acréscimo em' });
    fireEvent.change(screen.getByLabelText('Acréscimo'), { target: { value: '10' } });
    fireEvent.click(within(fee).getByRole('radio', { name: 'R$' }));
    expect((screen.getByLabelText('Acréscimo') as HTMLInputElement).value).toBe('10,00');
  });

  it('aberta por um botão, "Agora não" fecha a conta', async () => {
    const onCancel = vi.fn();
    render(<Bill o={order({})} onCancel={onCancel} />);
    await act(async () => {});
    fireEvent.click(screen.getByRole('button', { name: 'Agora não' }));
    expect(onCancel).toHaveBeenCalled();
  });

  it('com cliente, a recompensa dos pontos entra no desconto e dá para tirar', async () => {
    render(<Bill o={order({ channel: 'counter', customerId: 'c1', customerName: 'Ana' })} />);
    await act(async () => {});
    fireEvent.click(screen.getByRole('button', { name: /Pontos e cupons do cliente/ }));
    await act(async () => {});
    fireEvent.click(await screen.findByRole('button', { name: 'Usar', hidden: true }));
    expect(screen.getByText('R$ 10 de desconto')).toBeTruthy();
    expect((screen.getByLabelText('Valor recebido') as HTMLInputElement).value).toBe('133,70');
    fireEvent.click(screen.getByRole('button', { name: 'Tirar' }));
    expect((screen.getByLabelText('Valor recebido') as HTMLInputElement).value).toBe('143,70');
  });

  it('sem cliente, não oferece pontos nem cupons', async () => {
    render(<Bill o={order({ channel: 'counter' })} />);
    await act(async () => {});
    expect(screen.queryByRole('button', { name: /Pontos e cupons/ })).toBeNull();
  });

  it('fiado mora na conta: grava o desconto e vende fiado pelo botão do rodapé', async () => {
    const done = vi.fn();
    function FiadoBill() {
      const { form, actions } = useCloseBill({
        order: order({
          channel: 'counter',
          subtotal: '100.00',
          total: '100.00',
          balance: '100.00',
        }),
        active: true,
        onDone: done,
      });
      return (
        <>
          {form}
          {actions}
        </>
      );
    }
    const call = vi.mocked(api);
    call.mockClear();
    render(<FiadoBill />);
    await act(async () => {});
    fireEvent.change(screen.getByLabelText('Desconto'), { target: { value: '5,00' } });
    fireEvent.click(screen.getByRole('radio', { name: /Fiado/ }));
    // As formas de pagamento saem e o formulário do fiado entra no lugar, com o total novo.
    expect(screen.queryByLabelText('Valor recebido')).toBeNull();
    expect(screen.getByText('R$ 95,00', { selector: 'strong' })).toBeTruthy();
    expect(screen.getByRole('status')).toHaveTextContent('Fica devendo R$ 95,00');
    fireEvent.change(screen.getByLabelText('Quem está devendo'), { target: { value: 'Ana' } });
    fireEvent.change(screen.getByLabelText('WhatsApp de quem deve'), {
      target: { value: '(11) 91234-5678' },
    });
    call.mockImplementation(async (url: string) => {
      if (url.endsWith('/fiado')) return { order: order({ fiadoAt: 'x' }), whatsappReady: true };
      return order({ channel: 'counter', subtotal: '100.00', discount: '5.00', balance: '95.00' });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Vender fiado/ }));
    });
    const urls = call.mock.calls.map((c) => String(c[0]));
    expect(urls.indexOf('/orders/o1/adjustments')).toBeGreaterThanOrEqual(0);
    expect(urls.indexOf('/orders/o1/adjustments')).toBeLessThan(urls.indexOf('/orders/o1/fiado'));
    expect(done).toHaveBeenCalledWith(
      expect.objectContaining({ fiadoAt: 'x' }),
      expect.objectContaining({ tone: 'success' }),
    );
  });
});
