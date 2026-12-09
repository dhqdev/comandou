import { degrees, PDFDocument, type PDFFont, type PDFPage, rgb, StandardFonts } from 'pdf-lib';
import { formatDocument } from '@comandou/shared';
import { pdfSafe } from '../../platform/contracts/contract-pdf';
import { code128Widths } from './code128';
import { type DanfeDados, type DanfeEndereco, type DanfeItem, lerDanfe } from './danfe-dados';

/**
 * DANFE da NF-e em PDF, retrato A4, no leiaute do Manual de Orientação do Contribuinte (Anexo
 * II): canhoto, identificação do emitente com o código de barras da chave, destinatário, fatura,
 * cálculo do imposto, transportador, produtos (continuando nas folhas seguintes) e dados
 * adicionais. Tudo sai do XML (`lerDanfe`): serve para a nota do emissor do Comandou e para a
 * nota recebida de fornecedor. Fontes padrão do PDF (Helvetica, WinAnsi), sem embutir fonte.
 */

export interface DanfeOpcoes {
  /** A nota foi cancelada: tarja "CANCELADA" em todas as folhas. */
  cancelada?: boolean;
  /** Hora do rodapé (os testes fixam). */
  geradoEm?: Date;
}

const W = 595.28;
const H = 841.89;
const M = 14;
const CW = W - 2 * M;
const ROW = 21;
const TITLE = 9;
const LABEL = 5.2;
const VALUE = 7.5;
const TABLE = 6;
const LINE_H = 7;
const BOTTOM = H - M - 10;

const INK = rgb(0, 0, 0);
const MUTED = rgb(0.25, 0.25, 0.25);
const STAMP = rgb(0.85, 0.85, 0.85);
const CANCEL = rgb(0.9, 0.55, 0.55);

interface Fonts {
  r: PDFFont;
  b: PDFFont;
}

// ----------------------------------------------------------------------------------- formatos

const safe = (s: string) =>
  pdfSafe(
    String(s ?? '')
      .replace(/\s+/g, ' ')
      .trim(),
  );
const num = (v: string, min: number, max: number) => {
  if (v === '' || v === undefined || v === null) return '';
  const n = Number(v);
  if (!Number.isFinite(n)) return v;
  return n.toLocaleString('pt-BR', { minimumFractionDigits: min, maximumFractionDigits: max });
};
export const dinheiro = (v: string) => num(v || '0', 2, 2);
const dinheiroOuVazio = (v: string) => (v ? num(v, 2, 2) : '');
const data = (dh: string) =>
  dh.length >= 10 ? `${dh.slice(8, 10)}/${dh.slice(5, 7)}/${dh.slice(0, 4)}` : '';
