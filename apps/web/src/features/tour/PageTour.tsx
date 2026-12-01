import { GraduationCap } from 'lucide-react';
import { lazy, Suspense, useSyncExternalStore } from 'react';
import { Button, type FrameItem } from '../../design-system';

/**
 * Tutoriais de cada tela: o botão "Tutorial" no topo da tela abre o tour guiado daquela parte do
 * sistema. Um só lugar (PageTourHost, no AppShell) desenha o tour, com o menu da pessoa.
 */
export type PageTourId =
  | 'cardapio'
  | 'item'
  | 'fiscal'
  | 'estoque'
  | 'impressao'
  | 'ajustes'
  | 'caixa'
  | 'salao'
  | 'loja'
  | 'entregas'
  | 'equipe';

type Running = { id: PageTourId; path: string } | null;

let running: Running = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export function startPageTour(id: PageTourId) {
  running = { id, path: window.location.pathname };
  emit();
}

function stopPageTour() {
  running = null;
  emit();
}

function useRunning() {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => {
        subs.delete(cb);
      };
    },
    () => running,
    () => null,
  );
}

const PageTourRunner = lazy(() =>
  import('./PageTourRunner').then((m) => ({ default: m.PageTourRunner })),
);

export function PageTourHost({ items, tabs }: { items: FrameItem[]; tabs: string[] }) {
  const r = useRunning();
  if (!r) return null;
  return (
    <Suspense fallback={null}>
      <PageTourRunner running={r} onClose={stopPageTour} items={items} tabs={tabs} />
    </Suspense>
  );
}

/** Botão "Tutorial" do topo da tela. */
export function TourButton({ tour, label = 'Tutorial' }: { tour: PageTourId; label?: string }) {
  return (
    <Button
      variant="secondary"
      size="sm"
      icon={<GraduationCap size={15} />}
      data-tour-button={tour}
      title="Passo a passo desta tela"
      aria-label={label}
      className="tour-btn"
      onClick={() => startPageTour(tour)}
    >
      <span className="tour-btn__text">{label}</span>
    </Button>
  );
}
