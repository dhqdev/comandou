import {
  parseKgInput,
  shortGrams,
  typedGramsOk,
  weightChoicesText,
  type WeightRules,
} from '@comandou/shared';
import { Lightbulb, Scale } from 'lucide-react';
import { useState } from 'react';
import { Field } from './ui';

/**
 * Escolha do peso de um item por peso na tela do item (0.325, bolo por peso). Com tamanhos
 * prontos, chips como os de um grupo de opções ("1 kg · até 10 fatias") e, se o item deixar, o
 * campo "Ou digite outro peso". Sem tamanhos, só o aviso: o peso vai no − e + da barra de baixo.
 * `grams` é o peso escolhido; `onChange(grams, ok)` avisa a tela (ok = dá para adicionar).
 */
export function WeightPicker({
  rules,
  grams,
  onChange,
}: {
  rules: WeightRules;
  grams: number;
  onChange(grams: number, ok: boolean): void;
}) {
  // Texto do campo "outro peso": vazio enquanto a pessoa usa um dos tamanhos.
  const [typed, setTyped] = useState('');
  const sizeOn = !typed && rules.sizes.some((s) => s.grams === grams);
  const typedGrams = typed ? parseKgInput(typed) : null;
  const typedErr =
    typed && (typedGrams === null || !typedGramsOk(typedGrams, rules))
      ? `Escolha ${weightChoicesText({ ...rules, sizes: [] })}.`
      : null;

  if (!rules.sizes.length)
    return (
      <>
        <p className="pdp__weight">
          <Scale size={16} aria-hidden />
          Vendido por peso: escolha quanto quer embaixo, de {shortGrams(rules.minG)} a{' '}
          {shortGrams(rules.maxG)}. O preço é do quilo.
        </p>
        {rules.hint && <Hint text={rules.hint} />}
      </>
    );

  return (
    <section className="og wp" role="group" aria-labelledby="wp-title">
      <div className="og__head">
        <span className="og__title">
          <span className="og__name-g" id="wp-title">
            Escolha o tamanho
          </span>
          <span className="og__rule">Preço do quilo: o valor sai pelo peso escolhido</span>
        </span>
        <span className="og__tag is-done">{shortGrams(grams)}</span>
      </div>
      <div className="og__chips" role="radiogroup" aria-label="Tamanho">
        {rules.sizes.map((s) => (
          <button
            key={s.grams}
            type="button"
            role="radio"
            aria-checked={sizeOn && s.grams === grams}
            className="og__chip"
            onClick={() => {
              setTyped('');
              onChange(s.grams, true);
            }}
          >
            {shortGrams(s.grams)}
            {s.label && <small>{s.label}</small>}
          </button>
        ))}
      </div>
      {rules.typed && (
        <div className="wp__other">
          <Field
            label="Ou digite outro peso (kg)"
            hint={
              typedErr ? (
                <span id="wp-err" className="wp__err" role="alert">
                  {typedErr}
                </span>
              ) : undefined
            }
          >
            <input
              inputMode="decimal"
              placeholder={`Ex.: ${((rules.minG + rules.stepG) / 1000).toLocaleString('pt-BR')}`}
              value={typed}
              aria-invalid={!!typedErr || undefined}
              aria-describedby={typedErr ? 'wp-err' : undefined}
              onChange={(e) => {
                const v = e.target.value.replace(/[^\d.,]/g, '').slice(0, 7);
                setTyped(v);
                if (!v) return onChange(rules.sizes[0]!.grams, true);
                const g = parseKgInput(v);
                const ok = g !== null && typedGramsOk(g, rules);
                onChange(ok ? g : grams, ok);
              }}
            />
          </Field>
        </div>
      )}
      {rules.hint && <Hint text={rules.hint} />}
    </section>
  );
}

function Hint({ text }: { text: string }) {
  return (
    <p className="wp__hint">
      <Lightbulb size={16} aria-hidden />
      {text}
    </p>
  );
}
