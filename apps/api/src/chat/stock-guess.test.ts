import { describe, expect, it } from 'vitest';
import { readStockGuess, readSupplies, STOCK_MAX, stockQuestion } from './stock-guess';

describe('estoque sugerido pela IA', () => {
  it('numera os itens com categoria, preço e descrição curta', () => {
    const q = stockQuestion([
      {
        name: 'X-Burger',
        category: 'Lanches',
        price: '28.90',
        description: 'Pão,  carne e queijo',
      },
      { name: 'Coca-Cola lata', category: 'Bebidas', price: null },
    ]);
    expect(q).toContain('0. X-Burger (Lanches) · R$ 28,90 · Pão, carne e queijo');
    expect(q).toContain('1. Coca-Cola lata (Bebidas) · sem preço');
  });

  it('lê a sugestão de cada item, o "não controlar" e o que faltou', () => {
    const raw =
      'Aqui está: {"items":[{"i":0,"qty":30,"min":6},{"i":1,"qty":null,"min":null},{"i":3,"qty":"48","min":"10"}]}';
    expect(readStockGuess(raw, 4)).toEqual([
      { qty: 30, min: 6 },
      null,
      undefined,
      { qty: 48, min: 10 },
    ]);
  });

  it('corrige número estranho: mínimo vazio, maior que a quantidade ou fora da lista', () => {
    const raw = JSON.stringify({
      items: [
        { i: 0, qty: 20 },
        { i: 1, qty: 10, min: 50 },
        { i: 2, qty: 1e9, min: 3 },
        { i: 9, qty: 5, min: 1 },
        { i: 0, qty: 99, min: 9 },
      ],
    });
    expect(readStockGuess(raw, 3)).toEqual([
      { qty: 20, min: 4 },
      { qty: 10, min: 10 },
      { qty: STOCK_MAX, min: 3 },
    ]);
  });

  it('resposta que não é JSON não sugere nada', () => {
    expect(readStockGuess('não sei', 2)).toEqual([undefined, undefined]);
    expect(readStockGuess('{"itens": 3}', 1)).toEqual([undefined]);
  });

  it('insumos e ficha técnica: une repetidos, arredonda e só guarda o que alguma ficha usa', () => {
    const raw = JSON.stringify({
      supplies: [
        { n: 'Pão de cachorro-quente', u: 'un', qty: 100.4, min: 20 },
        { n: 'Salsicha', u: 'UN', qty: 0 },
        { n: 'Maionese', u: 'ml', qty: 2000, min: 9000 },
        { n: 'salsicha', u: 'un', qty: 30 }, // repetido: vira o mesmo insumo
        { n: 'Areia', u: 'kg', qty: 1 }, // unidade fora da lista
        { n: 'Sobrando', u: 'g', qty: 500 }, // nenhuma ficha usa
      ],
      items: [
        {
          i: 0,
          recipe: [
            { s: 0, q: 1.4 },
            { s: 1, q: 1 },
            { s: 2, q: 15.26 },
            { s: 3, q: 2 }, // mesmo insumo da linha de cima: ignora
            { s: 4, q: 1 }, // descartado
            { s: 2, q: 5 },
          ],
        },
        { i: 1, recipe: [{ s: 1, q: 0 }] }, // nada válido: sem ficha
        { i: 9, recipe: [{ s: 0, q: 1 }] }, // fora da lista
        { i: 0, recipe: [{ s: 0, q: 3 }] }, // item repetido: vale o primeiro
      ],
    });
    const { supplies, recipes } = readSupplies(raw, 2);
    expect(supplies).toEqual([
      { name: 'Pão de cachorro-quente', unit: 'un', qty: 100, min: 20 },
      { name: 'Salsicha', unit: 'un', qty: 50, min: 10 },
      { name: 'Maionese', unit: 'ml', qty: 2000, min: 2000 },
    ]);
    expect(recipes).toEqual([
      [
        { supply: 'Pão de cachorro-quente', qty: 1 },
        { supply: 'Salsicha', qty: 1 },
        { supply: 'Maionese', qty: 15.3 },
      ],
      undefined,
    ]);
  });

  it('insumos: resposta que não é JSON não monta nada', () => {
    expect(readSupplies('não sei', 1)).toEqual({ supplies: [], recipes: [undefined] });
  });
});
