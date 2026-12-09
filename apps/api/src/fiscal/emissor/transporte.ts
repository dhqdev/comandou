import { request as httpRequest } from 'node:http';
import { request as httpsRequest, type RequestOptions } from 'node:https';
import { rootCertificates } from 'node:tls';
import type { SefazEndereco } from '@comandou/shared/sefaz';
import { netCode, netProblem, UNKNOWN_CA_CODES } from '../../common/net-problem';
import { intermediateFor } from '../../common/safe-fetch';
import type { Certificado } from './assinatura';
import { envelope, soapContentType } from './soap';

/**
 * Conexão com a SEFAZ: POST do SOAP 1.2 com o certificado A1 do restaurante na própria conexão
 * (TLS mútuo). A chave e o certificado vão em PEM, abertos pelo node-forge só na memória: o
 * `pfx` direto no Node falha com os arquivos antigos (RC2) que as certificadoras ainda entregam.
 *
 * A verificação do certificado do servidor nunca é desligada. Várias SEFAZ usam a cadeia da
 * ICP-Brasil, que não vem no Node: ela entra pelo `ca` (`icpBrasilCa()`, que vai junto com o
 * Comandou, mais o arquivo do `SEFAZ_CA_FILE` quando houver), somada às autoridades de sempre.
 */

/** A SEFAZ não respondeu depois que a nota saiu: pode ter autorizado. Consulte antes de reenviar. */
export class SefazSemResposta extends Error {}
/** Não deu para falar com a SEFAZ (conexão recusada, nome, erro 5xx): a nota não chegou lá. */
export class SefazForaDoAr extends Error {}
/** O endereço do serviço não existe mais (HTTP 404/410): serviço desativado. */
export class SefazServicoDesativado extends Error {}

export interface RespostaSefaz {
  status: number;
  corpo: string;
  /** Quanto a SEFAZ levou para responder (ms). */
  ms: number;
}

export interface TransporteSefaz {
  enviar(
    endereco: Pick<SefazEndereco, 'url' | 'operation' | 'method'>,
    mensagem: string,
    cert: Pick<Certificado, 'certPem' | 'chavePem'>,
  ): Promise<RespostaSefaz>;
}

export interface OpcoesTransporte {
  /** Tempo máximo da chamada inteira (padrão 20 s; a SEFAZ responde em 1 a 3 s). */
  timeoutMs?: number;
  /** Autoridades a mais em PEM (cadeia da ICP-Brasil). */
  ca?: string[];
  /** Aceita http:// (só a SEFAZ simulada, nunca em produção). */
  permitirHttp?: boolean;
}

/** Resposta maior que isto é recusada (um retorno normal tem poucos KB). */
const MAX_RESPOSTA = 5 * 1024 * 1024;

export class TransporteHttps implements TransporteSefaz {
  constructor(private readonly opts: OpcoesTransporte = {}) {}

  /**
   * Envia; se a conexão parar em "autoridade desconhecida" (a SEFAZ não mandou o certificado
   * intermediário), busca a intermediária pelo AIA e tenta uma vez mais. A falha de certificado
   * acontece antes de qualquer byte da nota sair, então tentar de novo não duplica nada.
   */
  async enviar(
    endereco: Pick<SefazEndereco, 'url' | 'operation' | 'method'>,
    mensagem: string,
    cert: Pick<Certificado, 'certPem' | 'chavePem'>,
  ): Promise<RespostaSefaz> {
    try {
      return await this.uma(endereco, mensagem, cert, []);
    } catch (e) {
      const ca = this.opts.ca ?? [];
      const codigo = (e as { codigoRede?: string }).codigoRede;
      if (!(e instanceof SefazForaDoAr) || !ca.length || !UNKNOWN_CA_CODES.has(codigo ?? ''))
        throw e;
      const extra = await intermediateFor(new URL(endereco.url), [
        ...rootCertificates,
        ...ca,
      ]).catch(() => null);
      if (!extra) throw e;
      return this.uma(endereco, mensagem, cert, [extra]);
    }
  }

