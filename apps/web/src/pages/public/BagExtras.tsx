import { Plus } from 'lucide-react';
import { useState } from 'react';
import { bagExtras } from './bag-extras';
import { useStore } from './context';
import { productGlyph } from './food-glyph';
import { useOpenProduct, useQuickAdd } from './HomeScreen';
import { itemPrice, quickAddable } from './menu-core';
import { Photo } from './ui';

const TITLE = { drink: 'Vai uma bebida?', dessert: 'E de sobremesa?' };

/**
 * Sugestão embaixo dos itens da sacola. A lista é escolhida quando a sacola abre e não troca
 * enquanto ela está na tela: quem põe uma bebida pode querer outra.
 */
export function BagExtras() {
  const { menu, cart, product } = useStore();
  const open = useOpenProduct();
  const quick = useQuickAdd();
  const [found] = useState(() =>
    bagExtras(
      menu,
      cart.map((l) => l.productId),
    ),
  );
  const list = (found?.ids ?? []).flatMap((id) => {
    const p = product(id);
    return p && !p.soldOut ? [p] : [];
  });
  if (!found || !list.length) return null;
  return (
    <section className="bagx" aria-labelledby="bagx-title">
      <h2 className="bagx__title" id="bagx-title">
        {TITLE[found.kind]}
      </h2>
      <ul className="bagx__rail">
        {list.map((p) => {
          const price = itemPrice(p);
          const n = cart
            .filter((l) => l.productId === p.id)
            .reduce((sum, l) => sum + (l.weight ? 1 : l.quantity), 0);
          return (
            <li key={p.id} className="bagx__card">
              <Photo
                src={p.imageUrl}
                alt=""
                ratio="1 / 1"
                w={320}
                className="bagx__photo"
                glyph={productGlyph(menu, p.id, p.name)}
              />
              <button
                type="button"
                className="bagx__open"
                onClick={(e) => open(p, e.currentTarget.closest<HTMLElement>('.bagx__card'))}
              >
                {p.name}
              </button>
              <span className="bagx__price">
                {price.from && <small>a partir de </small>}
                {price.text}
              </span>
              <button
                type="button"
                className="bagx__add"
                data-in={n > 0 || undefined}
                aria-label={
                  n > 0 ? `Adicionar mais ${p.name} (${n} na sacola)` : `Adicionar ${p.name}`
                }
                onClick={(e) =>
                  quickAddable(p)
                    ? quick(p, null)
                    : open(p, e.currentTarget.closest<HTMLElement>('.bagx__card'))
                }
              >
                {n > 0 ? n : <Plus size={18} aria-hidden />}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
