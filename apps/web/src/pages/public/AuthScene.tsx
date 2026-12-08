import { ReactNode, useRef } from 'react';
import { SceneBackdrop, SceneStage, useLoginLook } from '../../features/login-scene/LoginScene';
import { splitPitch } from '../../features/login-scene/scene-motion';
import { useStore } from './context';
import { Photo } from './ui';
import './auth-scene.css';

const DEFAULT_MENU_PITCH = {
  title: 'Bateu a fome?',
  accent: 'Entre e peça',
  text: 'Seus pedidos, endereços e pontos sempre à mão.',
};

/**
 * Login do cardápio (0.372, pedido do David: "faça um para a parte de login do cardápio também"):
 * a mesma cena do login do sistema num quadro. Foto do restaurante de fundo, a logo, o nome e a
 * frase da loja no alto à esquerda, e o Touco espiando à direita, segurando a borda do cartão.
 * A frase e a foto saem de Loja online › Aparência › Tela de entrada.
 */
export function AuthScene({ children }: { children: ReactNode }) {
  const { menu } = useStore();
  const root = useRef<HTMLDivElement>(null);
  const look = useLoginLook();
  const r = menu.restaurant;
  const [first, second] = look.menuTitle
    ? splitPitch(look.menuTitle)
    : [DEFAULT_MENU_PITCH.title, DEFAULT_MENU_PITCH.accent];
  const text = look.menuTitle ? look.menuText : DEFAULT_MENU_PITCH.text;
  return (
    <div className="auth-scene lscene-dark" ref={root} data-mascots={look.mascots || undefined}>
      <SceneBackdrop look={look} className="lscene-bg--box" />
      <header className="auth-scene__top">
        <span className="auth-scene__brand">
          <span className="auth-scene__logo">
            {r.logoUrl ? (
              <Photo src={r.logoUrl} alt="" eager />
            ) : (
              // Sem logo: a inicial na cor da loja, como no login do sistema.
              <span className="auth-scene__initial">{r.name.trim().charAt(0).toUpperCase()}</span>
            )}
          </span>
          <strong>{r.name}</strong>
        </span>
        <h2 className="auth-scene__pitch">
          <span>{first}</span>
          {second && <span className="auth-scene__accent">{second}</span>}
        </h2>
        {text && <p className="auth-scene__text">{text}</p>}
      </header>
      {children}
      <SceneStage
        root={root}
        card={() => root.current?.querySelector<HTMLElement>('.auth__card') ?? null}
        mode="menu"
        on={look.mascots}
      />
    </div>
  );
}
