import { assinar, type Certificado } from './assinatura';
import {
  montarInfNFe,
  NFE_NS,
  NotaInvalida,
  type NotaXmlInput,
  type TotaisNota,
  VERSAO,
} from './nfe-xml';
import { infNFeSupl, qrCodeV2, qrCodeV2Offline, qrCodeV3 } from './qrcode';
import { dinheiro } from './formatos';
import { tag, val } from './xml';

/** QR Code da NFC-e: endereços do estado e o CSC (só para a versão 2 e a contingência). */
export interface QrConfig {
  url: string;
  urlChave: string;
  /** Versão na emissão normal (3, ou 2 onde o estado ainda pede). */
  versao: 2 | 3;
  csc?: { id: string; codigo: string } | null;
}

export interface NotaAssinada {
  chave: string;
  /** `<NFe xmlns=…>` com infNFe, infNFeSupl (NFC-e) e a assinatura. */
  xml: string;
  /** DigestValue da assinatura (vai também no protocolo da SEFAZ, `digVal`). */
  digest: string;
  qrCode: string | null;
  urlChave: string | null;
  totais: TotaisNota;
}

/**
 * Monta, assina e fecha a nota: infNFe → assinatura → QR Code (que na contingência usa o
 * DigestValue) → `<NFe>`. A ordem dentro do NFe é a do leiaute: infNFe, infNFeSupl, Signature.
 */
export function notaAssinada(
  input: NotaXmlInput,
  cert: Pick<Certificado, 'chave' | 'certBase64'>,
  qr?: QrConfig | null,
): NotaAssinada {
  const { chave, infNFe, totais } = montarInfNFe(input);
  const { signature, digest } = assinar(infNFe, NFE_NS, cert);
  let qrCode: string | null = null;
  if (input.modelo === '65') {
    if (!qr) throw new NotaInvalida('Falta o endereço do QR Code do estado.');
    if (input.tpEmis === 9 || qr.versao === 2) {
      if (!qr.csc?.codigo || !qr.csc.id)
        throw new NotaInvalida(
          input.tpEmis === 9
            ? 'Falta o CSC da NFC-e: sem ele a nota não sai em contingência.'
            : 'Falta o CSC da NFC-e.',
        );
      qrCode =
        input.tpEmis === 9
          ? qrCodeV2Offline({
              url: qr.url,
              chave,
              tpAmb: input.tpAmb,
              dhEmi: input.dhEmi,
              vNF: dinheiro(totais.vNF),
              digest,
              cscId: qr.csc.id,
              csc: qr.csc.codigo,
            })
          : qrCodeV2(qr.url, chave, input.tpAmb, qr.csc.id, qr.csc.codigo);
    } else qrCode = qrCodeV3(qr.url, chave, input.tpAmb);
  }
  const supl = qrCode ? infNFeSupl(qrCode, qr!.urlChave) : '';
  return {
    chave,
    xml: tag('NFe', infNFe + supl + signature, { xmlns: NFE_NS }),
    digest,
    qrCode,
    urlChave: qrCode ? qr!.urlChave : null,
    totais,
  };
}

/** Lote síncrono com uma nota só (indSinc=1): o assíncrono é recusado desde 05/04/2027 (129). */
export function enviNFe(nfe: string, idLote: string): string {
  if (!/^\d{1,15}$/.test(idLote)) throw new Error('idLote com até 15 números');
  return tag('enviNFe', val('idLote', idLote) + val('indSinc', '1') + nfe, {
    xmlns: NFE_NS,
    versao: VERSAO,
  });
}

/** Nota com o protocolo de autorização: o XML que se guarda por 5 anos e vai para o cliente. */
export function nfeProc(nfe: string, protNFe: string): string {
  return tag('nfeProc', nfe + protNFe, { xmlns: NFE_NS, versao: VERSAO });
}

/** Número do lote: os 15 últimos números do horário (único o bastante para um envio por nota). */
export const idLoteAgora = (d = new Date()) => String(d.getTime()).slice(-15);