const hora = (dh: string) => (dh.length >= 19 ? dh.slice(11, 19) : '');
const cep = (v: string) => (/^\d{8}$/.test(v) ? `${v.slice(0, 5)}-${v.slice(5)}` : v);
const fone = (v: string) => {
  const d = v.replace(/\D/g, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return v;
};
/** 000.000.001 */
export const numeroNota = (n: string) =>
  n.padStart(9, '0').replace(/(\d{3})(\d{3})(\d{3})/, '$1.$2.$3');
/** Chave em grupos de 4. */
export const chaveEmGrupos = (k: string) => k.replace(/(.{4})(?=.)/g, '$1 ');

const MODALIDADE_FRETE: Record<string, string> = {
  '0': '0-Por conta do Remetente',
  '1': '1-Por conta do Destinatário',
  '2': '2-Por conta de Terceiros',
  '3': '3-Próprio por conta do Remetente',
  '4': '4-Próprio por conta do Destinatário',
  '9': '9-Sem Ocorrência de Transporte',
};

// ----------------------------------------------------------------------------------- desenho

class Folha {
  constructor(
    readonly page: PDFPage,
    readonly f: Fonts,
  ) {}

  /** Texto com o topo da linha em `top` (medido do alto da página). */
  text(s: string, x: number, top: number, size: number, bold = false, color = INK) {
    const t = safe(s);
    if (!t) return;
    this.page.drawText(t, {
      x,
      y: H - top - size,
      size,
      font: bold ? this.f.b : this.f.r,
      color,
    });
  }

  width(s: string, size: number, bold = false) {
    return (bold ? this.f.b : this.f.r).widthOfTextAtSize(safe(s), size);
  }

  /** Corta com reticências para caber na largura. */
  fit(s: string, size: number, maxW: number, bold = false) {
    let t = safe(s);
    if (this.width(t, size, bold) <= maxW) return t;
    while (t.length > 1 && this.width(`${t}…`, size, bold) > maxW) t = t.slice(0, -1);
    return `${t}…`;
  }

  /** Quebra em linhas que cabem na largura (palavra grande demais é cortada). */
  wrap(s: string, size: number, maxW: number, bold = false): string[] {
    const out: string[] = [];
    let cur = '';
    for (const word of safe(s).split(' ')) {
      if (!word) continue;
      const next = cur ? `${cur} ${word}` : word;
      if (this.width(next, size, bold) <= maxW) {
        cur = next;
        continue;
      }
      if (cur) out.push(cur);
      let w = word;
      while (this.width(w, size, bold) > maxW) {
        let cut = w.length - 1;
        while (cut > 1 && this.width(w.slice(0, cut), size, bold) > maxW) cut--;
        out.push(w.slice(0, cut));
        w = w.slice(cut);
      }
      cur = w;
    }
    if (cur) out.push(cur);
    return out;
  }

  rect(x: number, top: number, w: number, h: number, fill?: ReturnType<typeof rgb>) {
    this.page.drawRectangle({
      x,
      y: H - top - h,
      width: w,
      height: h,
      borderColor: INK,
      borderWidth: 0.5,
      ...(fill ? { color: fill } : {}),
    });
  }

  line(x1: number, top1: number, x2: number, top2: number, dashed = false) {
    this.page.drawLine({
      start: { x: x1, y: H - top1 },
      end: { x: x2, y: H - top2 },
      thickness: 0.5,
      color: INK,
      ...(dashed ? { dashArray: [3, 2] } : {}),
    });
  }

  /** Caixa de campo: rótulo pequeno em cima e o valor embaixo. */
  field(
    x: number,
    top: number,
    w: number,
    label: string,
    value: string,
    o: { h?: number; align?: 'left' | 'right' | 'center'; bold?: boolean; size?: number } = {},
  ) {
    const h = o.h ?? ROW;
    const size = o.size ?? VALUE;
    this.rect(x, top, w, h);
    this.text(this.fit(label, LABEL, w - 3), x + 1.5, top + 1.5, LABEL, false, MUTED);
    const v = this.fit(value, size, w - 4, o.bold);
    const vw = this.width(v, size, o.bold);
    const vx =
      o.align === 'right' ? x + w - 2 - vw : o.align === 'center' ? x + (w - vw) / 2 : x + 2;
    this.text(v, vx, top + h - size - 3, size, o.bold);
  }

  /** Título da seção (DESTINATÁRIO / REMETENTE…). Devolve a altura usada. */
  title(top: number, s: string) {
    this.text(s, M, top + 1.5, 6, true);
    return TITLE;
  }

  centered(s: string, x: number, top: number, w: number, size: number, bold = false) {
    const t = this.fit(s, size, w - 2, bold);
    this.text(t, x + (w - this.width(t, size, bold)) / 2, top, size, bold);
  }

  stamp(s: string, color: ReturnType<typeof rgb>) {
    const size = 58;
    const tw = this.f.b.widthOfTextAtSize(s, size);
    const angle = Math.atan2(H, W);
    this.page.drawText(s, {
      x: W / 2 - (Math.cos(angle) * tw) / 2,
      y: H / 2 - (Math.sin(angle) * tw) / 2,
      size,
      font: this.f.b,
      color,
      rotate: degrees((angle * 180) / Math.PI),
      opacity: 0.55,
    });
  }

  barcode(text: string, x: number, top: number, w: number, h: number) {
    const widths = code128Widths(text);
    const modules = widths.reduce((a, b) => a + b, 0) + 20;
    const mw = Math.min(1.2, w / modules);
    let cx = x + (w - (modules - 20) * mw) / 2;
    widths.forEach((n, i) => {
      if (i % 2 === 0)
        this.page.drawRectangle({ x: cx, y: H - top - h, width: n * mw, height: h, color: INK });
      cx += n * mw;
    });
  }
}

// ----------------------------------------------------------------------------------- blocos

const linhaEndereco = (e: DanfeEndereco) =>
  [[e.logradouro, e.numero].filter(Boolean).join(', '), e.complemento].filter(Boolean).join(' - ');

function canhoto(p: Folha, d: DanfeDados, top: number) {
  const right = 112;
  const h = 48;
  const w = CW - right;
  p.rect(M, top, w, 24);
  const txt =
    `RECEBEMOS DE ${d.emitente.nome} OS PRODUTOS E/OU SERVIÇOS CONSTANTES DA NOTA FISCAL ` +
    `ELETRÔNICA INDICADA AO LADO. EMISSÃO: ${data(d.dataEmissao)} - DEST./REM.: ` +
    `${d.destinatario?.nome ?? ''} - VALOR TOTAL: R$ ${dinheiro(d.totais.nota)}`;
  p.wrap(txt, 6, w - 6)
    .slice(0, 3)
    .forEach((l, i) => p.text(l, M + 3, top + 2.5 + i * 7, 6));
  p.field(M, top + 24, 120, 'DATA DE RECEBIMENTO', '', { h: 24 });
  p.field(M + 120, top + 24, w - 120, 'IDENTIFICAÇÃO E ASSINATURA DO RECEBEDOR', '', { h: 24 });
  p.rect(M + w, top, right, h);
  p.centered('NF-e', M + w, top + 6, right, 11, true);
  p.centered(`Nº ${numeroNota(d.numero)}`, M + w, top + 22, right, 8, true);
  p.centered(`Série ${d.serie}`, M + w, top + 33, right, 8, true);
  p.line(M, top + h + 5, M + CW, top + h + 5, true);
  return h + 10;
}

function cabecalho(p: Folha, d: DanfeDados, top: number, folha: number, folhas: number) {
  const h = 100;
  const left = 232;
  const mid = 108;
  const right = CW - left - mid;
  // Emitente.
  p.rect(M, top, left, h);
  p.text('IDENTIFICAÇÃO DO EMITENTE', M + 1.5, top + 1.5, LABEL, false, MUTED);
  let y = top + 12;
  for (const l of p.wrap(d.emitente.nome, 9, left - 8, true).slice(0, 3)) {
    p.centered(l, M, y, left, 9, true);
    y += 11;
  }
  const e = d.emitente.endereco;
  const linhas = [
    linhaEndereco(e),
    [e.bairro, e.cep && `CEP ${cep(e.cep)}`].filter(Boolean).join(' - '),
    [e.municipio, e.uf].filter(Boolean).join(' - '),
    e.fone ? `Fone: ${fone(e.fone)}` : '',
  ].filter(Boolean);
  y += 2;
  for (const l of linhas.flatMap((x) => p.wrap(x, 6.5, left - 8)).slice(0, 6)) {
    p.centered(l, M, y, left, 6.5);
    y += 8;
  }
  // DANFE.
  const mx = M + left;
  p.rect(mx, top, mid, h);
  p.centered('DANFE', mx, top + 5, mid, 12, true);
  p.centered('Documento Auxiliar da', mx, top + 20, mid, 6.5);
  p.centered('Nota Fiscal Eletrônica', mx, top + 28, mid, 6.5);
  p.text('0 - ENTRADA', mx + 10, top + 40, 6.5);
  p.text('1 - SAÍDA', mx + 10, top + 48, 6.5);
  p.rect(mx + mid - 30, top + 39, 16, 16);
  p.centered(d.tipo, mx + mid - 30, top + 42, 16, 10, true);
  p.centered(`Nº ${numeroNota(d.numero)}`, mx, top + 62, mid, 8, true);
  p.centered(`SÉRIE ${d.serie}`, mx, top + 73, mid, 8, true);
  p.centered(`FOLHA ${folha}/${folhas}`, mx, top + 85, mid, 7);
  // Código de barras, chave e consulta.
  const rx = mx + mid;
  p.rect(rx, top, right, 40);
  if (d.chave) p.barcode(d.chave, rx + 4, top + 5, right - 8, 30);
  p.field(rx, top + 40, right, 'CHAVE DE ACESSO', chaveEmGrupos(d.chave), {
    h: 22,
    align: 'center',
    bold: true,
    size: 7.5,
  });
  p.rect(rx, top + 62, right, h - 62);
  const consulta =
    'Consulta de autenticidade no portal nacional da NF-e www.nfe.fazenda.gov.br/portal ou no site da Sefaz Autorizadora';
  p.wrap(consulta, 7, right - 10).forEach((l, i) => p.centered(l, rx, top + 68 + i * 9, right, 7));
  let t = top + h;
  // Natureza e protocolo.
  const prot = d.protocolo
    ? `${d.protocolo.numero} - ${data(d.protocolo.quando)} ${hora(d.protocolo.quando)}`
    : 'Sem protocolo de autorização';
  p.field(M, t, left + mid, 'NATUREZA DA OPERAÇÃO', d.naturezaOperacao);
  p.field(M + left + mid, t, right, 'PROTOCOLO DE AUTORIZAÇÃO DE USO', prot, {
    align: 'center',
    bold: true,
  });
  t += ROW;
  const third = CW / 3;
  p.field(M, t, third, 'INSCRIÇÃO ESTADUAL', d.emitente.ie);
  p.field(M + third, t, third, 'INSCRIÇÃO ESTADUAL DO SUBST. TRIBUT.', d.emitente.ieSt);
  p.field(M + 2 * third, t, third, 'CNPJ / CPF', formatDocument(d.emitente.documento));
  return h + 2 * ROW;
}

function destinatario(p: Folha, d: DanfeDados, top: number) {
  let t = top + p.title(top, 'DESTINATÁRIO / REMETENTE');
  const dest = d.destinatario;
  const e = dest?.endereco;
  const c3 = 72;
  p.field(M, t, CW - 130 - c3, 'NOME / RAZÃO SOCIAL', dest?.nome ?? '');
  p.field(M + CW - 130 - c3, t, 130, 'CNPJ / CPF', formatDocument(dest?.documento ?? ''), {
    align: 'center',
  });
  p.field(M + CW - c3, t, c3, 'DATA DA EMISSÃO', data(d.dataEmissao), { align: 'center' });
  t += ROW;
  p.field(M, t, CW - 150 - 60 - c3, 'ENDEREÇO', e ? linhaEndereco(e) : '');
  p.field(M + CW - 210 - c3, t, 150, 'BAIRRO / DISTRITO', e?.bairro ?? '');
  p.field(M + CW - 60 - c3, t, 60, 'CEP', cep(e?.cep ?? ''), { align: 'center' });
  p.field(M + CW - c3, t, c3, 'DATA DA SAÍDA/ENTRADA', data(d.dataSaida), { align: 'center' });
  t += ROW;
  const ie = 110;
  p.field(M, t, CW - 110 - 28 - ie - c3, 'MUNICÍPIO', e?.municipio ?? '');
  p.field(M + CW - 248 - c3, t, 110, 'FONE / FAX', fone(e?.fone ?? ''));
  p.field(M + CW - 138 - c3, t, 28, 'UF', e?.uf ?? '', { align: 'center' });
  p.field(M + CW - ie - c3, t, ie, 'INSCRIÇÃO ESTADUAL', dest?.ie ?? '');
  p.field(M + CW - c3, t, c3, 'HORA DA SAÍDA/ENTRADA', hora(d.dataSaida), { align: 'center' });
  return TITLE + 3 * ROW;
}

function fatura(p: Folha, d: DanfeDados, top: number) {
  if (!d.duplicatas.length && !d.fatura) return 0;
  const t0 = top + p.title(top, 'FATURA / DUPLICATAS');
  const per = 7;
  const w = CW / per;
  const linhas = Math.max(1, Math.ceil(d.duplicatas.length / per));
  if (!d.duplicatas.length && d.fatura) {
    const f = d.fatura;
    p.field(
      M,
      t0,
      CW,
      'FATURA',
      `Nº ${f.numero} - Valor original R$ ${dinheiro(f.original)} - Desconto R$ ${dinheiro(f.desconto)} - Valor líquido R$ ${dinheiro(f.liquido)}`,
    );
    return TITLE + ROW;
  }
  d.duplicatas.forEach((dup, i) => {
    const x = M + (i % per) * w;
    const t = t0 + Math.floor(i / per) * 28;
    p.rect(x, t, w, 28);
    p.text(p.fit(`Nº ${dup.numero}`, 6, w - 4), x + 2, t + 2, 6);
    p.text(`Venc. ${data(dup.vencimento)}`, x + 2, t + 10, 6);
    p.text(`R$ ${dinheiro(dup.valor)}`, x + 2, t + 18, 6.5, true);
  });
  return TITLE + linhas * 28;
}

function impostos(p: Folha, d: DanfeDados, top: number) {
  let t = top + p.title(top, 'CÁLCULO DO IMPOSTO');
  const w = CW / 6;
  const tt = d.totais;
  const r1: [string, string][] = [
    ['BASE DE CÁLCULO DO ICMS', tt.baseIcms],
    ['VALOR DO ICMS', tt.valorIcms],
    ['BASE DE CÁLC. ICMS S.T.', tt.baseIcmsSt],
    ['VALOR DO ICMS SUBST.', tt.valorIcmsSt],
    ['V. APROX. DOS TRIBUTOS', tt.tributos],
    ['VALOR TOTAL DOS PRODUTOS', tt.produtos],
  ];
  const r2: [string, string][] = [
    ['VALOR DO FRETE', tt.frete],
    ['VALOR DO SEGURO', tt.seguro],
    ['DESCONTO', tt.desconto],
    ['OUTRAS DESPESAS', tt.outras],
    ['VALOR TOTAL DO IPI', tt.ipi],
    ['VALOR TOTAL DA NOTA', tt.nota],
  ];
  r1.forEach(([l, v], i) => p.field(M + i * w, t, w, l, dinheiro(v), { align: 'right' }));
  t += ROW;
  r2.forEach(([l, v], i) =>
    p.field(M + i * w, t, w, l, dinheiro(v), { align: 'right', bold: i === 5 }),
  );
  return TITLE + 2 * ROW;
}

function transporte(p: Folha, d: DanfeDados, top: number) {
  let t = top + p.title(top, 'TRANSPORTADOR / VOLUMES TRANSPORTADOS');
  const tr = d.transporte;
  const doc = 105;
  const uf = 26;
  p.field(M, t, CW - 130 - 60 - 60 - uf - doc, 'NOME / RAZÃO SOCIAL', tr.nome);
  let x = M + CW - 130 - 60 - 60 - uf - doc;
  p.field(x, t, 130, 'FRETE', MODALIDADE_FRETE[tr.modalidade] ?? tr.modalidade);
  x += 130;
  p.field(x, t, 60, 'CÓDIGO ANTT', tr.antt);
  x += 60;
  p.field(x, t, 60, 'PLACA DO VEÍCULO', tr.placa);
  x += 60;
  p.field(x, t, uf, 'UF', tr.placaUf, { align: 'center' });
  x += uf;
  p.field(x, t, doc, 'CNPJ / CPF', formatDocument(tr.documento));
  t += ROW;
  p.field(M, t, CW - 190 - uf - doc, 'ENDEREÇO', tr.endereco);
  p.field(M + CW - 190 - uf - doc, t, 190, 'MUNICÍPIO', tr.municipio);
  p.field(M + CW - uf - doc, t, uf, 'UF', tr.uf, { align: 'center' });
  p.field(M + CW - doc, t, doc, 'INSCRIÇÃO ESTADUAL', tr.ie);
  t += ROW;
  const v = tr.volumes;
  const w = CW / 6;
  const cols: [string, string, 'left' | 'right'][] = [
    ['QUANTIDADE', v.quantidade, 'right'],
    ['ESPÉCIE', v.especie, 'left'],
    ['MARCA', v.marca, 'left'],
    ['NUMERAÇÃO', v.numeracao, 'left'],
    ['PESO BRUTO', num(v.pesoBruto, 3, 3), 'right'],
    ['PESO LÍQUIDO', num(v.pesoLiquido, 3, 3), 'right'],
  ];
  cols.forEach(([l, val, align], i) => p.field(M + i * w, t, w, l, val, { align }));
  return TITLE + 3 * ROW;
}

// Colunas dos produtos: largura, rótulo (linhas), valor e alinhamento.
type Col = { w: number; label: string[]; get: (i: DanfeItem) => string; align: 'l' | 'r' | 'c' };
const FIXED: Col[] = [
  { w: 42, label: ['CÓDIGO'], get: (i) => i.codigo, align: 'l' },
  { w: 0, label: ['DESCRIÇÃO DO PRODUTO / SERVIÇO'], get: (i) => i.descricao, align: 'l' },
  { w: 36, label: ['NCM/SH'], get: (i) => i.ncm, align: 'c' },
  { w: 22, label: ['O/CST', 'CSOSN'], get: (i) => i.cst, align: 'c' },
  { w: 22, label: ['CFOP'], get: (i) => i.cfop, align: 'c' },
  { w: 20, label: ['UN'], get: (i) => i.unidade, align: 'c' },
  { w: 36, label: ['QUANT.'], get: (i) => num(i.quantidade, 2, 4), align: 'r' },
  { w: 40, label: ['VALOR', 'UNIT.'], get: (i) => num(i.valorUnitario, 2, 4), align: 'r' },
  { w: 42, label: ['VALOR', 'TOTAL'], get: (i) => dinheiro(i.valorTotal), align: 'r' },
  { w: 38, label: ['B.CÁLC.', 'ICMS'], get: (i) => dinheiroOuVazio(i.baseIcms), align: 'r' },
  { w: 34, label: ['VALOR', 'ICMS'], get: (i) => dinheiroOuVazio(i.valorIcms), align: 'r' },
  { w: 30, label: ['VALOR', 'IPI'], get: (i) => dinheiroOuVazio(i.valorIpi), align: 'r' },
  { w: 22, label: ['ALÍQ.', 'ICMS'], get: (i) => dinheiroOuVazio(i.aliquotaIcms), align: 'r' },
  { w: 22, label: ['ALÍQ.', 'IPI'], get: (i) => dinheiroOuVazio(i.aliquotaIpi), align: 'r' },
];
const COLS: Col[] = FIXED.map((c) =>
  c.w ? c : { ...c, w: CW - FIXED.reduce((s, x) => s + x.w, 0) },
);
const HEAD = 16;

interface Linha {
  item: DanfeItem;
  codigo: string[];
  descricao: string[];
  info: string[];
  h: number;
}

function medirItens(p: Folha, itens: DanfeItem[]): Linha[] {
  return itens.map((item) => {
    const codigo = p.wrap(item.codigo, TABLE, COLS[0]!.w - 4);
    const descricao = p.wrap(item.descricao, TABLE, COLS[1]!.w - 4);
    const info = item.info ? p.wrap(item.info, 5.5, COLS[1]!.w - 4) : [];
    const n = Math.max(codigo.length, descricao.length + info.length, 1);
    return { item, codigo, descricao, info, h: n * LINE_H + 3 };
  });
}

function cabecalhoProdutos(p: Folha, top: number) {
  const t = top + p.title(top, 'DADOS DOS PRODUTOS / SERVIÇOS');
  let x = M;
  for (const c of COLS) {
    p.rect(x, t, c.w, HEAD);
    c.label.forEach((l, i) =>
      p.centered(l, x, t + (c.label.length === 1 ? 5.5 : 2.5 + i * 6), c.w, 5),
    );
    x += c.w;
  }
  return TITLE + HEAD;
}

function linhasProdutos(p: Folha, linhas: Linha[], top: number, fim: number) {
  let t = top;
  for (const l of linhas) {
    let x = M;
    COLS.forEach((c, k) => {
      if (k === 0) l.codigo.forEach((s, i) => p.text(s, x + 2, t + 2 + i * LINE_H, TABLE));
      else if (k === 1) {
        l.descricao.forEach((s, i) => p.text(s, x + 2, t + 2 + i * LINE_H, TABLE));
        l.info.forEach((s, i) =>
          p.text(s, x + 2, t + 2 + (l.descricao.length + i) * LINE_H, 5.5, false, MUTED),
        );
      } else {
        const v = p.fit(c.get(l.item), TABLE, c.w - 3);
        const vw = p.width(v, TABLE);
        const vx =
          c.align === 'r' ? x + c.w - 2 - vw : c.align === 'c' ? x + (c.w - vw) / 2 : x + 2;
        p.text(v, vx, t + 2, TABLE);
      }
      x += c.w;
    });
    t += l.h;
    p.line(M, t, M + CW, t);
  }
  // Moldura e colunas até o fim da área da folha.
  let x = M;
  for (const c of COLS) {
    p.line(x, top, x, fim);
    x += c.w;
  }
  p.line(M + CW, top, M + CW, fim);
  p.line(M, fim, M + CW, fim);
}

function dadosAdicionais(p: Folha, d: DanfeDados, linhas: string[], top: number, h: number) {
  p.title(top, 'DADOS ADICIONAIS');
  const t = top + TITLE;
  const right = 170;
  p.rect(M, t, CW - right, h);
  p.text('INFORMAÇÕES COMPLEMENTARES', M + 1.5, t + 1.5, LABEL, false, MUTED);
  linhas.forEach((l, i) => p.text(l, M + 2, t + 9 + i * LINE_H, TABLE));
  p.rect(M + CW - right, t, right, h);
  p.text('RESERVADO AO FISCO', M + CW - right + 1.5, t + 1.5, LABEL, false, MUTED);
  p.wrap(d.infoFisco, TABLE, right - 4)
    .slice(0, Math.floor((h - 10) / LINE_H))
    .forEach((l, i) => p.text(l, M + CW - right + 2, t + 9 + i * LINE_H, TABLE));
}

/** Textos dos dados adicionais: homologação, contingência e as informações da nota. */
function textoAdicional(d: DanfeDados): string[] {
  const out: string[] = [];
  if (d.ambiente === '2') out.push('NF-E EMITIDA EM AMBIENTE DE HOMOLOGAÇÃO - SEM VALOR FISCAL.');
  if (d.contingencia)
    out.push(
      `DANFE EM CONTINGÊNCIA (${d.tipoEmissao === '7' ? 'SVC-RS' : d.tipoEmissao === '6' ? 'SVC-AN' : `tpEmis ${d.tipoEmissao}`}) desde ${data(d.contingencia.quando)} ${hora(d.contingencia.quando)}: ${d.contingencia.motivo}.`,
    );
  if (d.infoComplementar) out.push(d.infoComplementar);
  return out;
}

function rodape(p: Folha, quando: Date) {
  const s = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(quando);
  p.text(`DANFE gerado pelo Comandou em ${s}`, M, H - M - 5, 5, false, MUTED);
}

// ----------------------------------------------------------------------------------- montagem

/** DANFE em PDF a partir dos dados já lidos. */
export async function danfePdf(d: DanfeDados, o: DanfeOpcoes = {}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`DANFE NF-e ${numeroNota(d.numero)} série ${d.serie}`);
  pdf.setProducer('Comandou');
  pdf.setCreator('Comandou');
  const fonts: Fonts = {
    r: await pdf.embedFont(StandardFonts.Helvetica),
    b: await pdf.embedFont(StandardFonts.HelveticaBold),
  };
  const quando = o.geradoEm ?? new Date();

  // Primeira passada: quanto cabe em cada folha.
  const medida = new Folha(pdf.addPage([W, H]), fonts);
  pdf.removePage(0);
  const linhas = medirItens(medida, d.itens);
  const infoLinhas = textoAdicional(d).flatMap((s) => medida.wrap(s, TABLE, CW - 170 - 4));
  const maxInfo = Math.floor((210 - 10) / LINE_H);
  const info =
    infoLinhas.length > maxInfo
      ? [...infoLinhas.slice(0, maxInfo - 1), `${infoLinhas[maxInfo - 1]} (continua no XML)`]
      : infoLinhas;
  const infoH = Math.max(62, Math.min(210, info.length * LINE_H + 12));
  const topoPrimeira =
    M +
    48 +
    10 +
    142 +
    (TITLE + 3 * ROW) +
    (d.duplicatas.length
      ? TITLE + Math.ceil(d.duplicatas.length / 7) * 28
      : d.fatura
        ? TITLE + ROW
        : 0) +
    (TITLE + 2 * ROW) +
    (TITLE + 3 * ROW) +
    TITLE +
    HEAD;
  const fimPrimeira = BOTTOM - TITLE - infoH - 2;
  const topoOutras = M + 142 + TITLE + HEAD;
  const fimOutras = BOTTOM;
  const folhas: Linha[][] = [[]];
  let livre = fimPrimeira - topoPrimeira;
  for (const l of linhas) {
    if (l.h > livre && folhas[folhas.length - 1]!.length) {
      folhas.push([]);
      livre = fimOutras - topoOutras;
    }
    folhas[folhas.length - 1]!.push(l);
    livre -= l.h;
  }

  folhas.forEach((itens, k) => {
    const p = new Folha(pdf.addPage([W, H]), fonts);
    // Tarjas primeiro: ficam atrás do texto.
    if (d.ambiente === '2') p.stamp('SEM VALOR FISCAL', STAMP);
    if (o.cancelada) p.stamp('CANCELADA', CANCEL);
    let t = M;
    if (k === 0) {
      t += canhoto(p, d, t);
      t += cabecalho(p, d, t, 1, folhas.length);
      t += destinatario(p, d, t);
      t += fatura(p, d, t);
      t += impostos(p, d, t);
      t += transporte(p, d, t);
      t += cabecalhoProdutos(p, t);
      linhasProdutos(p, itens, t, fimPrimeira);
      dadosAdicionais(p, d, info, fimPrimeira + 2, infoH);
    } else {
      t += cabecalho(p, d, t, k + 1, folhas.length);
      t += cabecalhoProdutos(p, t);
      linhasProdutos(p, itens, t, fimOutras);
    }
    rodape(p, quando);
  });
  return pdf.save();
}

/** Do XML (nfeProc ou NFe) direto para o PDF. */
export function danfeDoXml(xml: string, o: DanfeOpcoes = {}): Promise<Uint8Array> {
  return danfePdf(lerDanfe(xml), o);
}
