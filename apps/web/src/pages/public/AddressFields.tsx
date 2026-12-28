import { Loader2, MapPin } from 'lucide-react';
import { ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { StreetHits } from '../../features/address/StreetHits';
import { maskCep, useCepAutofill } from '../../lib/cep';
import { Field } from './ui';
import './address-fields.css';

export interface AddressDraft {
  cep: string;
  street: string;
  number: string;
  district: string;
  city: string;
  state: string;
  complement: string;
  reference: string;
}

/**
 * Quanto do formulário aparece: só o CEP, o CEP com a rua já achada (falta número e complemento)
 * ou todos os campos (CEP de cidade pequena, CEP que não achou, "Não sei o CEP" e "Corrigir").
 */
type Stage = 'cep' | 'short' | 'all';
const stageOf = (v: AddressDraft): Stage =>
  v.street.trim() && v.district.trim() ? 'short' : v.street.trim() || v.cep.trim() ? 'all' : 'cep';

/**
 * Endereço de entrega com CEP: o CEP preenche rua, bairro e cidade; o nome da rua acha o CEP.
 *
 * Começa só pelo CEP (0.390). Achou a rua, ela aparece numa linha com "Corrigir" e o cliente
 * escreve só o número e o complemento, em vez de oito campos de uma vez. Tudo continua editável à
 * mão: "Não sei o CEP" e "Corrigir" abrem os campos de sempre, com a busca pelo nome da rua.
 */
export function AddressFields({
  value,
  onChange,
  city,
  state,
  className = 'grid2 ck-fields',
  children,
}: {
  value: AddressDraft;
  onChange(patch: Partial<AddressDraft>): void;
  /** Cidade e UF da loja: valem enquanto o cliente não informa outra. */
  city?: string | null;
  state?: string | null;
  className?: string;
  children?: ReactNode;
}) {
  const number = useRef<HTMLInputElement>(null);
  const street = useRef<HTMLInputElement>(null);
  const district = useRef<HTMLInputElement>(null);
  const [stage, setStage] = useState<Stage>(() => stageOf(value));
  const [withRef, setWithRef] = useState(!!value.reference.trim());
  // O campo que recebe o cursor pode nascer junto com a etapa: o foco vai depois do desenho.
  const next = useRef<typeof number | null>(null);
  useLayoutEffect(() => {
    next.current?.current?.focus();
    next.current = null;
  });
  const goTo = (s: Stage, field?: typeof number) => {
    next.current = field ?? null;
    setStage(s);
  };

  // Cidade da loja como ponto de partida.
  useEffect(() => {
    if (!value.city && city) onChange({ city, state: value.state || state || '' });
    // Só na montagem.
  }, []);

  const cep = useCepAutofill(value, (a, from) => {
    // Pelo bairro: só o CEP (e a cidade, se faltar); o resto já foi digitado.
    if (from === 'district') {
      onChange({
        cep: maskCep(a.cep),
        city: value.city || a.city,
        state: value.state || a.state,
      });
      return;
    }
    if (from === 'street') {
      onChange({
        cep: maskCep(a.cep),
        street: a.street || value.street,
        district: a.district || value.district,
        city: a.city || value.city,
        state: a.state || value.state,
      });
      number.current?.focus();
      return;
    }
    onChange({
      street: a.street || value.street,
      district: a.district || value.district,
      city: a.city || value.city,
      state: a.state || value.state,
    });
    // CEP de rua: falta só o número. CEP geral da cidade: falta a rua (ou o bairro).
    if (a.street && a.district) goTo('short', number);
    else goTo('all', a.street ? district : street);
  });
  // CEP que ninguém conhece (ou a consulta caiu): escreve à mão.
  useEffect(() => {
    if (cep.cepState === 'missing' || cep.cepState === 'error') setStage('all');
  }, [cep.cepState]);

  const cepHint =
    cep.cepState === 'idle' && stage !== 'all'
      ? stage === 'cep'
        ? 'A gente preenche a rua e o bairro para você.'
        : undefined
      : cep.cepState === 'ok' && stage === 'short'
        ? undefined
        : cep.cepHint;

  const numberField = (
    <Field label="Número" className="af-num">
      <input
        ref={number}
        value={value.number}
        maxLength={20}
        enterKeyHint="next"
        onChange={(e) => onChange({ number: e.target.value })}
      />
    </Field>
  );
  const complementField = (
    <Field label="Complemento (opcional)" className="af-half">
      <input
        value={value.complement}
        maxLength={80}
        onChange={(e) => onChange({ complement: e.target.value })}
      />
    </Field>
  );
  const referenceField = (
    <Field label="Ponto de referência (opcional)" className="af-half">
      <input
        value={value.reference}
        maxLength={120}
        onChange={(e) => onChange({ reference: e.target.value })}
      />
    </Field>
  );

  return (
    <div className={className}>
      <Field label="CEP" className="af-cep" hint={cepHint}>
        <span className="cep-input">
          <input
            inputMode="numeric"
            autoComplete="postal-code"
            placeholder="00000-000"
            value={value.cep}
            maxLength={9}
            onChange={(e) => {
              cep.cepTyped();
              onChange({ cep: maskCep(e.target.value) });
            }}
          />
          {cep.cepState === 'busy' && <Loader2 size={16} className="cep-input__spin" aria-hidden />}
        </span>
      </Field>

      {stage === 'cep' && (
        <button type="button" className="link af-more" onClick={() => goTo('all', street)}>
          Não sei o CEP
        </button>
      )}

      {stage === 'short' && (
        <>
          <div className="af-sum" aria-live="polite">
            <MapPin size={18} aria-hidden />
            <span>
              <strong>{value.street}</strong>
              <small>
                {[value.district, value.city].filter(Boolean).join(', ')}
                {value.state && ` - ${value.state}`}
              </small>
            </span>
            <button type="button" className="link" onClick={() => goTo('all', street)}>
              Corrigir
            </button>
          </div>
          <div className="af-row">
            {numberField}
            {complementField}
          </div>
          {withRef ? (
            referenceField
          ) : (
            <button type="button" className="link af-more" onClick={() => setWithRef(true)}>
              Pôr um ponto de referência
            </button>
          )}
        </>
      )}

      {stage === 'all' && (
        <>
          <div className="street-field f--wide">
            <Field label="Rua" hint={cep.streetHint}>
              <input
                ref={street}
                autoComplete="address-line1"
                value={value.street}
                maxLength={120}
                role="combobox"
                aria-expanded={cep.open}
                aria-controls="street-hits"
                aria-autocomplete="list"
                onChange={(e) => {
                  cep.streetTyped();
                  onChange({ street: e.target.value });
                }}
                onFocus={() => cep.hits.length && cep.setOpen(true)}
                onBlur={cep.streetLeft}
                onKeyDown={(e) => e.key === 'Escape' && cep.setOpen(false)}
              />
            </Field>
            {cep.searching && <Loader2 size={16} className="street-field__spin" aria-hidden />}
            {cep.open && <StreetHits id="street-hits" hits={cep.hits} onPick={cep.pick} />}
          </div>
          {numberField}
          <Field label="Bairro" className="af-district" hint={cep.districtHint}>
            <input
              ref={district}
              value={value.district}
              maxLength={80}
              onChange={(e) => {
                cep.districtTyped();
                onChange({ district: e.target.value });
              }}
            />
          </Field>
          <div className="city-uf">
            <Field label="Cidade">
              <input
                autoComplete="address-level2"
                value={value.city}
                maxLength={80}
                onChange={(e) => onChange({ city: e.target.value })}
              />
            </Field>
            <Field label="UF">
              <input
                autoComplete="address-level1"
                value={value.state}
                maxLength={2}
                onChange={(e) =>
                  onChange({ state: e.target.value.replace(/[^A-Za-z]/g, '').toUpperCase() })
                }
              />
            </Field>
          </div>
          {complementField}
          {referenceField}
        </>
      )}
      {children}
    </div>
  );
}

/** Campos de endereço prontos para a API (vazios viram ausentes). */
export function addressPayload(a: AddressDraft) {
  const cep = a.cep.replace(/\D/g, '');
  return {
    street: a.street.trim(),
    number: a.number.trim(),
    district: a.district.trim(),
    complement: a.complement.trim() || undefined,
    reference: a.reference.trim() || undefined,
    cep: cep.length === 8 ? cep : undefined,
    city: a.city.trim() || undefined,
    state: /^[A-Z]{2}$/.test(a.state.trim()) ? a.state.trim() : undefined,
  };
}

/** O que ainda falta no endereço, numa frase curta (null = está completo). */
export function addressMissing(a: AddressDraft): string | null {
  if (!a.street.trim())
    return a.cep.replace(/\D/g, '').length === 8 ? 'Falta a rua.' : 'Digite o CEP do endereço.';
  if (!a.number.trim()) return 'Falta o número.';
  if (!a.district.trim()) return 'Falta o bairro.';
  return null;
}
