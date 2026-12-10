import { PDFDocument, type PDFFont, type PDFPage, degrees, rgb, StandardFonts } from 'pdf-lib';
import { formatDocument } from '@comandou/shared';
import { pdfSafe } from '../../platform/contracts/contract-pdf';
import { code128 } from './code128';
import { elements, findAll, findEl, parseXml, textIn, textOf, type XmlEl } from './xml';

/**
 * DANFE da NF-e (modelo 55) em PDF, a partir do XML autorizado (nfeProc) guardado pelo emissor
 * do Comandou. Segue o leiaute do Manual de Orientação do Contribuinte (anexo do DANFE), retrato
 * em A4: canhoto, emitente, quadro DANFE com número e folha, código de barras da chave, natureza
 * e protocolo, destinatário, pagamento, cálculo do imposto (com o IBS/CBS da reforma),
 * transportador, produtos (com quebra de página e o cabeçalho repetido) e dados adicionais.
 * Homologação sai com a marca "SEM VALOR FISCAL"; nota cancelada, com "CANCELADA".
 * Fontes padrão do PDF (Helvetica, WinAnsi): cobre o português sem embutir fonte.
 */

export interface DanfeOpcoes {
  /** A nota foi cancelada (o PDF sai com a marca). */
  cancelada?: boolean;
}

/** Erro de leitura: o XML não é de uma NF-e. */
export class DanfeInvalido extends Error {}

const A4: [number, number] = [595.28, 841.89];
const M = 18;
const W = A4[0] - M * 2;
const INK = rgb(0, 0, 0);
const GRAY = rgb(0.45, 0.45, 0.45);
const MARK = rgb(0.85, 0.85, 0.85);
const RED = rgb(0.8, 0.2, 0.2);
const LABEL = 5.5;
const VALUE = 8;
const ITEM = 6.5;

interface Fontes {
  r: PDFFont;
  b: PDFFont;
}

interface Item {
  codigo: string;
  descricao: string;
  ncm: string;
  cst: string;
  cfop: string;
  un: string;
  qtd: string;
  unit: string;
  total: string;
  bc: string;
  icms: string;
  ipi: string;
  aliq: string;
}

// ------------------------------------------------------------------------------------- formatos

const NUM2 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (v: string, min = 2, max = 2) =>
  v === ''
    ? ''
    : new Intl.NumberFormat('pt-BR', {
        minimumFractionDigits: min,
        maximumFractionDigits: max,
      }).format(Number(v));
const money = (v: string) => (v === '' ? '0,00' : NUM2.format(Number(v)));
const data = (dh: string) => (dh ? `${dh.slice(8, 10)}/${dh.slice(5, 7)}/${dh.slice(0, 4)}` : '');
const hora = (dh: string) => dh.slice(11, 19);
const cep = (v: string) => v.replace(/^(\d{5})(\d{3})$/, '$1-$2');
const fone = (v: string) =>
  v.replace(/^(\d{2})(\d{4,5})(\d{4})$/, '($1) $2-$3').replace(/^(\d{4,5})(\d{4})$/, '$1-$2');
const doc = (v: string) =>
  v.length === 11 ? v.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') : formatDocument(v);
const numeroNota = (n: string) => n.padStart(9, '0').replace(/^(\d{3})(\d{3})(\d{3})$/, '$1.$2.$3');
const chaveFormatada = (k: string) => k.replace(/(.{4})(?=.)/g, '$1 ');

const FRETE: Record<string, string> = {
  '0': '0 - Por conta do emitente',
  '1': '1 - Por conta do destinatário',
  '2': '2 - Por conta de terceiros',
  '3': '3 - Próprio por conta do remetente',
  '4': '4 - Próprio por conta do destinatário',
  '9': '9 - Sem ocorrência de transporte',
};

