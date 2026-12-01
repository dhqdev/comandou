import { useMemo } from 'react';
import type { FrameItem } from '../../design-system';
import { GuidedTour, type TourEnds, type TourStop } from './GuidedTour';
import type { PageTourId } from './PageTour';
import * as T from './tours';

/** Roteiro e desenho do tutorial da tela: baixado só quando a pessoa toca em "Tutorial". */
const PLANS: Record<
  Exclude<PageTourId, 'item'>,
  { stops: TourStop[]; ends: TourEnds; label: string }
> = {
  cardapio: { stops: T.MENU_STOPS, ends: T.menuEnds, label: 'Tutorial do Cardápio' },
  fiscal: { stops: T.FISCAL_STOPS, ends: T.fiscalEnds, label: 'Tutorial da Nota fiscal' },
  estoque: { stops: T.STOCK_STOPS, ends: T.stockEnds, label: 'Tutorial do Estoque' },
  impressao: { stops: T.PRINT_STOPS, ends: T.printEnds, label: 'Tutorial da Impressão' },
  ajustes: { stops: T.SETTINGS_STOPS, ends: T.settingsEnds, label: 'Tutorial dos Ajustes' },
  caixa: { stops: T.CASH_STOPS, ends: T.cashEnds, label: 'Tutorial do Caixa' },
  salao: { stops: T.SALON_STOPS, ends: T.salonEnds, label: 'Tutorial do Salão' },
  loja: { stops: T.STORE_STOPS, ends: T.storeEnds, label: 'Tutorial da Loja online' },
  entregas: { stops: T.DELIVERY_STOPS, ends: T.deliveryEnds, label: 'Tutorial das Entregas' },
  equipe: { stops: T.TEAM_STOPS, ends: T.teamEnds, label: 'Tutorial da Equipe' },
};

function plan(r: { id: PageTourId; path: string }): {
  stops: TourStop[];
  ends: TourEnds;
  label: string;
} {
  if (r.id === 'item')
    return { stops: T.itemTour(r.path), ends: T.itemEnds, label: 'Tutorial do item' };
  return PLANS[r.id];
}

export function PageTourRunner({
  running,
  onClose,
  items,
  tabs,
}: {
  running: { id: PageTourId; path: string };
  onClose(): void;
  items: FrameItem[];
  tabs: string[];
}) {
  const p = useMemo(() => plan(running), [running]);
  return (
    <GuidedTour
      open
      onClose={onClose}
      stops={p.stops}
      ends={p.ends}
      items={items}
      tabs={tabs}
      label={p.label}
    />
  );
}
