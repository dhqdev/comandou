import { encodePng } from '../../birthdays/birthday-image';
import { EMPTY_STORE } from '../../chat/store-import';
import { cropBox, cropMenuPhotos, padBox } from './menu-photos';
import { describe, expect, it } from 'vitest';
import {
  applyStock,
  isCnpj,
  legalDocument,
  linksIn,
  mergeCompose,
  nameInSource,
  publicDraft,
  readComposeDraft,
  readSiteDraft,
  type SiteDraft,
} from './site-ai';

describe('readSiteDraft', () => {
  it('lê loja, frase e itens, e usa a frase quando falta o "sobre"', () => {
    const d = readSiteDraft(
      JSON.stringify({
        store: { name: 'Fumaça', tagline: '  Smash na chapa  ', brandColor: '#E23A00' },
        categories: [{ name: 'Lanches', items: [{ name: 'Smash', price: 'R$ 32,90', image: 0 }] }],
      }),
      ['https://fumaca.com/smash.jpg'],
    );
    expect(d.tagline).toBe('Smash na chapa');
    expect(d.store.about).toBe('Smash na chapa');
    expect(d.store.brandColor).toBe('#e23a00');
    expect(d.categories[0]!.items[0]).toMatchObject({
      price: '32.90',
      imageUrl: 'https://fumaca.com/smash.jpg',
    });
    expect(publicDraft(d).items).toBe(1);
  });

  it('itens sugeridos (lugar sem cardápio) nunca vêm com preço', () => {
    const d = readSiteDraft(
      JSON.stringify({
        store: { name: 'Bar do Zé' },
        suggested: true,
        categories: [{ name: 'Petiscos', items: [{ name: 'Torresmo', price: '25.00' }] }],
      }),
    );
    expect(d.suggested).toBe(true);
    expect(d.categories[0]!.items[0]!.price).toBeNull();
  });

  it('resposta que não é JSON vira rascunho vazio', () => {
    const d = readSiteDraft('desculpe, não consegui');
    expect(d.categories).toEqual([]);
    expect(d.store.name).toBeNull();
  });
});

describe('campo único da criação (0.279)', () => {
  it('CNPJ e CPF com os dígitos conferidos', () => {
    expect(isCnpj('11222333000181')).toBe(true);
    expect(isCnpj('11222333000182')).toBe(false);
    expect(legalDocument('11.222.333/0001-81')).toBe('11222333000181');
    // CNPJ novo, com letras (desde 07/2026): exemplo oficial da Receita.
    expect(legalDocument('12.abc.345/01de-35')).toBe('12ABC34501DE35');
    expect(legalDocument('12.ABC.345/01DE-36')).toBeNull();
    expect(legalDocument('529.982.247-25')).toBe('52998224725');
    expect(legalDocument('111.111.111-11')).toBeNull();
    expect(legalDocument(null)).toBeNull();
  });

  it('links do texto (até 3), com e sem http', () => {
    expect(
      linksIn(
        'Somos a Pastelaria, site pastelaria.com.br e https://maps.app.goo.gl/abc123. www.ifood.com.br/x',
      ),
    ).toEqual([
      'https://pastelaria.com.br',
      'https://maps.app.goo.gl/abc123',
      'https://www.ifood.com.br/x',
    ]);
  });

  it('lê a parte nova: CNPJ, razão social, CEP e o tipo do arquivo', () => {
    const raw = JSON.stringify({
      store: {
        name: 'Pastelaria do Zé',
        document: '11.222.333/0001-81',
        legalName: 'Zé Pastéis Ltda',
        cep: '13040-702',
        address: 'Rua A, 10, Centro',
      },
      file: 'logo',
      suggested: true,
      categories: [{ name: 'Pastéis', items: [{ name: 'Carne', price: null }] }],
    });
    const { draft, file } = readComposeDraft(raw);
    expect(file).toBe('logo');
    expect(draft.legal).toEqual({ document: '11222333000181', legalName: 'Zé Pastéis Ltda' });
    expect(draft.store.cep).toBe('13040702');
    // Logo não traz itens (nem sugeridos).
    expect(draft.categories).toEqual([]);
    expect(draft.suggested).toBe(false);
  });

  it('junta as partes: cardápio de verdade tira a sugestão, a loja e a empresa se completam', () => {
    const a = readComposeDraft(
      JSON.stringify({
        store: { name: 'Pastelaria do Zé' },
        suggested: true,
        categories: [{ name: 'Sugestões', items: [{ name: 'Pastel de queijo' }] }],
      }),
    ).draft;
    const b = readComposeDraft(
      JSON.stringify({
        store: { name: 'Outro nome', address: 'Rua A, 10', document: '11222333000181' },
        file: 'menu',
        categories: [{ name: 'Pastéis', items: [{ name: 'Carne', price: '12.00' }] }],
      }),
    ).draft;
    const m = mergeCompose({ ...a, parts: 1 }, { ...b, parts: 1, files: ['menu'] });
    expect(m.store.name).toBe('Pastelaria do Zé');
    expect(m.store.address).toBe('Rua A, 10');
    expect(m.suggested).toBe(false);
    expect(m.categories.map((c) => c.name)).toEqual(['Pastéis']);
    expect(m.legal?.document).toBe('11222333000181');
    expect(m.parts).toBe(2);
    expect(m.files).toEqual(['menu']);
  });
});