const TPAG: Record<string, string> = {
  '01': 'Dinheiro',
  '02': 'Cheque',
  '03': 'Cartão de crédito',
  '04': 'Cartão de débito',
  '05': 'Crédito loja',
  '10': 'Vale alimentação',
  '11': 'Vale refeição',
  '12': 'Vale presente',
  '13': 'Vale combustível',
  '15': 'Boleto',
  '16': 'Depósito',
  '17': 'Pix',
  '18': 'Transferência',
  '19': 'Fidelidade',
  '20': 'Pix (estático)',
  '90': 'Sem pagamento',
  '99': 'Outros',
};

// ---------------------------------------------------------------------------------- desenho

/** Quebra o texto em linhas que cabem na largura. */
function linhas(texto: string, font: PDFFont, size: number, largura: number): string[] {
  const out: string[] = [];
  for (const par of pdfSafe(texto).split('\n')) {
    let atual = '';
    for (const palavra of par.split(/\s+/).filter(Boolean)) {
      const tentativa = atual ? `${atual} ${palavra}` : palavra;
      if (font.widthOfTextAtSize(tentativa, size) <= largura) {
        atual = tentativa;
        continue;
      }
      if (atual) out.push(atual);
      // Palavra maior que a largura: corta.
      let resto = palavra;
      while (font.widthOfTextAtSize(resto, size) > largura && resto.length > 1) {
        let n = resto.length - 1;
        while (n > 1 && font.widthOfTextAtSize(resto.slice(0, n), size) > largura) n--;
        out.push(resto.slice(0, n));
        resto = resto.slice(n);
      }
      atual = resto;
    }
    out.push(atual);
  }
  return out;
}

/** Corta o texto para caber numa linha (com reticências). */
function cabe(texto: string, font: PDFFont, size: number, largura: number): string {
  let t = pdfSafe(texto);
  if (font.widthOfTextAtSize(t, size) <= largura) return t;
  while (t.length > 1 && font.widthOfTextAtSize(`${t}...`, size) > largura) t = t.slice(0, -1);
  return `${t}...`;
}

class Folha {
  constructor(
    readonly page: PDFPage,
    readonly f: Fontes,
  ) {}
  /** y de cima para baixo → y do PDF. */
  private y(top: number) {
    return A4[1] - top;
  }
  rect(x: number, top: number, w: number, h: number) {
    this.page.drawRectangle({
      x,
      y: this.y(top + h),
      width: w,
      height: h,
      borderColor: INK,
      borderWidth: 0.5,
    });
  }
  text(
    t: string,
    x: number,
    top: number,
    o: { size?: number; bold?: boolean; color?: typeof INK; w?: number; align?: 'r' | 'c' } = {},
  ) {
    const size = o.size ?? VALUE;
    const font = o.bold ? this.f.b : this.f.r;
    const s = o.w ? cabe(t, font, size, o.w) : pdfSafe(t);
    const tw = font.widthOfTextAtSize(s, size);
    const dx = o.w && o.align === 'r' ? o.w - tw : o.w && o.align === 'c' ? (o.w - tw) / 2 : 0;
    this.page.drawText(s, { x: x + dx, y: this.y(top + size), size, font, color: o.color ?? INK });
  }
  /** Caixa com rótulo pequeno em cima e o valor embaixo. */
  box(
    x: number,
    top: number,
    w: number,
    h: number,
    label: string,
    value: string,
    o: { align?: 'r' | 'c'; bold?: boolean; size?: number } = {},
  ) {
    this.rect(x, top, w, h);
    this.text(label, x + 2, top + 1.5, { size: LABEL, w: w - 4 });
    if (value)
      this.text(value, x + 2, top + h - (o.size ?? VALUE) - 2.5, {
        size: o.size ?? VALUE,
        bold: o.bold,
        w: w - 4,
        align: o.align,
      });
  }
  /** Linha de caixas lado a lado, com as larguras em proporção (somam 1). */
  row(top: number, h: number, cells: [number, string, string, ('r' | 'c')?][]) {
    let x = M;
    cells.forEach(([p, label, value, align], i) => {
      const w = i === cells.length - 1 ? M + W - x : W * p;
      this.box(x, top, w, h, label, value, { align });
      x += w;
    });
  }
  title(t: string, top: number) {
    this.text(t, M, top, { size: 6.5, bold: true });
  }
}

