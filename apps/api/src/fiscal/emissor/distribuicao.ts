import { gunzipSync } from 'node:zlib';
import { ACCESS_KEY_PATTERN } from '@comandou/shared';
import { assinar, type Certificado } from './assinatura';
import { EVENTO_VERSAO, EventoInvalido, idEvento } from './mensagens';
import { NFE_NS } from './nfe-xml';
import { abrirEnvelope } from './soap';
import {
  clean,
  elements,
  findEl,
  join,
  parseXml,
  tag,
  textIn,
  textOf,
  val,
  type XmlEl,
} from './xml';

/**
 * Notas recebidas direto da SEFAZ, sem a Focus: a Distribuição de DF-e do Ambiente Nacional
 * (NFeDistribuicaoDFe, NT 2014.002) entrega o que foi emitido contra o CNPJ do restaurante, em
 * lotes de até 50 documentos compactados (resumo da nota, nota completa, resumo de evento e
 * evento), e a manifestação do destinatário (ciência, confirmação, desconhecimento e operação não
 * realizada) vai como evento para o Ambiente Nacional (cOrgao 91). Tudo puro: o envio fica no
 * `EmissorProprioService`.
 */

type Cert = Pick<Certificado, 'chave' | 'certBase64'>;

export const VERSAO_DIST = '1.01';
/** Órgão do Ambiente Nacional (manifestação do destinatário). */
export const ORGAO_AN = '91';
/** Sem documento novo (137) ou consumo indevido (656): a SEFAZ pede uma hora até a próxima. */
export const ESPERA_DIST_MS = 60 * 60 * 1000;
/** Uma rodada de sincronização pede no máximo tantos lotes (50 documentos cada). */
export const LOTES_POR_RODADA = 20;

export type TipoManifestacao = 'ciencia' | 'confirmacao' | 'desconhecimento' | 'nao_realizada';

/** Código e descrição (sem acentos, como o leiaute pede) de cada manifestação. */
export const MANIFESTACAO: Record<TipoManifestacao, { tp: string; desc: string }> = {
  confirmacao: { tp: '210200', desc: 'Confirmacao da Operacao' },
  ciencia: { tp: '210210', desc: 'Ciencia da Operacao' },
  desconhecimento: { tp: '210220', desc: 'Desconhecimento da Operacao' },
  nao_realizada: { tp: '210240', desc: 'Operacao nao Realizada' },
};

const nsu15 = (n: string | number) => String(n).replace(/\D/g, '').padStart(15, '0').slice(-15);

/**
 * Pedido de distribuição: a partir do último NSU recebido (`ultNSU`, 0 na primeira vez) ou a nota
 * de uma chave (`chave`, para baixar a nota completa depois da ciência).
 */
export function distDFeInt(p: {
  tpAmb: 1 | 2;
  /** Código IBGE do estado do restaurante (2 números). */
  cUFAutor: string;
  cnpj: string;
  ultNSU?: string | number;
  chave?: string;
}): string {
  const pedido = p.chave
    ? tag('consChNFe', val('chNFe', p.chave))
    : tag('distNSU', val('ultNSU', nsu15(p.ultNSU ?? 0)));
  return tag(
    'distDFeInt',
    join(val('tpAmb', p.tpAmb), val('cUFAutor', p.cUFAutor), val('CNPJ', p.cnpj), pedido),
    { xmlns: NFE_NS, versao: VERSAO_DIST },
  );
}

export type TipoDocumento = 'resumo' | 'nota' | 'resumoEvento' | 'evento' | 'outro';

export interface DocDistribuido {
  nsu: string;
  schema: string;
  tipo: TipoDocumento;
  /** O XML descompactado. */
  xml: string;
}

export interface RetornoDistribuicao {
  /** 138 achou documentos; 137 nenhum; 656 consumo indevido; 640/641 sem permissão. */
  cStat: string;
  xMotivo: string;
  ultNSU: string;
  maxNSU: string;
  docs: DocDistribuido[];
}

function tipoDoSchema(schema: string): TipoDocumento {
  if (/^resNFe/i.test(schema)) return 'resumo';
  if (/^procNFe/i.test(schema)) return 'nota';
  if (/^resEvento/i.test(schema)) return 'resumoEvento';
  if (/^procEvento/i.test(schema)) return 'evento';
  return 'outro';
}

/** Resposta da distribuição (retDistDFeInt), com cada docZip já descompactado. */
export function lerDistribuicao(raw: string): RetornoDistribuicao {
  const { el } = abrirEnvelope(raw);
  const ret = el.name === 'retDistDFeInt' ? el : findEl(el, 'retDistDFeInt');
  if (!ret) throw new Error('Resposta sem retDistDFeInt');
  const lote = findEl(ret, 'loteDistDFeInt');
  const docs: DocDistribuido[] = [];
  for (const z of lote ? elements(lote).filter((c) => c.name === 'docZip') : []) {
    const schema = z.attrs.schema ?? '';
    let xml: string;
    try {
      xml = gunzipSync(Buffer.from(textOf(z), 'base64')).toString('utf8');
    } catch {
      continue;
    }
    docs.push({ nsu: nsu15(z.attrs.NSU ?? '0'), schema, tipo: tipoDoSchema(schema), xml });
  }
  const direto = (n: string) => textOf(elements(ret).find((c) => c.name === n));
  return {
    cStat: direto('cStat'),
    xMotivo: direto('xMotivo'),
    ultNSU: nsu15(direto('ultNSU') || '0'),
    maxNSU: nsu15(direto('maxNSU') || '0'),
    docs,
  };
}

export type SituacaoRecebida = 'autorizada' | 'cancelada' | 'denegada';