  private uma(
    endereco: Pick<SefazEndereco, 'url' | 'operation' | 'method'>,
    mensagem: string,
    cert: Pick<Certificado, 'certPem' | 'chavePem'>,
    extraCa: string[],
  ): Promise<RespostaSefaz> {
    const url = new URL(endereco.url);
    const http = url.protocol === 'http:';
    if (http && !this.opts.permitirHttp)
      return Promise.reject(new SefazForaDoAr('Endereço da SEFAZ sem https recusado'));
    if (!http && url.protocol !== 'https:')
      return Promise.reject(new SefazForaDoAr('Endereço da SEFAZ inválido'));
    const body = Buffer.from(envelope(endereco, mensagem), 'utf8');
    const timeout = this.opts.timeoutMs ?? 20_000;
    const options: RequestOptions = {
      method: 'POST',
      headers: {
        'Content-Type': soapContentType(endereco),
        'Content-Length': body.length,
        'User-Agent': 'Comandou',
      },
      timeout,
      ...(http
        ? {}
        : {
            key: cert.chavePem,
            cert: cert.certPem,
            ca: this.opts.ca?.length
              ? [...rootCertificates, ...this.opts.ca, ...extraCa]
              : undefined,
            rejectUnauthorized: true,
            minVersion: 'TLSv1.2',
          }),
    };
    const started = Date.now();
    return new Promise<RespostaSefaz>((resolve, reject) => {
      let enviado = false;
      let fim = false;
      const falhar = (e: Error) => {
        if (fim) return;
        fim = true;
        reject(e);
      };
      const req = (http ? httpRequest : httpsRequest)(url, options, (res) => {
        const parts: Buffer[] = [];
        let size = 0;
        res.on('data', (c: Buffer) => {
          size += c.length;
          if (size > MAX_RESPOSTA) {
            req.destroy();
            falhar(new SefazSemResposta('Resposta grande demais da SEFAZ'));
            return;
          }
          parts.push(c);
        });
        res.on('end', () => {
          if (fim) return;
          const status = res.statusCode ?? 0;
          if (status === 404 || status === 410)
            return falhar(
              new SefazServicoDesativado(`Serviço da SEFAZ não encontrado (${status})`),
            );
          if (status >= 500 && !parts.length)
            return falhar(new SefazForaDoAr(`A SEFAZ respondeu com erro ${status}`));
          fim = true;
          resolve({
            status,
            corpo: Buffer.concat(parts).toString('utf8'),
            ms: Date.now() - started,
          });
        });
        res.on('error', () => falhar(new SefazSemResposta('A resposta da SEFAZ foi cortada')));
      });
      req.on('finish', () => {
        enviado = true;
      });
      // Tempo total (o `timeout` do Node só olha a conexão parada).
      const timer = setTimeout(() => {
        req.destroy();
        falhar(
          enviado
            ? new SefazSemResposta('A SEFAZ não respondeu a tempo')
            : new SefazForaDoAr('A SEFAZ não atendeu a conexão'),
        );
      }, timeout);
      req.on('close', () => clearTimeout(timer));
      req.on('timeout', () => req.destroy(new Error('timeout')));
      req.on('error', (err) => {
        // O motivo (certificado, DNS, recusa) vai na mensagem: ela aparece no Super Admin ›
        // Emissor fiscal › Estados; o restaurante vê os textos fixos do emissor.
        const motivo = netProblem(err);
        if (enviado)
          return falhar(new SefazSemResposta('A conexão com a SEFAZ caiu depois do envio'));
        const fora = new SefazForaDoAr(
          motivo
            ? `Não foi possível conectar na SEFAZ: ${motivo}`
            : 'Não foi possível conectar na SEFAZ',
        );
        falhar(Object.assign(fora, { codigoRede: netCode(err) ?? undefined }));
      });
      req.end(body);
    });
  }
}
