import { describe, expect, it } from 'vitest';
import { httpProblem, netCode, netProblem } from './net-problem';

const err = (code: string, cause?: unknown) => Object.assign(new Error('x'), { code, cause });

describe('netProblem: o motivo da conexão em português', () => {
  it('certificado de autoridade desconhecida (falta a cadeia da ICP-Brasil)', () => {
    expect(netProblem(err('UNABLE_TO_GET_ISSUER_CERT_LOCALLY'))).toBe(
      'o certificado de segurança do site é de uma autoridade que o servidor não conhece (UNABLE_TO_GET_ISSUER_CERT_LOCALLY)',
    );
  });

  it('acha o código dentro do cause (o safeFetch embrulha o erro)', () => {
    const wrapped = new Error('O site não respondeu', { cause: err('ECONNRESET') });
    expect(netCode(wrapped)).toBe('ECONNRESET');
    expect(netProblem(wrapped)).toMatch(/fechou a conexão no meio .*fora do Brasil/);
  });

  it('tempo esgotado pelo AbortSignal vira "não respondeu a tempo", sem código', () => {
    const e = Object.assign(new Error('aborted'), { name: 'AbortError' });
    expect(netProblem(e)).toBe('o site não respondeu a tempo');
  });

  it('DNS, recusa e erro TLS desconhecido', () => {
    expect(netProblem(err('ENOTFOUND'))).toMatch(/não achou o endereço/);
    expect(netProblem(err('ECONNREFUSED'))).toMatch(/recusou a conexão/);
    expect(netProblem(err('ERR_SSL_WRONG_VERSION_NUMBER'))).toMatch(/conexão segura/);
  });

  it('erro sem código conhecido não inventa motivo', () => {
    expect(netProblem(new Error('qualquer'))).toBeNull();
    expect(netProblem(err('EQUALQUER'))).toBeNull();
    expect(netProblem(null)).toBeNull();
  });

  it('respostas HTTP', () => {
    expect(httpProblem(403)).toMatch(/recusou o acesso \(erro 403\)/);
    expect(httpProblem(404)).toMatch(/não existe mais/);
    expect(httpProblem(503)).toMatch(/com problema \(erro 503\)/);
  });
});
