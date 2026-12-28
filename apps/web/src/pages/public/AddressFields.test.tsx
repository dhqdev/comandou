import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AddressFields, type AddressDraft } from './AddressFields';

const EMPTY: AddressDraft = {
  cep: '',
  street: '',
  number: '',
  district: '',
  city: '',
  state: '',
  complement: '',
  reference: '',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function Form() {
  const [v, setV] = useState(EMPTY);
  return (
    <AddressFields
      value={v}
      onChange={(p) => setV((x) => ({ ...x, ...p }))}
      city="São Paulo"
      state="SP"
    />
  );
}

const PAULISTA = {
  cep: '01310100',
  street: 'Avenida Paulista',
  district: 'Bela Vista',
  city: 'São Paulo',
  state: 'SP',
};

/** Sem o CEP, os campos de sempre abrem à mão. */
const byHand = () => fireEvent.click(screen.getByRole('button', { name: 'Não sei o CEP' }));

describe('Endereço com CEP', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('CEP digitado mostra a rua numa linha e pede só número e complemento', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(PAULISTA)),
    );
    render(<Form />);
    fireEvent.change(screen.getByLabelText(/^CEP/), { target: { value: '01310100' } });
    expect(await screen.findByText('Avenida Paulista')).toBeTruthy();
    expect(screen.getByText('Bela Vista, São Paulo - SP')).toBeTruthy();
    expect(screen.queryByLabelText(/^Rua/)).toBeNull();
    expect(screen.getByLabelText(/^Número/)).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Corrigir' }));
    expect(screen.getByLabelText(/^Rua/)).toHaveValue('Avenida Paulista');
    expect(screen.getByLabelText(/^CEP/)).toHaveValue('01310-100');
    expect(screen.getByLabelText(/^Bairro/)).toHaveValue('Bela Vista');
  });

  it('CEP geral da cidade (sem rua) abre todos os campos', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ ...PAULISTA, street: '', district: '' })),
    );
    render(<Form />);
    fireEvent.change(screen.getByLabelText(/^CEP/), { target: { value: '18650000' } });
    await waitFor(() => expect(screen.getByLabelText(/^Rua/)).toHaveFocus());
  });

  it('rua digitada mostra os CEPs e escolher um preenche o resto', async () => {
    const fetch = vi.fn(async (u: string) =>
      u.startsWith('/api/v1/store/cep?')
        ? json([PAULISTA, { ...PAULISTA, cep: '01311000' }])
        : json({}, 404),
    );
    vi.stubGlobal('fetch', fetch);
    render(<Form />);
    byHand();
    fireEvent.change(screen.getByLabelText(/^Rua/), { target: { value: 'Av Paulista' } });
    const hits = await screen.findAllByRole('option', {}, { timeout: 2000 });
    expect(hits).toHaveLength(2);
    expect(String(fetch.mock.calls[0][0])).toContain('city=S%C3%A3o+Paulo');
    fireEvent.click(screen.getByText('CEP 01310-100', { exact: false }));
    expect(screen.getByLabelText(/^CEP/)).toHaveValue('01310-100');
    expect(screen.getByLabelText(/^Rua/)).toHaveValue('Avenida Paulista');
    expect(screen.getByLabelText(/^Bairro/)).toHaveValue('Bela Vista');
  });

  it('um só CEP para a rua já vale ao sair do campo', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json([PAULISTA])),
    );
    render(<Form />);
    byHand();
    const rua = screen.getByLabelText(/^Rua/);
    fireEvent.change(rua, { target: { value: 'Paulista' } });
    await screen.findAllByRole('option', {}, { timeout: 2000 });
    fireEvent.blur(rua);
    await waitFor(() => expect(screen.getByLabelText(/^CEP/)).toHaveValue('01310-100'));
  });

  it('API sem acesso aos serviços de CEP: o navegador pergunta direto à ViaCEP', async () => {
    const fetch = vi.fn(async (u: string) =>
      u.startsWith('https://viacep.com.br/ws/01310100/json/')
        ? json({
            cep: '01310-100',
            logradouro: 'Avenida Paulista',
            bairro: 'Bela Vista',
            localidade: 'São Paulo',
            uf: 'SP',
          })
        : json({ message: 'fora do ar' }, 503),
    );
    vi.stubGlobal('fetch', fetch);
    render(<Form />);
    await act(async () => {
      fireEvent.change(screen.getByLabelText(/^CEP/), { target: { value: '01310-100' } });
    });
    expect(await screen.findByText('Avenida Paulista')).toBeTruthy();
  });

  it('API diz que não achou o CEP, mas a BrasilAPI conhece: preenche mesmo assim', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (u: string) =>
        u.startsWith('https://brasilapi.com.br/api/cep/v1/01310100')
          ? json({
              cep: '01310100',
              street: 'Avenida Paulista',
              neighborhood: 'Bela Vista',
              city: 'São Paulo',
              state: 'SP',
            })
          : u.startsWith('https://viacep.com.br')
            ? json({ erro: 'true' })
            : json({ message: 'CEP não encontrado' }, 404),
      ),
    );
    render(<Form />);
    await act(async () => {
      fireEvent.change(screen.getByLabelText(/^CEP/), { target: { value: '01310-100' } });
    });
    expect(await screen.findByText('Bela Vista, São Paulo - SP')).toBeTruthy();
  });

  it('busca pela rua sem resposta da API: o navegador procura na ViaCEP sem o "Av."', async () => {
    const fetch = vi.fn(async (u: string) =>
      u.startsWith('https://viacep.com.br/ws/SP/S%C3%A3o%20Paulo/Paulista/json/')
        ? json([
            {
              cep: '01310-100',
              logradouro: 'Avenida Paulista',
              bairro: 'Bela Vista',
              localidade: 'São Paulo',
              uf: 'SP',
            },
          ])
        : u.startsWith('https://viacep.com.br')
          ? json([])
          : json({ message: 'fora do ar' }, 503),
    );
    vi.stubGlobal('fetch', fetch);
    render(<Form />);
    byHand();
    fireEvent.change(screen.getByLabelText(/^Rua/), { target: { value: 'Av. Paulista' } });
    const hits = await screen.findAllByRole('option', {}, { timeout: 2000 });
    expect(hits).toHaveLength(1);
  });

  it('CEP inexistente em todos os serviços: avisa que não achou', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (u: string) =>
        u.startsWith('https://viacep.com.br')
          ? json({ erro: 'true' })
          : json({ message: 'CEP não encontrado' }, 404),
      ),
    );
    render(<Form />);
    await act(async () => {
      fireEvent.change(screen.getByLabelText(/^CEP/), { target: { value: '99999-999' } });
    });
    expect(await screen.findByText(/CEP não encontrado/)).toBeTruthy();
  });
});
