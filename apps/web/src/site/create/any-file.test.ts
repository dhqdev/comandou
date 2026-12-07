// @vitest-environment node
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { decodeText, detectKind, fileLabel, kindByBytes, officeText, plainText } from './any-file';

/** Zip mínimo (deflate, sem CRC: a leitura não confere) para montar docx/xlsx de teste. */
function zip(files: Record<string, string>): Uint8Array {
  const enc = new TextEncoder();
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(enc.encode(name));
    const data = deflateRawSync(Buffer.from(enc.encode(text)));
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(data.length, 18);
    lh.writeUInt16LE(n.length, 26);
    locals.push(lh, n, data);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(data.length, 20);
    ch.writeUInt16LE(n.length, 28);
    ch.writeUInt32LE(offset, 42);
    central.push(ch, n);
    offset += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, end]));
}

describe('qualquer arquivo na criação (0.350.2)', () => {
  it('reconhece o tipo pelo começo do arquivo, não pelo nome', async () => {
    expect(kindByBytes(new TextEncoder().encode('%PDF-1.7'))).toBe('pdf');
    expect(kindByBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image');
    expect(kindByBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]))).toBe('image');
    const heic = new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode('ftypheic')]);
    expect(kindByBytes(heic)).toBe('image');
    expect(kindByBytes(new Uint8Array([0x50, 0x4b, 3, 4]))).toBe('office');
    // Foto com nome errado (".txt") continua sendo foto.
    const f = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0])], 'cardapio.txt');
    expect(await detectKind(f)).toBe('image');
    expect(await detectKind(new File(['X-Burger 28,90\nBatata 12,00'], 'itens'))).toBe('text');
  });

  it('dá nome amigável para cada tipo', () => {
    expect(fileLabel(new File([''], 'a.pdf'))).toBe('PDF');
    expect(fileLabel(new File([''], 'a.HEIC'))).toBe('Foto');
    expect(fileLabel(new File([''], 'precos.xlsx'))).toBe('Planilha');
    expect(fileLabel(new File([''], 'cardapio.docx'))).toBe('Documento');
    expect(fileLabel(new File([''], 'x.bin'))).toBe('Arquivo');
  });

  it('lê texto em UTF-8 e no jeito antigo do Windows', () => {
    expect(decodeText(new TextEncoder().encode('Pão de queijo'))).toBe('Pão de queijo');
    expect(decodeText(new Uint8Array([0x50, 0xe3, 0x6f]))).toBe('Pão');
  });

  it('tira as marcas de HTML e RTF', () => {
    expect(plainText('m.html', '<h1>Lanches</h1><p>X-Salada &amp; batata 30,00</p>')).toContain(
      'X-Salada & batata 30,00',
    );
    const rtf = plainText('m.rtf', '{\\rtf1\\ansi {\\b Pizza} 45,00\\par Suco 9,00}');
    expect(rtf).toContain('Pizza 45,00');
    expect(rtf).toContain('Suco 9,00');
  });

  it('lê o texto de um Word', async () => {
    const docx = zip({
      'word/document.xml':
        '<w:document><w:body><w:p><w:r><w:t>X-Burger</w:t></w:r><w:r><w:tab/><w:t>28,90</w:t></w:r></w:p><w:p><w:r><w:t>Coca &amp; gelo</w:t></w:r></w:p></w:body></w:document>',
    });
    const t = await officeText(docx);
    expect(t).toContain('X-Burger\t28,90');
    expect(t).toContain('Coca & gelo');
  });

  it('lê as linhas de uma planilha do Excel', async () => {
    const xlsx = zip({
      'xl/sharedStrings.xml':
        '<sst><si><t>Item</t></si><si><t>Preço</t></si><si><t>Pastel</t></si></sst>',
      'xl/worksheets/sheet1.xml':
        '<worksheet><sheetData><row r="1"><c t="s"><v>0</v></c><c t="s"><v>1</v></c></row><row r="2"><c t="s"><v>2</v></c><c><v>9.5</v></c></row></sheetData></worksheet>',
    });
    const t = await officeText(xlsx);
    expect(t).toContain('Item | Preço');
    expect(t).toContain('Pastel | 9.5');
  });
});
