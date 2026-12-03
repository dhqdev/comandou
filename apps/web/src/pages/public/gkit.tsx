import { ChevronRight } from 'lucide-react';
import type { CSSProperties, MouseEvent, ReactElement, ReactNode } from 'react';
import { Link } from 'react-router';
import './gkit.css';

/**
 * Peças no jeito dos apps do Google (pedido do David, 02/12: "componentes que usam algumas cores
 * chave para cada cenário"): cada assunto tem a sua cor (dados = verde, endereço = azul-petróleo,
 * pagamento = azul, pontos = âmbar, cupons = rosa, ajuda = cinza, sair = vermelho). O ícone fica
 * numa bolinha com o tom claro da cor; o cartão é a superfície em tom neutro com cantos grandes.
 * Movimento mínimo: entram em cascata curta e afundam de leve no toque. Prefixo `gk-`.
 */
export type Tone =
  'green' | 'teal' | 'blue' | 'indigo' | 'purple' | 'pink' | 'red' | 'orange' | 'amber' | 'gray';

/** Grupo com título (opcional) e as linhas num cartão de cantos grandes. */
export function GGroup({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="gk-group">
      {title && <h2 className="gk-group__title">{title}</h2>}
      <div className="gk-card">{children}</div>
    </section>
  );
}

/** Bolinha do ícone no tom do assunto. */
export function GIcon({
  tone,
  children,
  size = 40,
}: {
  tone: Tone;
  children: ReactNode;
  size?: number;
}) {
  return (
    <span className="gk-icon" data-tone={tone} style={{ '--gk-s': `${size}px` } as CSSProperties}>
      {children}
    </span>
  );
}

/**
 * Linha: ícone colorido, título, linha de apoio e, no fim, a seta, um número ou um interruptor.
 * Vira link (`to`), botão (`onClick`) ou só texto.
 */
export function GItem({
  tone,
  icon,
  title,
  hint,
  to,
  onClick,
  count,
  toggle,
  danger,
  i = 0,
}: {
  tone: Tone;
  icon: ReactElement;
  title: ReactNode;
  hint?: ReactNode;
  to?: string;
  onClick?: (e: MouseEvent<HTMLElement>) => void;
  /** Bolinha com um número (respostas novas). */
  count?: number;
  /** Interruptor no fim (ligado/desligado). */
  toggle?: boolean;
  danger?: boolean;
  /** Posição na cascata de entrada. */
  i?: number;
}) {
  const body = (
    <>
      <GIcon tone={tone}>{icon}</GIcon>
      <span className="gk-item__text">
        <strong>{title}</strong>
        {hint && <small>{hint}</small>}
      </span>
      {count ? (
        <b className="gk-item__count" aria-label={`${count} novas`}>
          {count > 9 ? '9+' : count}
        </b>
      ) : null}
      {toggle !== undefined ? (
        <span className="gk-switch" data-on={toggle || undefined} aria-hidden>
          <i />
        </span>
      ) : (
        (to || onClick) && <ChevronRight size={18} className="gk-item__chev" aria-hidden />
      )}
    </>
  );
  const props = {
    className: 'gk-item',
    'data-danger': danger || undefined,
    style: { '--i': i } as CSSProperties,
  };
  if (to)
    return (
      <Link {...props} to={to} onClick={onClick}>
        {body}
      </Link>
    );
  if (onClick)
    return (
      <button
        {...props}
        type="button"
        onClick={onClick}
        role={toggle !== undefined ? 'switch' : undefined}
        aria-checked={toggle !== undefined ? toggle : undefined}
      >
        {body}
      </button>
    );
  return <div {...props}>{body}</div>;
}

/** Atalho redondo com nome embaixo (os "destaques" do perfil). */
export function GShortcut({
  tone,
  icon,
  label,
  value,
  to,
  i = 0,
}: {
  tone: Tone;
  icon: ReactElement;
  label: string;
  /** Número em destaque no lugar do nome (ex.: saldo de pontos). */
  value?: string;
  to: string;
  i?: number;
}) {
  return (
    <Link className="gk-short" to={to} style={{ '--i': i } as CSSProperties}>
      <GIcon tone={tone} size={58}>
        {icon}
      </GIcon>
      <span className="gk-short__label">{label}</span>
      {value && <span className="gk-short__value">{value}</span>}
    </Link>
  );
}
