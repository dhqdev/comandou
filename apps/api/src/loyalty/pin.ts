import { ConflictException, NotFoundException } from '@nestjs/common';
import { one, q } from '../common/sql';
import type { Tx } from '../database/database.service';

/**
 * PIN do balcão (03/12, pedido do David: "o PIN eu quero que seja os 4 últimos dígitos do
 * celular"). O cliente vê no app o fim do celular dele; a equipe digita esses 4 números e acha a
 * conta. O PIN antigo de 6 números (loyalty_members.pin) continua valendo, para quem já anotou.
 *
 * Dois clientes com o mesmo final: 409 `pin_ambiguous` com a lista (nome e o fim do celular) e a
 * equipe escolhe quem é (GET loyalty/customers/:id/pin).
 */
export const PIN_PATTERN = /^(?:[0-9]{4}|[0-9]{6})$/;

/** Os 4 últimos números do celular (o PIN que o cliente vê no app). */
export const phonePin = (phone: string | null | undefined) => {
  const d = (phone ?? '').replace(/\D/g, '');
  return d.length >= 4 ? d.slice(-4) : null;
};

export interface PinCandidate {
  id: string;
  name: string;
  phoneEnd: string;
}

/** Cliente do PIN (4 números do fim do celular ou o PIN antigo de 6). */
export async function pinCustomerIdIn(tx: Tx, pin: string): Promise<string> {
  if (pin.length === 6) {
    const m = await one<{ id: string }>(
      tx,
      `SELECT m.customer_id AS id FROM loyalty_members m JOIN customers c ON c.id = m.customer_id
        WHERE m.pin = $1 AND c.blocked_at IS NULL`,
      [pin],
    );
    if (m) return m.id;
    throw new NotFoundException('PIN não encontrado. Confira com o cliente.');
  }
  const list = await q<{ id: string; name: string; phone: string }>(
    tx,
    `SELECT id, name, phone FROM customers
      WHERE blocked_at IS NULL AND phone IS NOT NULL
        AND right(phone, 4) = $1
      ORDER BY updated_at DESC NULLS LAST
      LIMIT 8`,
    [pin],
  );
  if (!list.length) throw new NotFoundException('PIN não encontrado. Confira com o cliente.');
  if (list.length === 1) return list[0]!.id;
  throw new ConflictException({
    message: 'Mais de um cliente com esse final de celular. Escolha quem é.',
    code: 'pin_ambiguous',
    candidates: list.map<PinCandidate>((c) => ({
      id: c.id,
      name: c.name,
      phoneEnd: c.phone.replace(/\D/g, '').slice(-4),
    })),
  });
}
