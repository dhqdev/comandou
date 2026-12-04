import {
  DEFAULT_WEIGHT_RULES,
  kgInput,
  parseKgInput,
  shortGrams,
  WEIGHT_HINT_MAX,
  WEIGHT_LABEL_MAX,
  WEIGHT_SIZES_MAX,
  weightRules,
  type WeightRules,
} from '@comandou/shared';
import { Plus, Trash2, Wand2 } from 'lucide-react';
import { useState } from 'react';
import { Button, TextField } from '../../design-system';
import { CheckField } from '../../features/ui/forms';

/**
 * Como o cliente escolhe o peso no cardápio online (0.325, bolo por peso). Fica embaixo de
 * "Vendido por peso" no cadastro do item: tamanhos prontos com um texto ("até 10 fatias"), se
 * aceita outro peso digitado (mínimo, máximo e de quanto em quanto) e uma dica para o cliente.
 * Os pesos são digitados em kg ("1,5"), como o cliente vê.
 */
export interface WeightForm {
  min: string;
  max: string;
  step: string;
  sizes: { key: string; weight: string; label: string }[];
  typed: boolean;
  hint: string;
}

let seq = 0;
const newKey = () => `ws${++seq}`;

export function weightFormOf(raw?: WeightRules | null): WeightForm {
  const r = weightRules(raw);
  return {
    min: kgInput(r.minG),
    max: kgInput(r.maxG),
    step: kgInput(r.stepG),
    sizes: r.sizes.map((s) => ({ key: newKey(), weight: kgInput(s.grams), label: s.label ?? '' })),
    typed: r.typed,
    hint: r.hint ?? '',
  };
}

export interface WeightFormErrors {
  min?: string;
  max?: string;
  step?: string;
  sizes: Record<string, string>;
}

/**
 * A regra para salvar: null quando é igual à padrão (100 g a 5 kg, de 50 em 50 g, sem tamanhos e
 * sem dica), para o item seguir o padrão se ele mudar. `errors` diz o que corrigir.
 */
export function readWeightForm(f: WeightForm): {
  rules: WeightRules | null;
  errors: WeightFormErrors;
  ok: boolean;
} {
  const minG = parseKgInput(f.min);
  const maxG = parseKgInput(f.max);
  const stepG = parseKgInput(f.step);
  const errors: WeightFormErrors = { sizes: {} };
  if (minG === null) errors.min = 'Peso em kg, como 0,5';
  if (maxG === null) errors.max = 'Peso em kg, como 6';
  else if (minG !== null && maxG < minG) errors.max = 'Menor que o mínimo';
  if (stepG === null) errors.step = 'Peso em kg, como 0,5';
  const seen = new Set<number>();
  const sizes = f.sizes.flatMap((s) => {
    const g = parseKgInput(s.weight);
    if (g === null) {
      errors.sizes[s.key] = 'Peso em kg';
      return [];
    }
    if (seen.has(g)) {
      errors.sizes[s.key] = 'Repetido';
      return [];
    }
    seen.add(g);
    return [{ grams: g, label: s.label.trim() || null }];
  });
  const ok = !errors.min && !errors.max && !errors.step && !Object.keys(errors.sizes).length;
  if (!ok) return { rules: null, errors, ok };
  const rules = weightRules({
    minG: minG!,
    maxG: maxG!,
    stepG: stepG!,
    sizes,
    typed: f.typed,
    hint: f.hint,
  });
  const isDefault =
    rules.minG === DEFAULT_WEIGHT_RULES.minG &&
    rules.maxG === DEFAULT_WEIGHT_RULES.maxG &&
    rules.stepG === DEFAULT_WEIGHT_RULES.stepG &&
    !rules.sizes.length &&
    !rules.hint;
  return { rules: isDefault ? null : rules, errors, ok };
}