// ---------------------------------------------------------------------------------- leitura

interface Nota {
  chave: string;
  tpAmb: string;
  ide: XmlEl;
  emit: XmlEl;
  dest: XmlEl | undefined;
  tot: XmlEl | undefined;
  ibsCbs: XmlEl | undefined;
  transp: XmlEl | undefined;
  pag: XmlEl[];
  troco: string;
  infCpl: string;
  protocolo: string;
  itens: Item[];
}

function ler(xml: string): Nota {
  const root = parseXml(xml);
  const inf = findEl(root, 'infNFe');
  const ide = inf && findEl(inf, 'ide');
  const emit = inf && findEl(inf, 'emit');
  if (!inf || !ide || !emit) throw new DanfeInvalido('O XML não é de uma NF-e.');
  if (textIn(ide, 'mod') !== '55') throw new DanfeInvalido('O DANFE em folha é só da NF-e.');
  const prot = findEl(root, 'infProt');
  const total = findEl(inf, 'total');
  const itens = elements(inf)
    .filter((e) => e.name === 'det')
    .map((det): Item => {
      const prod = findEl(det, 'prod')!;
      const icms = findEl(det, 'ICMS');
      const grupo = icms ? elements(icms)[0] : undefined;
      const ipi = findEl(det, 'IPITrib');
      return {
        codigo: textIn(prod, 'cProd'),
        descricao: textIn(prod, 'xProd'),
        ncm: textIn(prod, 'NCM'),
        cst: grupo ? textIn(grupo, 'orig') + (textIn(grupo, 'CST') || textIn(grupo, 'CSOSN')) : '',
        cfop: textIn(prod, 'CFOP'),
        un: textIn(prod, 'uCom'),
        qtd: num(textIn(prod, 'qCom'), 0, 4),
        unit: num(textIn(prod, 'vUnCom'), 2, 4),
        total: money(textIn(prod, 'vProd')),
        bc: grupo ? money(textIn(grupo, 'vBC')) : '0,00',
        icms: grupo ? money(textIn(grupo, 'vICMS')) : '0,00',
        ipi: ipi ? money(textIn(ipi, 'vIPI')) : '0,00',
        aliq: grupo && textIn(grupo, 'pICMS') ? num(textIn(grupo, 'pICMS'), 0, 2) : '0',
      };
    });
  const pag = findEl(inf, 'pag');
  const nProt = textIn(prot, 'nProt');
  const dh = textIn(prot, 'dhRecbto');
  return {
    chave: (inf.attrs.Id ?? '').replace(/^NFe/, ''),
    tpAmb: textIn(ide, 'tpAmb'),
    ide,
    emit,
    dest: findEl(inf, 'dest'),
    tot: total && findEl(total, 'ICMSTot'),
    ibsCbs: total && findEl(total, 'IBSCBSTot'),
    transp: findEl(inf, 'transp'),
    pag: pag ? findAll(pag, 'detPag') : [],
    troco: pag ? textIn(pag, 'vTroco') : '',
    infCpl: textOf(findEl(inf, 'infCpl')),
    protocolo: nProt ? `${nProt} - ${data(dh)} ${hora(dh)}` : '',
    itens,
  };
}

// ---------------------------------------------------------------------------------- produtos

