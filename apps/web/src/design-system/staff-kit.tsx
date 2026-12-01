import { CheckCircle2 } from 'lucide-react';
import { CSSProperties, KeyboardEvent, ReactNode, useState } from 'react';
import { Link } from 'react-router';
import './staff-kit.css';

/**
 * Peças do app da equipe do redesenho de 30/11 (BRIEF seção 5), usadas no celular e no tablet:
 * linha de lista com o próximo passo, doca de botões presa embaixo, faixa "Precisa de você" e o
 * painel lateral do tablet (lista + detalhe ao lado). Só tokens `--cm-*`.
 */

export type RowTone = 'neutral' | 'brand' | 'warning' | 'success' | 'danger';

/**
 * Linha de lista (64 px no celular, 48 de toque mínimo no tablet): ícone num círculo de 40 px,
 * título, linha de apoio, valor e o botão do próximo passo **com nome** à direita. Tocar na linha
 * abre o detalhe; o botão faz a ação sem abrir. `selected`: a linha aberta no painel do tablet
 * (contorno laranja de 2 px).
 */
export function ListRow({
  icon,
  tone = 'neutral',
  title,
  meta,
  sub,
  value,
  chip,
  action,
  side,
  onOpen,
  selected,
  className = '',
  searchId,
}: {
  icon?: ReactNode;
  tone?: RowTone;
  title: ReactNode;
  /** Depois do título, em cinza (ex.: "Delivery"). */
  meta?: ReactNode;
  sub?: ReactNode;
  /** Valor em dinheiro: nunca quebra entre "R$" e o número. */
  value?: ReactNode;
  /** Pílula ao lado do valor (ex.: o tempo "5 min"). */
  chip?: ReactNode;
  /** O próximo passo (um <Button> com nome). */
  action?: ReactNode;
  /** Texto à direita que faz parte da linha (ex.: "dura ~2 dias"): tocar nele abre a linha. */
  side?: ReactNode;
  onOpen?: () => void;
  selected?: boolean;
  className?: string;
  /** `data-search-id` da linha (busca do topo e link do assistente piscam nela). */
  searchId?: string;
}) {
  const open = onOpen
    ? {
        role: 'button' as const,
        tabIndex: 0,
        onClick: onOpen,
        onKeyDown: (e: KeyboardEvent) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpen();
          }
        },
      }
    : {};
  return (
    <div
      className={`cm-row ${onOpen ? 'cm-row--open' : ''} ${className}`}
      data-selected={selected || undefined}
      aria-current={selected || undefined}
      data-search-id={searchId}
      {...open}
    >
      {icon && (
        <span className="cm-row__icon" data-tone={tone} aria-hidden>
          {icon}
        </span>
      )}
      <span className="cm-row__main">
        <span className="cm-row__title">
          {title}
          {meta && <span className="cm-row__meta"> · {meta}</span>}
        </span>
        {sub && <span className="cm-row__sub">{sub}</span>}
        {(value || chip) && (
          <span className="cm-row__money">
            {value && <span className="cm-row__value cm-money">{value}</span>}
            {chip}
          </span>
        )}
      </span>
      {side && <span className="cm-row__side">{side}</span>}
      {action && (
        // O botão faz a ação sem abrir a linha.
        <span
          className="cm-row__action"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          {action}
        </span>
      )}
    </div>
  );
}

/** Pílula de tempo ou situação na linha: cinza, âmbar (12 min) ou vermelho (15 min). */
export function RowChip({ tone = 'neutral', children }: { tone?: RowTone; children: ReactNode }) {
  return (
    <span className="cm-row__chip" data-tone={tone}>
      {children}
    </span>
  );
}

/**
 * Doca de baixo: até 3 botões presos acima da barra de abas (ou no pé, quando a tela não tem
 * abas), com o fundo esmaecendo por trás; o primário por último.
 */
export function Dock({ children, end }: { children: ReactNode; end?: boolean }) {
  return (
    <div className="cm-dock" data-end={end || undefined}>
      <div className="cm-dock__row">{children}</div>
    </div>
  );
}

export interface NeedItem {
  key: string;
  icon: ReactNode;
  /** Âmbar chamado e conta, verde Pix, vermelho atraso, cinza pedido. */
  tone: RowTone;
  title: ReactNode;
  sub?: ReactNode;
  /** O botão que resolve (um por linha). */
  action: ReactNode;
}

/**
 * "Precisa de você": a fila do que pede ação agora, do mais urgente ao menos, um botão por
 * linha. O item resolvido some; sem nada, "Tudo em dia".
 */
