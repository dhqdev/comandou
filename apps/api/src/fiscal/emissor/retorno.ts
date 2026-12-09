import { abrirEnvelope } from './soap';
import { elements, findAll, findEl, textIn, textOf, type XmlEl } from './xml';

/**
 * Leitura das respostas da SEFAZ. Os pedaços que vão para o XML guardado (protNFe, retEvento,
 * retInutNFe) são recortados do texto como vieram (a SEFAZ pode assinar o protocolo; refazer o
 * texto estragaria a assinatura dela). Pedaço com prefixo de namespace é reescrito sem ele.
 */

/** Recorte do elemento como veio; com prefixo (`ns2:protNFe`), reescreve com o nome local. */
export function pedaco(raw: string, el: XmlEl): string {
  const temPrefixo = (e: XmlEl): boolean =>
    e.qname.includes(':') || elements(e).some((c) => c.name !== 'Signature' && temPrefixo(c));
  if (!temPrefixo(el)) return raw.slice(el.start, el.end);
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const escA = (s: string) => esc(s).replace(/"/g, '&quot;');
  const write = (e: XmlEl): string => {
    if (e.name === 'Signature') return raw.slice(e.start, e.end);
    const a = Object.entries(e.attrs)
      .filter(([k]) => !k.startsWith('xmlns'))
      .map(([k, v]) => ` ${k}="${escA(v)}"`)
      .join('');
    const inner = e.children.map((c) => (typeof c === 'string' ? esc(c) : write(c))).join('');
    return `<${e.name}${a}>${inner}</${e.name}>`;
  };
  return write(el);
}

export interface Protocolo {
  chave: string;
  cStat: string;
  xMotivo: string;
  nProt: string | null;
  dhRecbto: string | null;
  digVal: string | null;
  /** `<protNFe>` como veio (vai no nfeProc). */
  xml: string;
}

function protocolo(raw: string, prot: XmlEl): Protocolo {
  const inf = findEl(prot, 'infProt') ?? prot;
  return {
    chave: textIn(inf, 'chNFe'),
    cStat: textIn(inf, 'cStat'),
    xMotivo: textIn(inf, 'xMotivo'),
    nProt: textIn(inf, 'nProt') || null,
    dhRecbto: textIn(inf, 'dhRecbto') || null,
    digVal: textIn(inf, 'digVal') || null,
    xml: pedaco(raw, prot),
  };
}

/** DigestValue da assinatura de uma nota assinada (o mesmo valor que volta no `digVal`). */
export function digestDaNota(xml: string): string | null {
  return /<DigestValue>\s*([^<\s]+)\s*<\/DigestValue>/.exec(xml)?.[1] ?? null;
}

/**
 * Qual versão assinada a SEFAZ autorizou. A mesma chave pode ter sido assinada mais de uma vez
 * (reenvio depois de ficar sem resposta sai com outra hora de emissão) e o protocolo traz o resumo
 * (`digVal`) da versão que ela recebeu: guardar outra junto com o protocolo deixaria o XML do
 * cliente e do contador diferente do autorizado. Conferência que o ACBr também faz
 * (`ValidarDigest`). `versoes` vem da mais nova para a mais antiga; sem `digVal`, ou se nenhuma
 * bater, fica a mais nova e `confere` diz se o resumo bateu.
 */
export function versaoAutorizada(
  versoes: string[],
  digVal: string | null,
): { xml: string; confere: boolean } | null {
  if (!versoes.length) return null;
  if (!digVal) return { xml: versoes[0], confere: true };
  const certa = versoes.find((x) => digestDaNota(x) === digVal.trim());
  return certa ? { xml: certa, confere: true } : { xml: versoes[0], confere: false };
}

/** Texto de um filho direto (sem descer: o lote e o protocolo têm cStat cada um). */
const direto = (el: XmlEl, name: string) => textOf(elements(el).find((c) => c.name === name));

export interface RetornoAutorizacao {
  tpAmb: string;
  /** cStat do lote: 104 processado; os outros são recusa do lote inteiro (225, 656, 108…). */
  cStat: string;
  xMotivo: string;
  dhRecbto: string | null;
  /** Protocolo da nota (vem com o lote 104). */
  prot: Protocolo | null;
}

/** Resposta do envio síncrono (retEnviNFe). */
export function lerAutorizacao(raw: string): RetornoAutorizacao {
  const { el } = abrirEnvelope(raw);
  const ret = el.name === 'retEnviNFe' ? el : findEl(el, 'retEnviNFe');
  if (!ret) throw new Error('Resposta sem retEnviNFe');
  const prot = findEl(ret, 'protNFe');
  return {
    tpAmb: direto(ret, 'tpAmb'),
    cStat: direto(ret, 'cStat'),
    xMotivo: direto(ret, 'xMotivo'),
    dhRecbto: direto(ret, 'dhRecbto') || null,
    prot: prot ? protocolo(raw, prot) : null,
  };
}

export interface EventoRetornado {
  tpEvento: string;
  nSeq: number;
  cStat: string;
  xMotivo: string;
  nProt: string | null;
  dhRegEvento: string | null;
  /** `<retEvento>` como veio (vai no procEventoNFe). */
  xml: string;
}

function eventoRetornado(raw: string, ret: XmlEl): EventoRetornado {
  const inf = findEl(ret, 'infEvento') ?? ret;
  return {
    tpEvento: textIn(inf, 'tpEvento'),
    nSeq: Number(textIn(inf, 'nSeqEvento') || 0),
    cStat: textIn(inf, 'cStat'),
    xMotivo: textIn(inf, 'xMotivo'),
    nProt: textIn(inf, 'nProt') || null,
    dhRegEvento: textIn(inf, 'dhRegEvento') || null,
    xml: pedaco(raw, ret),
  };
}

export interface RetornoConsulta {
  /** 100/150 autorizada, 101/151/155 cancelada, 110/301/302 denegada, 217 não existe. */
  cStat: string;
  xMotivo: string;
  chave: string;
  prot: Protocolo | null;
  /** Eventos já registrados (cancelamento, carta de correção). */
  eventos: (EventoRetornado & { procXml: string })[];
}

/** Resposta da consulta pela chave (retConsSitNFe). */
export function lerConsulta(raw: string): RetornoConsulta {
  const { el } = abrirEnvelope(raw);
  const ret = el.name === 'retConsSitNFe' ? el : findEl(el, 'retConsSitNFe');
  if (!ret) throw new Error('Resposta sem retConsSitNFe');
  const prot = findEl(ret, 'protNFe');
  return {
    cStat: direto(ret, 'cStat'),
    xMotivo: direto(ret, 'xMotivo'),
    chave: direto(ret, 'chNFe'),
    prot: prot ? protocolo(raw, prot) : null,
    eventos: findAll(ret, 'procEventoNFe').flatMap((p) => {
      const r = findEl(p, 'retEvento');
      return r ? [{ ...eventoRetornado(raw, r), procXml: pedaco(raw, p) }] : [];
    }),
  };
}

export interface RetornoEvento {
  /** 128 lote de evento processado; outro = recusa do lote. */
  cStatLote: string;
  xMotivoLote: string;
  evento: EventoRetornado | null;
}

/** Resposta da recepção de evento (retEnvEvento). */
export function lerEvento(raw: string): RetornoEvento {
  const { el } = abrirEnvelope(raw);
  const ret = el.name === 'retEnvEvento' ? el : findEl(el, 'retEnvEvento');
  if (!ret) throw new Error('Resposta sem retEnvEvento');
  const r = findEl(ret, 'retEvento');
  return {
    cStatLote: direto(ret, 'cStat'),
    xMotivoLote: direto(ret, 'xMotivo'),
    evento: r ? eventoRetornado(raw, r) : null,
  };
}

export interface RetornoInutilizacao {
  /** 102 inutilização homologada. */
  cStat: string;
  xMotivo: string;
  nProt: string | null;
  dhRecbto: string | null;
  /** `<retInutNFe>` como veio (vai no procInutNFe). */
  xml: string;
}

/** Resposta da inutilização (retInutNFe). */
export function lerInutilizacao(raw: string): RetornoInutilizacao {
  const { el } = abrirEnvelope(raw);
  const ret = el.name === 'retInutNFe' ? el : findEl(el, 'retInutNFe');
  if (!ret) throw new Error('Resposta sem retInutNFe');
  const inf = findEl(ret, 'infInut') ?? ret;
  return {
    cStat: textIn(inf, 'cStat'),
    xMotivo: textIn(inf, 'xMotivo'),
    nProt: textIn(inf, 'nProt') || null,
    dhRecbto: textIn(inf, 'dhRecbto') || null,
    xml: pedaco(raw, ret),
  };
}

export interface RetornoStatus {
  /** 107 em operação; 108 parado por pouco tempo; 109 parado sem previsão. */
  cStat: string;
  xMotivo: string;
  /** Tempo médio de resposta (segundos), quando a SEFAZ informa. */
  tMed: number | null;
  dhRetorno: string | null;
  xObs: string | null;
}

/** Resposta da situação do serviço (retConsStatServ). */
export function lerStatus(raw: string): RetornoStatus {
  const { el } = abrirEnvelope(raw);
  const ret = el.name === 'retConsStatServ' ? el : findEl(el, 'retConsStatServ');
  if (!ret) throw new Error('Resposta sem retConsStatServ');
  const tMed = textIn(ret, 'tMed');
  return {
    cStat: textIn(ret, 'cStat'),
    xMotivo: textIn(ret, 'xMotivo'),
    tMed: tMed ? Number(tMed) : null,
    dhRetorno: textIn(ret, 'dhRetorno') || null,
    xObs: textIn(ret, 'xObs') || null,
  };
}