/** Colunas dos produtos: [rótulo, largura, alinhamento]. A descrição fica com o que sobra. */
const COLS: [keyof Item, string, number, ('r' | 'c')?][] = [
  ['codigo', 'CÓDIGO', 44],
  ['descricao', 'DESCRIÇÃO DO PRODUTO / SERVIÇO', 0],
  ['ncm', 'NCM/SH', 36, 'c'],
  ['cst', 'O/CST', 22, 'c'],
  ['cfop', 'CFOP', 22, 'c'],
  ['un', 'UN', 20, 'c'],
  ['qtd', 'QUANT.', 34, 'r'],
  ['unit', 'VALOR UNIT.', 40, 'r'],
  ['total', 'VALOR TOTAL', 42, 'r'],
  ['bc', 'BC ICMS', 38, 'r'],
  ['icms', 'V. ICMS', 36, 'r'],
  ['ipi', 'V. IPI', 32, 'r'],
  ['aliq', '% ICMS', 26, 'r'],
];
const DESC_W = W - COLS.reduce((s, c) => s + c[2], 0);
const HEAD_H = 14;
const LINE_H = ITEM + 2;

function alturaItem(f: Fontes, i: Item) {
  return Math.max(1, linhas(i.descricao, f.r, ITEM, DESC_W - 4).length) * LINE_H + 3;
}

function cabecalhoItens(fl: Folha, top: number) {
  let x = M;
  for (const [, label, w] of COLS) {
    const cw = w || DESC_W;
    fl.rect(x, top, cw, HEAD_H);
    fl.text(label, x + 1.5, top + 4, { size: LABEL, w: cw - 3, align: 'c', bold: true });
    x += cw;
  }
  return top + HEAD_H;
}

function desenharItem(fl: Folha, top: number, h: number, i: Item) {
  let x = M;
  for (const [k, , w, align] of COLS) {
    const cw = w || DESC_W;
    fl.page.drawLine({
      start: { x, y: A4[1] - top },
      end: { x, y: A4[1] - top - h },
      thickness: 0.5,
      color: INK,
    });
    if (k === 'descricao')
      linhas(i.descricao, fl.f.r, ITEM, cw - 4).forEach((l, n) =>
        fl.text(l, x + 2, top + 1.5 + n * LINE_H, { size: ITEM }),
      );
    else fl.text(i[k], x + 1.5, top + 1.5, { size: ITEM, w: cw - 3, align });
    x += cw;
  }
  fl.page.drawLine({
    start: { x: M + W, y: A4[1] - top },
    end: { x: M + W, y: A4[1] - top - h },
    thickness: 0.5,
    color: INK,
  });
  fl.page.drawLine({
    start: { x: M, y: A4[1] - top - h },
    end: { x: M + W, y: A4[1] - top - h },
    thickness: 0.25,
    color: GRAY,
  });
}

// ---------------------------------------------------------------------------------- blocos

function canhoto(fl: Folha, n: Nota) {
  const emitente = textIn(n.emit, 'xNome');
  const destNome = n.dest ? textIn(n.dest, 'xNome') : '';
  const right = 110;
  const lw = W - right;
  fl.rect(M, M, lw, 24);
  linhas(
    `RECEBEMOS DE ${emitente} OS PRODUTOS E/OU SERVIÇOS CONSTANTES DA NOTA FISCAL ELETRÔNICA INDICADA AO LADO. EMISSÃO: ${data(textIn(n.ide, 'dhEmi'))} VALOR TOTAL: R$ ${money(textIn(n.tot, 'vNF'))}${destNome ? ` DESTINATÁRIO: ${destNome}` : ''}`,
    fl.f.r,
    6,
    lw - 4,
  )
    .slice(0, 3)
    .forEach((l, i) => fl.text(l, M + 2, M + 2 + i * 7, { size: 6 }));
  fl.box(M, M + 24, 110, 22, 'DATA DE RECEBIMENTO', '');
  fl.box(M + 110, M + 24, lw - 110, 22, 'IDENTIFICAÇÃO E ASSINATURA DO RECEBEDOR', '');
  fl.rect(M + lw, M, right, 46);
  fl.text('NF-e', M + lw, M + 4, { size: 11, bold: true, w: right, align: 'c' });
  fl.text(`Nº ${numeroNota(textIn(n.ide, 'nNF'))}`, M + lw, M + 19, {
    size: 9,
    bold: true,
    w: right,
    align: 'c',
  });
  fl.text(`SÉRIE ${textIn(n.ide, 'serie').padStart(3, '0')}`, M + lw, M + 31, {
    size: 9,
    bold: true,
    w: right,
    align: 'c',
  });
  // Linha de corte.
  fl.page.drawLine({
    start: { x: M, y: A4[1] - (M + 52) },
    end: { x: M + W, y: A4[1] - (M + 52) },
    thickness: 0.5,
    color: GRAY,
    dashArray: [3, 2],
  });
  return M + 58;
}

