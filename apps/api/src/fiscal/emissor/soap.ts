import type { SefazEndereco } from '@comandou/shared/sefaz';
import { findEl, parseXml, textIn, type XmlEl } from './xml';

/**
 * SOAP 1.2 dos serviços 4.00 da SEFAZ: o XML da mensagem vai dentro do `nfeDadosMsg`, no
 * namespace do WSDL do serviço (`…/wsdl/NFeAutorizacao4`). No 4.00 não há cabeçalho.
 */

const SOAP12 = 'http://www.w3.org/2003/05/soap-envelope';
const WSDL = 'http://www.portalfiscal.inf.br/nfe/wsdl/';

export const wsdlNs = (e: Pick<SefazEndereco, 'operation'>) => `${WSDL}${e.operation}`;

/** Ação do SOAP 1.2 (vai no Content-Type). */
export const soapAction = (e: Pick<SefazEndereco, 'operation' | 'method'>) =>
  `${WSDL}${e.operation}/${e.method}`;

/** Content-Type do SOAP 1.2 com a ação. */
export const soapContentType = (e: Pick<SefazEndereco, 'operation' | 'method'>) =>
  `application/soap+xml; charset=utf-8; action="${soapAction(e)}"`;

/**
 * Corpo do SOAP. A Distribuição de DF-e (Ambiente Nacional, versão 1.01) ainda põe o
 * `nfeDadosMsg` dentro do elemento do método (`nfeDistDFeInteresse`); os serviços 4.00, direto.
 */
function corpo(e: Pick<SefazEndereco, 'operation'>, mensagem: string): string {
  if (e.operation === 'NFeDistribuicaoDFe')
    return `<nfeDistDFeInteresse xmlns="${wsdlNs(e)}"><nfeDadosMsg>${mensagem}</nfeDadosMsg></nfeDistDFeInteresse>`;
  return `<nfeDadosMsg xmlns="${wsdlNs(e)}">${mensagem}</nfeDadosMsg>`;
}

/** Envelope com a mensagem (o XML assinado vai como está, sem escapar). */
export function envelope(e: Pick<SefazEndereco, 'operation'>, mensagem: string): string {
  return (
    '<?xml version="1.0" encoding="utf-8"?>' +
    `<soap12:Envelope xmlns:soap12="${SOAP12}" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
    `<soap12:Body>${corpo(e, mensagem)}</soap12:Body>` +
    '</soap12:Envelope>'
  );
}

/** A SEFAZ respondeu com erro do SOAP (Fault) em vez de uma mensagem. */
export class SoapFault extends Error {
  constructor(readonly motivo: string) {
    super(motivo);
  }
}

/**
 * Tira a resposta de dentro do envelope: o primeiro elemento do `nfeResultMsg` (ou do Body,
 * nos estados que respondem sem ele). `raw` é o texto inteiro, para recortar pedaços como vieram.
 */
export function abrirEnvelope(raw: string): { el: XmlEl; raw: string } {
  const env = parseXml(raw);
  const body = env.name === 'Envelope' ? findEl(env, 'Body') : env;
  if (!body) throw new SoapFault('Resposta sem corpo');
  const fault = findEl(body, 'Fault');
  if (fault)
    throw new SoapFault(textIn(fault, 'Text') || textIn(fault, 'faultstring') || 'Erro do SOAP');
  const result = findEl(body, 'nfeResultMsg');
  const holder = result ?? body;
  const first = holder.children.find((c): c is XmlEl => typeof c !== 'string');
  if (!first) throw new SoapFault('Resposta vazia');
  return { el: first, raw };
}
