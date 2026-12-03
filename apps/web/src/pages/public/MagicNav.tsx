import type { LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { NavLink, useLocation } from 'react-router';
import './magic-nav.css';

/**
 * Menu de baixo do cardápio no celular: barra simples presa na borda de baixo, com ícone e nome
 * em todas as abas. A aba aberta fica na cor da loja, com um fundo suave atrás do ícone.
 */

export interface MagicTab {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  badge: number;
  /** Botão redondo do meio (o Cardápio do Início novo, 0.289). */
  center?: boolean;
}

/** Aba aberta para o caminho atual (as de baixo também valem para as telas dentro delas). */
function activeIndex(tabs: MagicTab[], pathname: string) {
  const path = pathname.replace(/\/+$/, '') || '/';
  return tabs.findIndex((t) =>
    t.end ? path === t.to : path === t.to || path.startsWith(`${t.to}/`),
  );
}

export function MagicNav({
  tabs,
  hidden,
  label,
  dot,
}: {
  tabs: MagicTab[];
  hidden?: boolean;
  label: string;
  dot(n: number): React.ReactNode;
}) {
  const { pathname } = useLocation();
  // A aba tocada acende na hora (03/12, "menus lentos"): a tela nova pode levar um instante para
  // desenhar, e sem resposta o cliente tocava de novo. Vale até o caminho mudar.
  const [pressed, setPressed] = useState<{ i: number; from: string } | null>(null);
  const idx = pressed && pressed.from === pathname ? pressed.i : activeIndex(tabs, pathname);
  return (
    <nav className="mnav" data-hidden={hidden || undefined} aria-label={label}>
      <div className="mnav__items">
        {tabs.map((t, i) => (
          <NavLink
            key={t.to}
            to={t.to}
            end={t.end}
            className="mnav__item"
            data-on={i === idx || undefined}
            data-center={t.center || undefined}
            onClick={(e) => {
              if (!e.defaultPrevented && !e.metaKey && !e.ctrlKey && i !== idx) {
                setPressed({ i, from: pathname });
                // Navegação barrada (sem trocar de caminho): a aba volta a ser a de verdade.
                window.setTimeout(() => setPressed(null), 1500);
              }
            }}
          >
            <span className="mnav__icon">
              <t.icon size={21} aria-hidden strokeWidth={i === idx ? 2.3 : 2} />
              {dot(t.badge)}
            </span>
            <span className="mnav__label">{t.label}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