/** Emitente, quadro DANFE e código de barras (em todas as folhas). */
function cabecalho(fl: Folha, n: Nota, top: number, folha: number, folhas: number) {
  const h = 104;
  const ew = 222;
  const dw = 104;
  const bw = W - ew - dw;
  // Emitente.
  fl.rect(M, top, ew, h);
  fl.text('IDENTIFICAÇÃO DO EMITENTE', M + 2, top + 2, { size: LABEL, w: ew - 4, align: 'c' });
  const e = n.emit;
  const end = findEl(e, 'enderEmit');
  let y = top + 14;
  for (const l of linhas(textIn(e, 'xNome'), fl.f.b, 10, ew - 10).slice(0, 2)) {
    fl.text(l, M + 5, y, { size: 10, bold: true, w: ew - 10, align: 'c' });
    y += 12;
  }
  const endereco = [
    [textIn(end, 'xLgr'), textIn(end, 'nro'), textIn(end, 'xCpl')].filter(Boolean).join(', '),
    [textIn(end, 'xBairro'), cep(textIn(end, 'CEP'))].filter(Boolean).join(' - '),
    `${textIn(end, 'xMun')} - ${textIn(end, 'UF')}`,
    textIn(end, 'fone') ? `Fone: ${fone(textIn(end, 'fone'))}` : '',
  ].filter(Boolean);
  for (const l of endereco.flatMap((t) => linhas(t, fl.f.r, 7.5, ew - 10)).slice(0, 6)) {
    fl.text(l, M + 5, y + 2, { size: 7.5, w: ew - 10, align: 'c' });
    y += 9.5;
  }
  // Quadro DANFE.
  const dx = M + ew;
  fl.rect(dx, top, dw, h);
  fl.text('DANFE', dx, top + 4, { size: 13, bold: true, w: dw, align: 'c' });
  fl.text('Documento Auxiliar da', dx, top + 21, { size: 6.5, w: dw, align: 'c' });
  fl.text('Nota Fiscal Eletrônica', dx, top + 29, { size: 6.5, w: dw, align: 'c' });
  fl.text('0 - ENTRADA', dx + 8, top + 42, { size: 6.5 });
  fl.text('1 - SAÍDA', dx + 8, top + 50, { size: 6.5 });
  fl.rect(dx + dw - 26, top + 41, 16, 15);
  fl.text(textIn(n.ide, 'tpNF') || '1', dx + dw - 26, top + 44, {
    size: 10,
    bold: true,
    w: 16,
    align: 'c',
  });
  fl.text(`Nº ${numeroNota(textIn(n.ide, 'nNF'))}`, dx, top + 64, {
    size: 9,
    bold: true,
    w: dw,
    align: 'c',
  });
  fl.text(`SÉRIE ${textIn(n.ide, 'serie').padStart(3, '0')}`, dx, top + 76, {
    size: 9,
    bold: true,
    w: dw,
    align: 'c',
  });
  fl.text(`FOLHA ${folha}/${folhas}`, dx, top + 89, { size: 7.5, w: dw, align: 'c' });
  // Código de barras e chave.
  const bx = dx + dw;
  fl.rect(bx, top, bw, 46);
  const barras = code128(n.chave);
  const larguraBarras = bw - 16;
  const modulo = larguraBarras / barras.length;
  for (let i = 0; i < barras.length; i++)
    if (barras[i] === '1')
      fl.page.drawRectangle({
        x: bx + 8 + i * modulo,
        y: A4[1] - (top + 40),
        width: modulo,
        height: 34,
        color: INK,
      });
  fl.box(bx, top + 46, bw, 22, 'CHAVE DE ACESSO', chaveFormatada(n.chave), {
    align: 'c',
    bold: true,
    size: 7.5,
  });
  fl.rect(bx, top + 68, bw, h - 68);
  linhas(
    'Consulta de autenticidade no portal nacional da NF-e www.nfe.fazenda.gov.br/portal ou no site da Sefaz Autorizadora',
    fl.f.r,
    7,
    bw - 10,
  ).forEach((l, i) => fl.text(l, bx + 5, top + 74 + i * 9, { size: 7, w: bw - 10, align: 'c' }));
  return top + h;
}

