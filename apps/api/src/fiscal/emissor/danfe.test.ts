import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { compose, emitente, item, nota, QR, rule } from '../../../test/emissor-notas';
import { pfxDeTeste } from '../../../test/emissor-apoio';
import { abrirPfx } from './assinatura';
import { code128 } from './code128';
import { danfePdf, DanfeInvalido } from './danfe';
import { notaAssinada } from './nfe';

const cert = abrirPfx(pfxDeTeste(), 'senha-teste');
const temPdftotext = spawnSync('pdftotext', ['-v'], { stdio: 'ignore' }).status === 0;

/** NF-e assinada de exemplo (com `n` itens). */
function nfe(n = 2, o: Parameters<typeof nota>[1] = {}) {
  const items = Array.from({ length: n }, (_, i) =>
    item(rule({ icmsCst: '102' }), {
      id: `i${i}`,
      productId: `p${i}`,
      name:
        i % 7 === 0
          ? `Combo família número ${i} com batata, refrigerante e sobremesa da casa`
          : `Item ${i}`,
      totalCents: 1000 + i,
    }),
  );
  const payload = compose({
    items,
    payments: [
      {
        method: 'cash',
        net: (items.reduce((a, x) => a + x.totalCents, 0) / 100).toFixed(2),
        change: '5.00',
      },
    ],
  });
  return notaAssinada(nota(payload, { modelo: '55', emitente: emitente(), ...o }), cert, null).xml;
}

/** Texto do PDF (pelo pdftotext, quando a máquina tem). */
function texto(pdf: Uint8Array): string {
  const dir = mkdtempSync(join(tmpdir(), 'danfe-'));
  const f = join(dir, 'd.pdf');
  writeFileSync(f, pdf);
  return spawnSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' }).stdout;
}

describe('DANFE da NF-e em PDF', () => {
  it('uma folha com canhoto, chave, totais, troco e a marca de homologação', async () => {
    const pdf = await danfePdf(nfe(2));
    expect(Buffer.from(pdf.slice(0, 5)).toString()).toBe('%PDF-');
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(1);
    if (!temPdftotext) return;
    const t = texto(pdf);
    expect(t).toContain('DANFE');
    expect(t).toContain('RECEBEMOS DE Lanchonete Teste Ltda');
    expect(t).toContain('FOLHA 1/1');
    expect(t).toContain('SEM VALOR FISCAL');
    expect(t).toContain('TROCO');
    expect(t).toMatch(/12\.345\.678\/0001-95/);
    expect(t).toContain('Item 1');
  });

  it('muitos itens quebram em folhas com o cabeçalho repetido', async () => {
    const pdf = await danfePdf(nfe(80), { cancelada: true });
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBeGreaterThan(1);
    if (!temPdftotext) return;
    const t = texto(pdf);
    expect(t).toContain(`FOLHA 2/${doc.getPageCount()}`);
    expect(t).toContain('CANCELADA');
    expect(t).toContain('Item 79');
  });

  it('recusa o XML que não é de NF-e', async () => {
    const nfce = notaAssinada(nota(compose()), cert, QR).xml;
    await expect(danfePdf(nfce)).rejects.toThrow(DanfeInvalido);
  });
});

describe('Code 128 da chave de acesso', () => {
  it('chave só de números no conjunto C (conferido com o python-barcode)', () => {
    expect(code128('35261212345678000195550020000000011123456788')).toBe(
      '1101001110010001000110111001001101011001110010110011100100010110001110001011011000010100110110011001100110110010111101000111010001101101100110011001001110110110011001101100110011011001100110011011001100010010011101101110101110110001000010110011110010010100110111001100011101011',
    );
  });

  it('chave com letras (CNPJ novo) no conjunto B, com início, controle e parada', () => {
    const m = code128('35261212ABC34501DE35550020000000011123456788');
    // Início B, 44 caracteres, controle e parada: 46 símbolos de 11 módulos mais os 13 do fim.
    expect(m.length).toBe(46 * 11 + 13);
    expect(m.startsWith('11010010000')).toBe(true);
    expect(m.endsWith('1100011101011')).toBe(true);
  });
});
