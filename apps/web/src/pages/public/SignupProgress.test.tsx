import { cleanup, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SignupProgress, signupSteps } from './SignupProgress';

afterEach(cleanup);

describe('barra de etapas do cadastro (0.353)', () => {
  it('endereço só existe com entrega', () => {
    expect(signupSteps(true)).toEqual(['celular', 'nome', 'email', 'aniver', 'casa']);
    expect(signupSteps(false)).not.toContain('casa');
  });

  it('mostra a etapa atual e enche os segmentos feitos', () => {
    const { container } = render(<SignupProgress steps={signupSteps(true)} current="email" />);
    expect(screen.getByText('Etapa 3 de 5')).toBeTruthy();
    expect(screen.getByText('E-mail')).toBeTruthy();
    const bar = screen.getByRole('progressbar');
    expect(bar.getAttribute('aria-valuenow')).toBe('2');
    expect(bar.getAttribute('aria-label')).toBe('Etapa 3 de 5: E-mail');
    const parts = [...container.querySelectorAll('.su-progress__bar i')] as HTMLElement[];
    expect(parts.map((i) => i.style.getPropertyValue('--f'))).toEqual(['1', '1', '0.5', '0', '0']);
  });

  it('no fim tudo cheio', () => {
    render(<SignupProgress steps={signupSteps(false)} current={null} />);
    expect(screen.getByText('Conta pronta')).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('4');
  });

  it('nada cresce nem esmaece ao entrar: só deslizar (transform)', () => {
    const css = readFileSync(join(__dirname, 'signup-steps.css'), 'utf8').replace(
      /\/\*[\s\S]*?\*\//g,
      '',
    );
    const frames = [...css.matchAll(/@keyframes\s+([\w-]+)\s*\{([\s\S]*?\n)\}/g)];
    expect(frames.map((f) => f[1])).toContain('su-in');
    for (const [, name, body] of frames) {
      expect(body, name).not.toMatch(/opacity/);
      if (name !== 'su-burst') expect(body, name).not.toMatch(/scale\(/);
    }
  });
});