function blocosDaPrimeira(fl: Folha, n: Nota, top: number) {
  let y = top;
  fl.row(y, 20, [
    [0.6, 'NATUREZA DA OPERAÇÃO', textIn(n.ide, 'natOp')],
    [0.4, 'PROTOCOLO DE AUTORIZAÇÃO DE USO', n.protocolo, 'c'],
  ]);
  y += 20;
  const e = n.emit;
  fl.row(y, 20, [
    [1 / 3, 'INSCRIÇÃO ESTADUAL', textIn(e, 'IE')],
    [1 / 3, 'INSCRIÇÃO ESTADUAL DO SUBST. TRIBUT.', textIn(e, 'IEST')],
    [1 / 3, 'CNPJ', doc(textIn(e, 'CNPJ') || textIn(e, 'CPF'))],
  ]);
  y += 24;

  // Destinatário.
  fl.title('DESTINATÁRIO / REMETENTE', y);
  y += 8;
  const d = n.dest;
  const de = d && findEl(d, 'enderDest');
  const dhEmi = textIn(n.ide, 'dhEmi');
  const dhSai = textIn(n.ide, 'dhSaiEnt');
  fl.row(y, 20, [
    [0.6, 'NOME / RAZÃO SOCIAL', d ? textIn(d, 'xNome') : ''],
    [0.25, 'CNPJ / CPF', d ? doc(textIn(d, 'CNPJ') || textIn(d, 'CPF')) : '', 'c'],
    [0.15, 'DATA DA EMISSÃO', data(dhEmi), 'c'],
  ]);
  y += 20;
  fl.row(y, 20, [
    [
      0.5,
      'ENDEREÇO',
      [textIn(de, 'xLgr'), textIn(de, 'nro'), textIn(de, 'xCpl')].filter(Boolean).join(', '),
    ],
    [0.23, 'BAIRRO / DISTRITO', textIn(de, 'xBairro')],
    [0.12, 'CEP', cep(textIn(de, 'CEP')), 'c'],
    [0.15, 'DATA DA SAÍDA/ENTRADA', data(dhSai), 'c'],
  ]);
  y += 20;
  fl.row(y, 20, [
    [0.38, 'MUNICÍPIO', textIn(de, 'xMun')],
    [0.2, 'FONE / FAX', fone(textIn(de, 'fone'))],
    [0.07, 'UF', textIn(de, 'UF'), 'c'],
    [0.2, 'INSCRIÇÃO ESTADUAL', d ? textIn(d, 'IE') : ''],
    [0.15, 'HORA DA SAÍDA/ENTRADA', hora(dhSai), 'c'],
  ]);
  y += 24;

  // Pagamento.
  if (n.pag.length) {
    fl.title('PAGAMENTO', y);
    y += 8;
    const lista = n.pag.slice(0, 6);
    const extra = n.troco && Number(n.troco) > 0 ? 1 : 0;
    const p = 1 / Math.max(4, lista.length + extra);
    const cells: [number, string, string, ('r' | 'c')?][] = lista.map((pg) => {
      const t = textIn(pg, 'tPag');
      const band = textIn(pg, 'tBand');
      return [
        p,
        `${TPAG[t] ?? t}${band ? ` · bandeira ${band}` : ''}`,
        `R$ ${money(textIn(pg, 'vPag'))}`,
        'r',
      ];
    });
    if (extra) cells.push([p, 'TROCO', `R$ ${money(n.troco)}`, 'r']);
    while (cells.length < 4) cells.push([p, '', '']);
    fl.row(y, 20, cells);
    y += 24;
  }

  // Cálculo do imposto.
  fl.title('CÁLCULO DO IMPOSTO', y);
  y += 8;
  const t = n.tot;
  const v = (k: string) => money(textIn(t, k));
  const sexto = 1 / 6;
  fl.row(y, 20, [
    [sexto, 'BASE DE CÁLC. DO ICMS', v('vBC'), 'r'],
    [sexto, 'VALOR DO ICMS', v('vICMS'), 'r'],
    [sexto, 'BASE DE CÁLC. ICMS S.T.', v('vBCST'), 'r'],
    [sexto, 'VALOR DO ICMS SUBST.', v('vST'), 'r'],
    [sexto, 'V. APROX. TRIBUTOS', v('vTotTrib'), 'r'],
    [sexto, 'VALOR TOTAL DOS PRODUTOS', v('vProd'), 'r'],
  ]);
  y += 20;
  fl.row(y, 20, [
    [sexto, 'VALOR DO FRETE', v('vFrete'), 'r'],
    [sexto, 'VALOR DO SEGURO', v('vSeg'), 'r'],
    [sexto, 'DESCONTO', v('vDesc'), 'r'],
    [sexto, 'OUTRAS DESPESAS', v('vOutro'), 'r'],
    [sexto, 'VALOR TOTAL DO IPI', v('vIPI'), 'r'],
    [sexto, 'VALOR TOTAL DA NOTA', v('vNF'), 'r'],
  ]);
  y += 20;
  // IBS e CBS da reforma tributária (quando a nota leva o grupo).
  if (n.ibsCbs) {
    const r = n.ibsCbs;
    const gIbs = findEl(r, 'gIBS');
    const gCbs = findEl(r, 'gCBS');
    const sn = findEl(r, 'gTribSN');
    const cells: [number, string, string, ('r' | 'c')?][] = [
      [sexto, 'BASE DE CÁLC. IBS/CBS', money(textIn(r, 'vBCIBSCBS')), 'r'],
      [sexto, 'VALOR DO IBS', money(gIbs ? textIn(gIbs, 'vIBS') : ''), 'r'],
      [sexto, 'VALOR DA CBS', money(gCbs ? textIn(gCbs, 'vCBS') : ''), 'r'],
      [sexto, 'IBS DO SIMPLES', sn ? money(textIn(sn, 'vIBSSN')) : '', 'r'],
      [sexto, 'CBS DO SIMPLES', sn ? money(textIn(sn, 'vCBSSN')) : '', 'r'],
      [sexto, '', ''],
    ];
    fl.row(y, 20, cells);
    y += 20;
  }
  y += 4;

  // Transportador.
  fl.title('TRANSPORTADOR / VOLUMES TRANSPORTADOS', y);
  y += 8;
  const tr = n.transp;
  const transporta = tr && findEl(tr, 'transporta');
  const mod = textIn(tr, 'modFrete');
  fl.row(y, 20, [
    [0.45, 'RAZÃO SOCIAL', transporta ? textIn(transporta, 'xNome') : ''],
    [0.3, 'FRETE POR CONTA', FRETE[mod] ?? mod],
    [
      0.25,
      'CNPJ / CPF',
      transporta ? doc(textIn(transporta, 'CNPJ') || textIn(transporta, 'CPF')) : '',
    ],
  ]);
  y += 24;
  return y;
}