/** O que se guarda de uma nota recebida (do resumo ou da nota completa). */
export interface NotaRecebida {
  chave: string;
  emitenteDoc: string | null;
  emitenteNome: string | null;
  dhEmi: string | null;
  /** 0 entrada, 1 saída (do ponto de vista do fornecedor). */
  tpNF: string | null;
  vNF: string | null;
  situacao: SituacaoRecebida;
  /** Nota completa (procNFe) ou só o resumo. */
  completa: boolean;
  /** O nfeProc inteiro, quando completa. */
  xml: string | null;
}

/** Evento de uma nota recebida (cancelamento ou carta de correção do fornecedor). */
export interface EventoRecebido {
  chave: string;
  tpEvento: string;
  dhEvento: string | null;
  /** Carta de correção: o texto; cancelamento: a justificativa (quando vem). */
  texto: string | null;
}

const SITUACAO: Record<string, SituacaoRecebida> = {
  '1': 'autorizada',
  '2': 'denegada',
  '3': 'cancelada',
};

/** Lê um documento da distribuição. Null = documento que não interessa (ou ilegível). */
export function lerDocumento(
  doc: DocDistribuido,
): { nota: NotaRecebida } | { evento: EventoRecebido } | null {
  let root: XmlEl;
  try {
    root = parseXml(doc.xml);
  } catch {
    return null;
  }
  if (doc.tipo === 'resumo') {
    const chave = textIn(root, 'chNFe');
    if (!ACCESS_KEY_PATTERN.test(chave)) return null;
    return {
      nota: {
        chave,
        emitenteDoc: textIn(root, 'CNPJ') || textIn(root, 'CPF') || null,
        emitenteNome: textIn(root, 'xNome') || null,
        dhEmi: textIn(root, 'dhEmi') || null,
        tpNF: textIn(root, 'tpNF') || null,
        vNF: textIn(root, 'vNF') || null,
        situacao: SITUACAO[textIn(root, 'cSitNFe')] ?? 'autorizada',
        completa: false,
        xml: null,
      },
    };
  }
  if (doc.tipo === 'nota') {
    const inf = findEl(root, 'infNFe');
    if (!inf) return null;
    const chave = (inf.attrs.Id ?? '').replace(/^NFe/i, '');
    if (!ACCESS_KEY_PATTERN.test(chave)) return null;
    const emit = findEl(inf, 'emit');
    const ide = findEl(inf, 'ide');
    const cStat = textIn(findEl(root, 'infProt'), 'cStat');
    return {
      nota: {
        chave,
        emitenteDoc: textIn(emit, 'CNPJ') || textIn(emit, 'CPF') || null,
        emitenteNome: textIn(emit, 'xNome') || null,
        dhEmi: textIn(ide, 'dhEmi') || null,
        tpNF: textIn(ide, 'tpNF') || null,
        vNF: textIn(findEl(inf, 'ICMSTot'), 'vNF') || null,
        situacao: ['110', '301', '302', '303'].includes(cStat) ? 'denegada' : 'autorizada',
        completa: true,
        xml: doc.xml,
      },
    };
  }
  if (doc.tipo === 'resumoEvento' || doc.tipo === 'evento') {
    // procEventoNFe traz o infEvento; o resEvento tem os campos direto na raiz.
    const inf = findEl(root, 'infEvento') ?? root;
    const chave = textIn(inf, 'chNFe');
    if (!ACCESS_KEY_PATTERN.test(chave)) return null;
    const det = inf ? findEl(inf, 'detEvento') : undefined;
    return {
      evento: {
        chave,
        tpEvento: textIn(inf, 'tpEvento'),
        dhEvento: textIn(inf, 'dhEvento') || textIn(inf, 'dhRecbto') || null,
        texto: textIn(det, 'xCorrecao') || textIn(det, 'xJust') || null,
      },
    };
  }
  return null;
}

/**
 * Manifestação do destinatário, assinada. O autor é o restaurante (CNPJ do destinatário da nota),
 * o órgão é o Ambiente Nacional e a "operação não realizada" pede a justificativa.
 */
export function manifestacaoAssinada(
  m: {
    tipo: TipoManifestacao;
    chave: string;
    tpAmb: 1 | 2;
    cnpj: string;
    dhEvento: string;
    justificativa?: string | null;
  },
  cert: Cert,
): { id: string; xml: string } {
  if (!ACCESS_KEY_PATTERN.test(m.chave)) throw new EventoInvalido('Chave de acesso inválida.');
  const { tp, desc } = MANIFESTACAO[m.tipo];
  let det = val('descEvento', desc);
  if (m.tipo === 'nao_realizada') {
    const just = clean(m.justificativa ?? '', 255);
    if (just.length < 15) throw new EventoInvalido('Escreva o motivo com pelo menos 15 letras.');
    det += val('xJust', just);
  }
  const id = idEvento(tp, m.chave, 1);
  const inf = tag(
    'infEvento',
    join(
      val('cOrgao', ORGAO_AN),
      val('tpAmb', m.tpAmb),
      val('CNPJ', m.cnpj),
      val('chNFe', m.chave),
      val('dhEvento', m.dhEvento),
      val('tpEvento', tp),
      val('nSeqEvento', 1),
      val('verEvento', EVENTO_VERSAO),
      tag('detEvento', det, { versao: EVENTO_VERSAO }),
    ),
    { Id: id },
  );
  const { signature } = assinar(inf, NFE_NS, cert);
  return { id, xml: tag('evento', inf + signature, { xmlns: NFE_NS, versao: EVENTO_VERSAO }) };
}

/** Manifestação aceita: registrada (135/136) ou já registrada antes (573, duplicidade). */
export const MANIFESTACAO_OK = new Set(['135', '136', '573']);
