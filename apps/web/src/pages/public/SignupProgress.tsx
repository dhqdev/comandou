import './signup-steps.css';
import { CSSProperties } from 'react';

/**
 * Etapas do cadastro do cliente (0.353): a mesma barra no "Como podemos te chamar?" do login e no
 * cadastro em etapas, para a pessoa ver que é um caminho só. Celular e Nome vêm do login; E-mail,
 * Aniversário e Endereço do `SignupSteps`. Endereço só existe no cardápio com entrega.
 */
export type SignupStepId = 'celular' | 'nome' | 'email' | 'aniver' | 'casa';

export const SIGNUP_LABEL: Record<SignupStepId, string> = {
  celular: 'Celular',
  nome: 'Nome',
  email: 'E-mail',
  aniver: 'Aniversário',
  casa: 'Endereço',
};

export const signupSteps = (delivery: boolean): SignupStepId[] =>
  delivery
    ? ['celular', 'nome', 'email', 'aniver', 'casa']
    : ['celular', 'nome', 'email', 'aniver'];

/**
 * Barra em segmentos: os feitos cheios na cor da loja, o atual pela metade. `current` = null é o
 * fim (tudo cheio). Só o preenchimento anda (transform), nada cresce ao abrir a tela.
 */
export function SignupProgress({
  steps,
  current,
}: {
  steps: SignupStepId[];
  current: SignupStepId | null;
}) {
  const at = current ? steps.indexOf(current) : steps.length;
  const label = current
    ? `Etapa ${at + 1} de ${steps.length}: ${SIGNUP_LABEL[current]}`
    : 'Conta pronta';
  return (
    <div className="su-progress" role="group" aria-label="Andamento do cadastro">
      <p className="su-progress__text" aria-live="polite">
        <span>{current ? `Etapa ${at + 1} de ${steps.length}` : 'Tudo certo'}</span>
        <strong>{current ? SIGNUP_LABEL[current] : 'Conta pronta'}</strong>
      </p>
      <span
        className="su-progress__bar"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={steps.length}
        aria-valuenow={Math.min(at, steps.length)}
      >
        {steps.map((s, i) => (
          <i
            key={s}
            style={{ '--f': i < at ? 1 : i === at ? 0.5 : 0 } as CSSProperties}
            data-done={i < at || undefined}
          />
        ))}
      </span>
    </div>
  );
}