export function NeedsYou({
  items,
  title = 'Precisa de você',
  empty = 'Tudo em dia',
  limit,
}: {
  items: NeedItem[];
  title?: string;
  empty?: string;
  /** Mostra só os N primeiros (os mais urgentes) e "Ver mais N" abre o resto (01/12). */
  limit?: number;
}) {
  const [all, setAll] = useState(false);
  const cut = !!limit && !all && items.length > limit + 1;
  const shown = cut ? items.slice(0, limit) : items;
  return (
    <section className="cm-needs" aria-label={title}>
      <h2 className="cm-needs__title">
        {title}
        {items.length > 0 && <span className="cm-needs__count">{items.length}</span>}
      </h2>
      {items.length === 0 ? (
        <p className="cm-needs__empty">
          <CheckCircle2 size={18} aria-hidden /> {empty}
        </p>
      ) : (
        <div className="cm-needs__list">
          {shown.map((it) => (
            <div key={it.key} className="cm-needs__item">
              <span className="cm-row__icon" data-tone={it.tone} aria-hidden>
                {it.icon}
              </span>
              <span className="cm-row__main">
                <span className="cm-row__title">{it.title}</span>
                {it.sub && <span className="cm-row__sub">{it.sub}</span>}
              </span>
              <span className="cm-row__action">{it.action}</span>
            </div>
          ))}
          {cut && (
            <button type="button" className="cm-needs__more" onClick={() => setAll(true)}>
              Ver mais {items.length - limit}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/**
 * Lista com o detalhe ao lado (tablet): a lista à esquerda e o painel à direita, sem cobrir a
 * lista. O painel troca o conteúdo na hora (sem animação). No celular e no tablet em pé estreito
 * o painel vira folha (quem usa decide; aqui só a grade).
 */
export function SplitView({
  list,
  panel,
  listWidth = 432,
  className = '',
}: {
  list: ReactNode;
  panel: ReactNode;
  /** Largura da lista em px (Pedidos 432, Cardápio 208 + itens…). */
  listWidth?: number;
  className?: string;
}) {
  return (
    <div
      className={`cm-split ${className}`}
      style={{ '--cm-split-list': `${listWidth}px` } as CSSProperties}
    >
      <div className="cm-split__list">{list}</div>
      {panel}
    </div>
  );
}

/** Painel lateral do tablet: cabeçalho, corpo que rola e pé preso com os botões. */
export function DetailPanel({
  title,
  subtitle,
  actions,
  footer,
  children,
  label,
  className = '',
  role,
}: {
  className?: string;
  /** "dialog" quando o painel faz o papel de uma janela ao lado (não modal). */
  role?: 'dialog' | 'region';
  title: ReactNode;
  subtitle?: ReactNode;
  /** Até duas ações à direita do título (ex.: Mais ações). */
  actions?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  /** Rótulo acessível (o título em texto). */
  label?: string;
}) {
  return (
    <aside className={`cm-panel ${className}`} aria-label={label} role={role}>
      <header className="cm-panel__head">
        <div className="cm-panel__titles">
          <h2 className="cm-panel__title">{title}</h2>
          {subtitle && <p className="cm-panel__sub">{subtitle}</p>}
        </div>
        {actions && <div className="cm-panel__actions">{actions}</div>}
      </header>
      <div className="cm-panel__body">{children}</div>
      {footer && <footer className="cm-panel__foot">{footer}</footer>}
    </aside>
  );
}

export interface AreaLink {
  to: string;
  label: string;
  /** Também acende nestes endereços (ex.: o detalhe de uma nota dentro de NFC-e). */
  also?: string[];
  /** Número ao lado do nome (ex.: notas recebidas esperando ciência). */
  count?: number;
  end?: boolean;
  /** Quem desenha já sabe se é a tela atual (ex.: um grupo de abas). */
  active?: boolean;
}

/**
 * Subtelas de uma área no celular e no tablet (redesenho de 30/11: "as subtelas moram dentro da
 * área"): pílulas numa faixa que corre de lado, a da tela atual cheia. No notebook as subtelas
 * ficam no menu lateral, então quem usa só desenha isto fora do notebook.
 */
export function AreaNav({
  label,
  links,
  pathname,
}: {
  label: string;
  links: AreaLink[];
  pathname: string;
}) {
  const on = (l: AreaLink) =>
    l.active ??
    [l.to, ...(l.also ?? [])].some((p) =>
      l.end && p === l.to ? pathname === p : pathname === p || pathname.startsWith(`${p}/`),
    );
  return (
    <nav className="cm-areas" aria-label={label}>
      {links.map((l) => (
        <Link
          key={l.to}
          to={l.to}
          className="cm-areas__item"
          aria-current={on(l) ? 'page' : undefined}
        >
          {l.label}
          {!!l.count && <span className="cm-areas__n">{l.count}</span>}
        </Link>
      ))}
    </nav>
  );
}

/**
 * Abas da tela em pílulas (celular e tablet): o mesmo desenho do `AreaNav`, para abas que trocam o
 * conteúdo sem mudar o endereço (ex.: Visão geral, Contas, Fechamentos… no Financeiro). Continua
 * sendo aba para o leitor de tela e para os testes (`role="tab"`).
 */
export function PillTabs<T extends string>({
  label,
  value,
  onChange,
  items,
}: {
  label: string;
  value: T;
  onChange(v: T): void;
  items: readonly (readonly [T, string])[];
}) {
  return (
    <div className="cm-areas" role="tablist" aria-label={label}>
      {items.map(([v, text]) => (
        <button
          key={v}
          type="button"
          role="tab"
          className="cm-areas__item"
          aria-selected={v === value}
          onClick={() => onChange(v)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