describe('nome e fotos da criação pelo site (0.282)', () => {
  it('nome que não está escrito no texto é chute da IA', () => {
    const text = 'seguinte, o nome do meu restaurante está no pdf. de uma olhada em tudo nele';
    expect(nameInSource('Pizzaria do Zé', text)).toBe(false);
    expect(nameInSource('MacMax Burger', 'Siga @MACMAXBURGER no Instagram')).toBe(true);
    expect(nameInSource('Cantina da Nona', 'Somos a Cantina da Nona, massas caseiras')).toBe(true);
    expect(nameInSource('Pizzaria', 'minha pizzaria abre às 18h')).toBe(true);
    expect(nameInSource(null, 'qualquer coisa')).toBe(false);
  });

  it('recorta a foto de cada prato e o logo da foto do cardápio', async () => {
    // Imagem 200×100: metade esquerda vermelha (o "prato"), direita azul (o "logo").
    const px = new Uint8Array(200 * 100 * 4);
    for (let y = 0; y < 100; y++)
      for (let x = 0; x < 200; x++)
        px.set(x < 100 ? [220, 30, 30, 255] : [30, 30, 220, 255], (y * 200 + x) * 4);
    const png = encodePng(200, 100, px);
    const draft = {
      store: { ...EMPTY_STORE, logoBox: [100, 600, 900, 950] as [number, number, number, number] },
      tagline: null,
      suggested: false,
      categories: [
        {
          name: 'Lanches',
          items: [
            { name: 'X-Burger', description: null, price: '20.00', photoBox: [100, 50, 900, 450] },
            { name: 'Suco', description: null, price: '8.00' },
          ],
        },
      ],
    } as unknown as SiteDraft;
    const out = await cropMenuPhotos(png, 'image/png', draft, { logo: true });
    const items = out.categories[0]!.items as { imageUrl?: string | null; photoBox?: unknown }[];
    expect(items[0]!.imageUrl).toMatch(/^data:image\/webp;base64,/);
    expect(items[0]!.photoBox).toBeUndefined();
    expect(items[1]!.imageUrl).toBeNull();
    expect(out.store.logoUrl).toMatch(/^data:image\/webp;base64,/);
    // A cor do recorte é a do lado certo da imagem.
    const part = cropBox({ width: 200, height: 100, data: px }, [100, 50, 900, 450]);
    expect(Array.from(part!.data.slice(0, 3))).toEqual([220, 30, 30]);
  });
});

describe('corte das fotos do cardápio', () => {
  it('coluna de fotos: a primeira não sobe no título e as vizinhas se dividem no meio', () => {
    const boxes: [number, number, number, number][] = [
      [50, 100, 300, 300], // alta: pegou o título de cima
      [290, 100, 400, 300],
      [420, 100, 530, 300],
      [550, 100, 660, 300],
    ];
    const [t, l, b, r] = padBox(boxes[0]!, boxes);
    // Altura típica 110 → no máximo 121, cortando por cima (lado sem vizinho).
    expect(t).toBeCloseTo(300 - 121 - 20);
    // Embaixo encosta na de baixo (que começa em 290): corte no meio da sobra.
    expect(b).toBe(295);
    expect([l, r]).toEqual([80, 320]);
    // A do meio, com vizinhas dos dois lados: mesma altura, folga até o meio de cada vizinha.
    expect(padBox(boxes[2]!, boxes)).toEqual([410, 80, 540, 320]);
  });
});

describe('estoque com ficha técnica', () => {
  it('item com ficha não conta porções; insumos de outra página não se repetem', () => {
    const d: SiteDraft = {
      categories: [
        {
          name: 'Dogs',
          items: [
            { name: 'Tradicional', price: '19.00' },
            { name: 'Refri lata', price: '6.00' },
          ],
        },
      ],
      supplies: [{ name: 'Salsicha', unit: 'un', qty: 50, min: 10 }],
    } as SiteDraft;
    const out = applyStock(
      d,
      [
        { name: 'Tradicional', category: 'Dogs', price: '19.00' },
        { name: 'Refri lata', category: 'Dogs', price: '6.00' },
      ],
      [
        { qty: 30, min: 5 },
        { qty: 24, min: 6 },
      ],
      {
        supplies: [
          { name: 'salsicha', unit: 'un', qty: 80, min: 10 },
          { name: 'Pão', unit: 'un', qty: 100, min: 20 },
        ],
        recipes: [
          [
            { supply: 'Salsicha', qty: 1 },
            { supply: 'Pão', qty: 1 },
          ],
          undefined,
        ],
      },
    );
    const [trad, refri] = out.categories[0]!.items;
    expect(trad).toMatchObject({
      stock: null,
      recipe: [{ supply: 'Salsicha' }, { supply: 'Pão' }],
    });
    expect(refri).toMatchObject({ stock: { qty: 24, min: 6 } });
    expect(out.supplies?.map((s) => s.name)).toEqual(['Salsicha', 'Pão']);
  });
});