const ADIC_H = 78;

function dadosAdicionais(fl: Folha, n: Nota, cancelada: boolean) {
  const top = A4[1] - M - ADIC_H;
  fl.title('DADOS ADICIONAIS', top - 8);
  const lw = W * 0.66;
  fl.rect(M, top, lw, ADIC_H);
  fl.text('INFORMAÇÕES COMPLEMENTARES', M + 2, top + 1.5, { size: LABEL });
  const avisos = [
    n.tpAmb === '2' ? 'NF-E EMITIDA EM AMBIENTE DE HOMOLOGAÇÃO - SEM VALOR FISCAL.' : '',
    cancelada ? 'NOTA FISCAL CANCELADA.' : '',
    n.infCpl,
  ]
    .filter(Boolean)
    .join(' ');
  linhas(avisos, fl.f.r, 6.5, lw - 6)
    .slice(0, 9)
    .forEach((l, i) => fl.text(l, M + 3, top + 9 + i * 7.5, { size: 6.5 }));
  fl.box(M + lw, top, W - lw, ADIC_H, 'RESERVADO AO FISCO', '');
}

function marca(fl: Folha, texto: string, cor: typeof INK) {
  const size = 54;
  const w = fl.f.b.widthOfTextAtSize(texto, size);
  fl.page.drawText(texto, {
    x: A4[0] / 2 - (w / 2) * Math.cos(Math.PI / 6),
    y: A4[1] / 2 - (w / 2) * Math.sin(Math.PI / 6),
    size,
    font: fl.f.b,
    color: cor,
    opacity: 0.35,
    rotate: degrees(30),
  });
}

