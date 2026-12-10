import { CARD_AUTH_PATTERN, CARD_BRANDS } from '@comandou/shared';
import { useEffect, useState } from 'react';
import { Select } from '../../design-system';
import { api } from '../../lib/api';
import type { PayRow } from './close-math';

/** O caixa pergunta os dados do cartão para a nota (GET /cash/card-fields). */
export interface CardFieldsRule {
  ask: boolean;
  /** O estado exige (vinculação do pagamento): a tela avisa quando falta. */
  required: boolean;
}

const NONE: CardFieldsRule = { ask: false, required: false };
/** Uma consulta por minuto basta: a regra só muda quando o dono mexe na configuração. */
const TTL = 60_000;
let cached: { at: number; rule: Promise<CardFieldsRule> } | null = null;

function load(): Promise<CardFieldsRule> {
  if (!cached || Date.now() - cached.at > TTL) {
    const rule = api<CardFieldsRule>('/cash/card-fields').then(
      (r) => (r && typeof r.ask === 'boolean' ? r : NONE),
      () => {
        // Sem resposta (sem internet, sem permissão): não pergunta e tenta de novo depois.
        cached = null;
        return NONE;
      },
    );
    cached = { at: Date.now(), rule };
  }
  return cached.rule;
}

/** Testes trocam a regra sem rede. */
export function resetCardFieldsCache() {
  cached = null;
}

export function useCardFields(active: boolean): CardFieldsRule {
  const [rule, setRule] = useState<CardFieldsRule>(NONE);
  useEffect(() => {
    if (!active) return;
    let alive = true;
    void load().then((r) => alive && setRule(r));
    return () => {
      alive = false;
    };
  }, [active]);
  return rule;
}

export const isCard = (method: string) => method === 'credit' || method === 'debit';

/** Código de autorização digitado aceito pela API (letras, números e traço, até 40). */
export const cardAuthOk = (v: string | undefined) => !v?.trim() || CARD_AUTH_PATTERN.test(v.trim());

/** O que vai junto do pagamento no POST: só o que foi preenchido, e só no cartão. */
export function cardPayload(r: PayRow, rule: CardFieldsRule) {
  if (!rule.ask || !isCard(r.method)) return {};
  return {
    ...(r.cardBrand ? { cardBrand: r.cardBrand } : {}),
    ...(r.cardAuth?.trim() ? { cardAuth: r.cardAuth.trim() } : {}),
  };
}

/**
 * Bandeira e código de autorização do comprovante da maquininha, embaixo do meio de pagamento
 * (0.385). Aparece só no cartão e quando a nota pede (estado com vinculação ou o dono ligou).
 */
export function CardNoteFields({
  row,
  n,
  rule,
  disabled,
  onChange,
}: {
  row: PayRow;
  /** Número do pagamento quando há mais de um (rótulos distintos para leitores de tela). */
  n?: number;
  rule: CardFieldsRule;
  disabled?: boolean;
  onChange(patch: Pick<PayRow, 'cardBrand' | 'cardAuth'>): void;
}) {
  if (!rule.ask || !isCard(row.method)) return null;
  const sfx = n ? ` ${n}` : '';
  const bad = !cardAuthOk(row.cardAuth);
  return (
    <div className="cb-cardnote" role="group" aria-label={`Dados do cartão${sfx} para a nota`}>
      <Select
        className="cm-input"
        aria-label={`Bandeira${sfx}`}
        sheetTitle="Bandeira do cartão"
        value={row.cardBrand ?? ''}
        disabled={disabled}
        onChange={(e) => onChange({ cardBrand: e.target.value || undefined })}
      >
        <option value="">Bandeira</option>
        {CARD_BRANDS.map(([code, label]) => (
          <option key={code} value={code}>
            {label}
          </option>
        ))}
      </Select>
      <input
        className="cm-input"
        aria-label={`Código de autorização${sfx}`}
        placeholder="Cód. autorização"
        title="Está no comprovante da maquininha (AUT, Cód. autorização ou NSU)"
        autoComplete="off"
        maxLength={40}
        value={row.cardAuth ?? ''}
        disabled={disabled}
        aria-invalid={bad || undefined}
        onChange={(e) => onChange({ cardAuth: e.target.value.replace(/[^0-9A-Za-z-]/g, '') })}
      />
      {rule.required && (
        <p className="cm-hint cb-cardnote__hint">
          Seu estado pede os dois na nota: estão no comprovante da maquininha.
        </p>
      )}
    </div>
  );
}
