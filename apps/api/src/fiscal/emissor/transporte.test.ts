import { createServer as createHttp, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer as createHttps } from 'node:https';
import type { AddressInfo } from 'node:net';
import type { TLSSocket } from 'node:tls';
import { afterEach, describe, expect, it } from 'vitest';
import { pfxDeTeste, servidorDeTeste } from '../../../test/emissor-apoio';
import { abrirPfx } from './assinatura';
import {
  SefazForaDoAr,
  SefazSemResposta,
  SefazServicoDesativado,
  TransporteHttps,
} from './transporte';

const cert = abrirPfx(pfxDeTeste(), 'senha-teste');
const OP = { operation: 'NFeStatusServico4', method: 'nfeStatusServicoNF' };
const fechar: (() => void)[] = [];
afterEach(() => {
  while (fechar.length) fechar.pop()!();
});

type Handler = (req: IncomingMessage, res: ServerResponse, corpo: string) => void;
const lerCorpo = (req: IncomingMessage) =>
  new Promise<string>((resolve) => {
    const parts: Buffer[] = [];
    req.on('data', (c: Buffer) => parts.push(c));
    req.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
  });

async function http(handler: Handler): Promise<string> {
  const s = createHttp(async (req, res) => handler(req, res, await lerCorpo(req)));
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  fechar.push(() => {
    s.closeAllConnections();
    s.close();
  });
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}/ws`;
}

describe('transporte até a SEFAZ', () => {
  it('TLS mútuo: o certificado do restaurante vai na conexão e o do servidor é conferido', async () => {
    const tls = servidorDeTeste();
    let titular = '';
    let contentType = '';
    let corpo = '';
    const s = createHttps(
      { key: tls.key, cert: tls.cert, requestCert: true, rejectUnauthorized: false },
      async (req, res) => {
        titular = String((req.socket as TLSSocket).getPeerCertificate().subject?.CN ?? '');
        contentType = String(req.headers['content-type']);
        corpo = await lerCorpo(req);
        res.writeHead(200, { 'Content-Type': 'application/soap+xml' }).end('<ok/>');
      },
    );
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    fechar.push(() => s.close());
    const url = `https://localhost:${(s.address() as AddressInfo).port}/ws`;

    const r = await new TransporteHttps({ ca: [tls.cert] }).enviar(
      { ...OP, url },
      '<consStatServ/>',
      cert,
    );
    expect(r).toMatchObject({ status: 200, corpo: '<ok/>' });
    expect(titular).toBe('EMPRESA TESTE LTDA:12345678000195');
    expect(contentType).toContain(
      'action="http://www.portalfiscal.inf.br/nfe/wsdl/NFeStatusServico4/nfeStatusServicoNF"',
    );
    expect(corpo).toContain('<consStatServ/>');

    // Sem a autoridade do servidor a conexão é recusada: a verificação nunca é desligada.
    await expect(new TransporteHttps().enviar({ ...OP, url }, '<x/>', cert)).rejects.toBeInstanceOf(
      SefazForaDoAr,
    );
  });

  it('http só com permissão (SEFAZ simulada)', async () => {
    const url = await http((_q, res) => res.end('<ok/>'));
    await expect(new TransporteHttps().enviar({ ...OP, url }, '<x/>', cert)).rejects.toThrow(
      'sem https',
    );
    expect(
      (await new TransporteHttps({ permitirHttp: true }).enviar({ ...OP, url }, '<x/>', cert))
        .corpo,
    ).toBe('<ok/>');
  });

  it('sem resposta depois do envio: SemResposta (consultar antes de reenviar)', async () => {
    const url = await http(() => undefined);
    const t = new TransporteHttps({ permitirHttp: true, timeoutMs: 300 });
    await expect(t.enviar({ ...OP, url }, '<x/>', cert)).rejects.toBeInstanceOf(SefazSemResposta);
  });

  it('conexão recusada: ForaDoAr (a nota não chegou)', async () => {
    const url = await http((_q, res) => res.end());
    fechar.pop()!();
    const t = new TransporteHttps({ permitirHttp: true, timeoutMs: 2000 });
    await expect(t.enviar({ ...OP, url }, '<x/>', cert)).rejects.toBeInstanceOf(SefazForaDoAr);
  });

  it('404 vira serviço desativado; 5xx vazio é fora do ar; 5xx com Fault volta para ler', async () => {
    const t = new TransporteHttps({ permitirHttp: true });
    const u404 = await http((_q, res) => res.writeHead(404).end('nada'));
    await expect(t.enviar({ ...OP, url: u404 }, '<x/>', cert)).rejects.toBeInstanceOf(
      SefazServicoDesativado,
    );
    const u503 = await http((_q, res) => res.writeHead(503).end());
    await expect(t.enviar({ ...OP, url: u503 }, '<x/>', cert)).rejects.toBeInstanceOf(
      SefazForaDoAr,
    );
    const u500 = await http((_q, res) => res.writeHead(500).end('<Fault/>'));
    expect(await t.enviar({ ...OP, url: u500 }, '<x/>', cert)).toMatchObject({
      status: 500,
      corpo: '<Fault/>',
    });
  });
});