/** Monta o DANFE da NF-e em PDF a partir do XML (nfeProc ou a NF-e assinada). */
export async function danfePdf(xml: string, o: DanfeOpcoes = {}): Promise<Uint8Array> {
  const n = ler(xml);
  const pdf = await PDFDocument.create();
  pdf.setTitle(`DANFE ${n.chave}`);
  pdf.setProducer('Comandou');
  pdf.setCreator('Comandou');
  const f: Fontes = {
    r: await pdf.embedFont(StandardFonts.Helvetica),
    b: await pdf.embedFont(StandardFonts.HelveticaBold),
  };

  // Primeiro mede onde cabem os itens (o número de folhas vai no cabeçalho de cada uma).
  const medida = new Folha(pdf.addPage(A4), f);
  const inicio1 = blocosDaPrimeira(medida, n, cabecalho(medida, n, canhoto(medida, n), 1, 1)) + 8;
  pdf.removePage(0);
  const fim1 = A4[1] - M - ADIC_H - 12;
  const inicioN = M + 104 + 12;
  const fimN = A4[1] - M;
  const folhasDeItens: Item[][] = [[]];
  let y = inicio1 + HEAD_H;
  for (const it of n.itens) {
    const h = alturaItem(f, it);
    const fim = folhasDeItens.length === 1 ? fim1 : fimN;
    if (y + h > fim && folhasDeItens[folhasDeItens.length - 1]!.length) {
      folhasDeItens.push([]);
      y = inicioN + HEAD_H;
    }
    folhasDeItens[folhasDeItens.length - 1]!.push(it);
    y += h;
  }
  const total = folhasDeItens.length;

  folhasDeItens.forEach((itens, i) => {
    const fl = new Folha(pdf.addPage(A4), f);
    let top: number;
    if (i === 0) {
      top = blocosDaPrimeira(fl, n, cabecalho(fl, n, canhoto(fl, n), 1, total));
      dadosAdicionais(fl, n, !!o.cancelada);
    } else top = cabecalho(fl, n, M, i + 1, total) + 4;
    fl.title('DADOS DOS PRODUTOS / SERVIÇOS', top);
    let yy = cabecalhoItens(fl, top + 8);
    for (const it of itens) {
      const h = alturaItem(f, it);
      desenharItem(fl, yy, h, it);
      yy += h;
    }
    if (n.tpAmb === '2') marca(fl, 'SEM VALOR FISCAL', MARK);
    if (o.cancelada) marca(fl, 'CANCELADA', RED);
  });
  return pdf.save();
}
