/**
 * Por que uma conexão de saída falhou, em português, a partir do código que o Node põe no erro
 * (e nos `cause` dele). Serve para a tela dizer o motivo de verdade em vez de "não respondeu":
 * na leitura diária do Emissor fiscal todas as falhas apareciam como "fora do ar" (0.380), e o
 * motivo real (certificado da ICP-Brasil, bloqueio, DNS) era o que decidia o conserto.
 *
 * Só texto fixo daqui e o código do Node: nunca a mensagem crua da biblioteca.
 */

const TEXTS: Record<string, string> = {
  ENOTFOUND: 'o servidor não achou o endereço do site (DNS)',
  EAI_AGAIN: 'o servidor não conseguiu consultar o endereço do site (DNS)',
  ECONNREFUSED: 'o site recusou a conexão',
  ECONNRESET:
    'o site fechou a conexão no meio (costuma ser bloqueio de acesso de fora do Brasil ou firewall)',
  EPIPE: 'o site fechou a conexão no meio',
  ETIMEDOUT: 'o site não respondeu a tempo',
  ESOCKETTIMEDOUT: 'o site não respondeu a tempo',
  ABORT_ERR: 'o site não respondeu a tempo',
  UND_ERR_CONNECT_TIMEOUT: 'o site não respondeu a tempo',
  EHOSTUNREACH: 'o servidor não tem caminho até o site (rede)',
  ENETUNREACH: 'o servidor não tem caminho até o site (rede)',
  UNABLE_TO_GET_ISSUER_CERT_LOCALLY:
    'o certificado de segurança do site é de uma autoridade que o servidor não conhece',
  UNABLE_TO_GET_ISSUER_CERT:
    'o certificado de segurança do site é de uma autoridade que o servidor não conhece',
  UNABLE_TO_VERIFY_LEAF_SIGNATURE:
    'o certificado de segurança do site é de uma autoridade que o servidor não conhece',
  SELF_SIGNED_CERT_IN_CHAIN:
    'o certificado de segurança do site é de uma autoridade que o servidor não conhece',
  DEPTH_ZERO_SELF_SIGNED_CERT: 'o site usa um certificado de segurança feito por ele mesmo',
  CERT_UNTRUSTED: 'o certificado de segurança do site não é confiável',
  CERT_HAS_EXPIRED: 'o certificado de segurança do site venceu',
  CERT_NOT_YET_VALID: 'o certificado de segurança do site ainda não vale (confira o relógio)',
  ERR_TLS_CERT_ALTNAME_INVALID: 'o certificado de segurança do site é de outro endereço',
  EPROTO: 'o site recusou a conexão segura (TLS)',
};

/** Os códigos que dizem "certificado de autoridade desconhecida" (falta a cadeia). */
export const UNKNOWN_CA_CODES = new Set([
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'UNABLE_TO_GET_ISSUER_CERT',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'SELF_SIGNED_CERT_IN_CHAIN',
]);

/** O primeiro código conhecido no erro ou nos `cause` dele (até 5 níveis). */
export function netCode(err: unknown): string | null {
  let e: unknown = err;
  for (let i = 0; i < 5 && e && typeof e === 'object'; i++) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === 'string') {
      if (TEXTS[code]) return code;
      if (/^ERR_SSL_/.test(code)) return code;
    }
    const name = (e as { name?: unknown }).name;
    if (name === 'TimeoutError' || name === 'AbortError') return 'ABORT_ERR';
    e = (e as { cause?: unknown }).cause;
  }
  return null;
}

/** "o site recusou a conexão (ECONNREFUSED)", ou null quando o erro não diz o motivo. */
export function netProblem(err: unknown): string | null {
  const code = netCode(err);
  if (!code) return null;
  const text = TEXTS[code] ?? 'o site recusou a conexão segura (TLS)';
  return code === 'ABORT_ERR' ? text : `${text} (${code})`;
}

/** Resposta HTTP de erro em português (página oficial ou serviço). */
export function httpProblem(status: number): string {
  if (status === 403)
    return 'o site recusou o acesso (erro 403): pode ser bloqueio de servidores de fora do Brasil ou de robôs';
  if (status === 404 || status === 410) return `a página não existe mais (erro ${status})`;
  if (status === 429) return 'o site pediu para esperar (erro 429, acessos demais)';
  if (status >= 500) return `o site está com problema (erro ${status})`;
  return `a página respondeu com erro ${status}`;
}
