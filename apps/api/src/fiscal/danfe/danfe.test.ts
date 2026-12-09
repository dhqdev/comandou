import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { pfxDeTeste } from '../../../test/emissor-apoio';
import { compose, item, nota, QR, rule } from '../../../test/emissor-notas';
import { abrirPfx } from '../emissor/assinatura';
import { notaAssinada, nfeProc } from '../emissor/nfe';
import { CODE128_PATTERNS, code128Values, code128Widths } from './code128';
import { DanfeXmlInvalido, lerDanfe } from './danfe-dados';
import { chaveEmGrupos, danfeDoXml, numeroNota } from './danfe-pdf';

const cert = abrirPfx(pfxDeTeste(), 'senha-teste');
const pdftotext = spawnSync('pdftotext', ['-v'], { stdio: 'ignore' }).status === 0;

const recipient = {
  name: 'Maria da Silva',
  cpf: '52998224725',
  street: 'Rua B',
  number: '20',
  district: 'Centro',
  city: 'São Paulo',
  state: 'SP',
  cep: '01002000',
};

const protocolo = (chave: string, digVal: string) =>
  `<protNFe versao="4.00"><infProt><tpAmb>2</tpAmb><verAplic>SP_NFE_PL_009_V4</verAplic><chNFe>${chave}</chNFe><dhRecbto>2026-12-08T12:30:02-03:00</dhRecbto><nProt>135260000000777</nProt><digVal>${digVal}</digVal><cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo></infProt></protNFe>`;

/** NF-e autorizada (nfeProc) com `n` itens. */
function nfeAutorizada(n = 1, info: string | null = null) {
  const items = Array.from({ length: n }, (_, i) =>
    item(rule(), {
      name: i === 0 ? 'X-Burguer da casa com bacon e queijo' : `Item ${i + 1}`,
      productId: `p${i}`,
    }),
  );
  const payload = compose({
    kind: 'nfe',
    items,
    recipient,
    settings: {
      defaultCfop: '5102',
      defaultCode: '102',
      defaultNcm: null,
      nature: 'VENDA DE MERCADORIA',
      additionalInfo: info,
      strictRules: true,
    },
  });
  const n55 = notaAssinada(
    nota(payload, { modelo: '55', destCMun: '3550308', numero: 42 }),
    cert,
    QR,
  );
  return { chave: n55.chave, xml: nfeProc(n55.xml, protocolo(n55.chave, n55.digest)) };
}

