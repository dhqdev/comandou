import { AddressDraft, addressPayload } from './AddressFields';
import type { SavedAddress } from './store';

/* Editar e criar endereço ficam na tela própria (AddressFormScreen, 0.320). */

/** Rua, número, bairro ou CEP mudaram: o ponto salvo no mapa não vale mais. */
export function movedAddress(a: SavedAddress, d: AddressDraft) {
  const p = addressPayload(d);
  return (
    p.street !== a.street.trim() ||
    p.number !== a.number.trim() ||
    p.district !== a.district.trim() ||
    (p.cep ?? '') !== (a.cep ?? '').replace(/\D/g, '') ||
    (p.city ?? '') !== (a.city ?? '').trim()
  );
}