export function WeightRulesFields({
  value,
  onChange,
  errors,
}: {
  value: WeightForm;
  onChange(f: WeightForm): void;
  errors: WeightFormErrors;
}) {
  // Fatias por kg: só para gerar o texto dos tamanhos ("até 10 fatias"); não é salvo.
  const [perKg, setPerKg] = useState('');
  const set = <K extends keyof WeightForm>(k: K, v: WeightForm[K]) =>
    onChange({ ...value, [k]: v });
  const setSize = (key: string, patch: Partial<WeightForm['sizes'][number]>) =>
    set(
      'sizes',
      value.sizes.map((s) => (s.key === key ? { ...s, ...patch } : s)),
    );

  /** Um tamanho para cada passo, do mínimo ao máximo (até 20), com as fatias se informadas. */
  function generate() {
    const minG = parseKgInput(value.min);
    const maxG = parseKgInput(value.max);
    const stepG = parseKgInput(value.step);
    if (minG === null || maxG === null || stepG === null || maxG < minG) return;
    const slices = Number(perKg.replace(',', '.'));
    const sizes: WeightForm['sizes'] = [];
    for (let g = minG; g <= maxG && sizes.length < WEIGHT_SIZES_MAX; g += stepG)
      sizes.push({
        key: newKey(),
        weight: kgInput(g),
        label: slices > 0 ? `até ${Math.round((g / 1000) * slices)} fatias` : '',
      });
    set('sizes', sizes);
  }

  return (
    <div className="mn-weight">
      <p className="mn-weight__lead">
        <strong>No cardápio online</strong>
        <span>
          Tamanhos prontos para o cliente tocar (bolo de 1 kg, 1,5 kg…) ou só o − e + de peso.
        </span>
      </p>

      <div className="mn-weight__range">
        <TextField
          label="Peso mínimo (kg)"
          inputMode="decimal"
          value={value.min}
          error={errors.min}
          onChange={(e) => set('min', e.target.value)}
        />
        <TextField
          label="Peso máximo (kg)"
          inputMode="decimal"
          value={value.max}
          error={errors.max}
          onChange={(e) => set('max', e.target.value)}
        />
        <TextField
          label="De quanto em quanto (kg)"
          inputMode="decimal"
          value={value.step}
          error={errors.step}
          onChange={(e) => set('step', e.target.value)}
        />
      </div>

      <div className="mn-weight__sizes">
        <div className="mn-weight__head">
          <strong>Tamanhos prontos</strong>
          <span className="cm-hint">
            {value.sizes.length
              ? 'O cliente toca num deles. O texto aparece ao lado do peso.'
              : 'Sem tamanhos, o cliente escolhe o peso no − e +, na faixa acima.'}
          </span>
        </div>
        {value.sizes.length > 0 && (
          <ul className="mn-weight__list">
            {value.sizes.map((s, i) => (
              <li key={s.key}>
                <TextField
                  label={`Peso ${i + 1} (kg)`}
                  inputMode="decimal"
                  value={s.weight}
                  error={errors.sizes[s.key]}
                  onChange={(e) => setSize(s.key, { weight: e.target.value })}
                />
                <TextField
                  label="Texto (opcional)"
                  placeholder="até 10 fatias"
                  maxLength={WEIGHT_LABEL_MAX}
                  value={s.label}
                  onChange={(e) => setSize(s.key, { label: e.target.value })}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="mn-weight__del"
                  aria-label={`Tirar o tamanho ${s.weight || i + 1}`}
                  onClick={() =>
                    set(
                      'sizes',
                      value.sizes.filter((x) => x.key !== s.key),
                    )
                  }
                >
                  <Trash2 size={16} />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="mn-weight__actions">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon={<Plus size={16} />}
            disabled={value.sizes.length >= WEIGHT_SIZES_MAX}
            onClick={() =>
              set('sizes', [
                ...value.sizes,
                {
                  key: newKey(),
                  weight: value.sizes.length ? '' : value.min,
                  label: '',
                },
              ])
            }
          >
            Adicionar tamanho
          </Button>
          <span className="mn-weight__gen">
            <TextField
              label="Fatias por kg"
              inputMode="decimal"
              placeholder="10"
              value={perKg}
              wrapClass="mn-weight__perkg"
              onChange={(e) => setPerKg(e.target.value.replace(/[^\d.,]/g, '').slice(0, 4))}
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              icon={<Wand2 size={16} />}
              onClick={generate}
            >
              Gerar tamanhos
            </Button>
          </span>
        </div>
      </div>

      {value.sizes.length > 0 && (
        <CheckField
          label="Aceitar outro peso digitado"
          description={`O cliente também pode digitar o peso, de ${shortOr(value.min)} a ${shortOr(value.max)}.`}
          checked={value.typed}
          onChange={(v) => set('typed', v)}
        />
      )}

      <div className="cm-field">
        <label className="cm-label" htmlFor="weight-hint">
          Dica para o cliente (opcional)
        </label>
        <textarea
          id="weight-hint"
          className="cm-input"
          rows={2}
          maxLength={WEIGHT_HINT_MAX}
          placeholder="Ex.: cada 1 kg rende de 9 a 10 fatias, de uns 100 g"
          value={value.hint}
          onChange={(e) => set('hint', e.target.value)}
        />
      </div>
    </div>
  );
}

const shortOr = (v: string) => {
  const g = parseKgInput(v);
  return g === null ? '…' : shortGrams(g);
};