async function texto(pdf: Uint8Array): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'danfe-'));
  try {
    writeFileSync(join(dir, 'd.pdf'), pdf);
    const r = spawnSync('pdftotext', ['-layout', join(dir, 'd.pdf'), '-'], { encoding: 'utf8' });
    return r.stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('Code 128 da chave de acesso', () => {
  it('cada símbolo tem 11 módulos (a parada, 13)', () => {
    expect(CODE128_PATTERNS).toHaveLength(107);
    CODE128_PATTERNS.forEach((p, i) =>
      expect([...p].reduce((a, b) => a + Number(b), 0)).toBe(i === 106 ? 13 : 11),
    );
  });

  it('chave só de números sai inteira no conjunto C, com a conferência', () => {
    expect(code128Values('1234')).toEqual([105, 12, 34, (105 + 12 + 34 * 2) % 103, 106]);
    const chave = '35261212345678000195550020000000421123456780';
    const v = code128Values(chave);
    expect(v[0]).toBe(105);
    expect(v).toHaveLength(22 + 3);
    expect(code128Widths(chave).reduce((a, b) => a + b, 0)).toBe(24 * 11 + 13);
  });

  it('chave com o CNPJ de letras: letras no B, trechos de números no C', () => {
    const v = code128Values('12AB345678');
    // Início B, "1", "2", "A", "B", troca para C, "34", "56", "78".
    expect(v.slice(0, 9)).toEqual([104, 17, 18, 33, 34, 99, 34, 56, 78]);
    const check = v.slice(0, 9).reduce((s, x, k) => s + x * (k === 0 ? 1 : k), 0) % 103;
    expect(v.slice(9)).toEqual([check, 106]);
    // Número ímpar de dígitos: o primeiro vai no B.
    expect(code128Values('A12345').slice(0, 5)).toEqual([104, 33, 17, 99, 23]);
  });
});

describe('DANFE da NF-e', () => {
  it('lê do XML autorizado o que o DANFE mostra', () => {
    const { chave, xml } = nfeAutorizada(2, 'Pedido 123 do salão');
    const d = lerDanfe(xml);
    expect(d).toMatchObject({
      chave,
      modelo: '55',
      numero: '42',
      serie: '2',
      tipo: '1',
      ambiente: '2',
      naturezaOperacao: 'VENDA DE MERCADORIA',
      protocolo: { numero: '135260000000777', quando: '2026-12-08T12:30:02-03:00' },
    });
    expect(d.emitente).toMatchObject({ documento: '12345678000195', ie: '123456789012' });
    expect(d.destinatario?.documento).toBe('52998224725');
    expect(d.destinatario?.endereco.cep).toBe('01002000');
    expect(d.itens).toHaveLength(2);
    expect(d.itens[0]).toMatchObject({
      descricao: 'X-Burguer da casa com bacon e queijo',
      cfop: '5102',
    });
    expect(d.itens[0]!.cst).toBe('0102');
    expect(d.infoComplementar).toContain('Pedido 123 do salão');
    expect(d.totais.nota).toBe(d.totais.produtos);
  });

  it('formatos: número com pontos e chave em grupos de 4', () => {
    expect(numeroNota('42')).toBe('000.000.042');
    expect(chaveEmGrupos('35261212345678000195')).toBe('3526 1212 3456 7800 0195');
  });

  it('gera o PDF de uma folha e, com muitos itens, continua nas folhas seguintes', async () => {
    const um = await danfeDoXml(nfeAutorizada(1).xml);
    expect(Buffer.from(um.slice(0, 5)).toString()).toBe('%PDF-');
    expect((await PDFDocument.load(um)).getPageCount()).toBe(1);
    const muitos = await danfeDoXml(nfeAutorizada(80).xml);
    expect((await PDFDocument.load(muitos)).getPageCount()).toBeGreaterThan(1);
    // Nota cancelada: a tarja entra em cada folha (o mesmo PDF, com mais desenho).
    const geradoEm = new Date('2026-12-09T12:00:00Z');
    const xml = nfeAutorizada(1).xml;
    const normal = await danfeDoXml(xml, { geradoEm });
    const cancelada = await danfeDoXml(xml, { geradoEm, cancelada: true });
    expect(cancelada.length).toBeGreaterThan(normal.length);
  });

  it.runIf(pdftotext)('o texto do PDF traz chave, emitente, destinatário e protocolo', async () => {
    const { chave, xml } = nfeAutorizada(80, 'Pedido 123 do salão');
    const t = await texto(await danfeDoXml(xml));
    expect(t).toContain(chaveEmGrupos(chave));
    expect(t).toContain('DANFE');
    expect(t).toContain('Nº 000.000.042');
    expect(t).toContain('Lanchonete Teste Ltda');
    // Em homologação o nome do destinatário é o texto que a SEFAZ exige.
    expect(t).toContain('NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO');
    expect(t).toContain('529.982.247-25');
    expect(t).toContain('135260000000777');
    expect(t).toContain('X-Burguer da casa com bacon e queijo');
    expect(t).toContain('Pedido 123 do salão');
    expect(t).toContain('SEM VALOR FISCAL');
    expect(t).toMatch(/FOLHA 1\/\d/);
    expect(t).toContain('Item 80');
  });

  it('NFC-e e arquivo que não é nota são recusados', async () => {
    const payload = compose();
    const nfce = notaAssinada(nota(payload), cert, QR);
    expect(() => lerDanfe(nfce.xml)).toThrow(DanfeXmlInvalido);
    expect(() => lerDanfe('<html/>')).toThrow(DanfeXmlInvalido);
    expect(() => lerDanfe('não é xml')).toThrow(DanfeXmlInvalido);
  });
});
