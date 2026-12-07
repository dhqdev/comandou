/**
 * Erro com cara de sistema nunca chega na tela (0.352, pedido do David: "qualquer erro que der no
 * sistema, absolutamente tudo, quero que seja tratado e não jogue um erro na tela do usuário, mas
 * de uma forma bonita e entendível").
 *
 * As mensagens que o Comandou escreve (em português, "Caixa fechado", "PIN incorreto") passam
 * como estão. O que vem do navegador, de biblioteca ou de um erro de programação ("Failed to
 * fetch", "Cannot read properties of undefined", "Erro 502", "Unexpected token <") vira uma frase
 * que diz o que aconteceu e o que fazer. Usado pelo cliente da API, pelos avisos (toast) e pelo
 * quadro de erro (Alert), então vale para as telas que mostram `e.message` direto.
 */

export const GENERIC_ERROR = 'Algo não deu certo. Tente de novo em instantes.';
export const NETWORK_ERROR = 'Sem conexão com o servidor. Confira a internet e tente de novo.';

/** Frase por situação da resposta, quando o servidor não mandou uma mensagem que sirva. */
export function messageForStatus(status: number): string {
  if (status === 0) return NETWORK_ERROR;
  if (status === 401) return 'Sua sessão acabou. Entre de novo para continuar.';
  if (status === 403) return 'Você não tem permissão para fazer isso.';
  if (status === 404) return 'Não encontramos o que você procurou. Pode ter sido apagado.';
  if (status === 408) return 'A resposta demorou demais. Tente de novo.';
  if (status === 409) return 'Isso mudou enquanto você mexia. Atualize e tente de novo.';
  if (status === 413) return 'O arquivo ou o envio é grande demais.';
  if (status === 429) return 'Muitas tentativas seguidas. Espere um pouco e tente de novo.';
  if (status === 502 || status === 503 || status === 504)
    return 'O sistema está atualizando ou demorando para responder. Tente de novo em instantes.';
  if (status >= 500)
    return 'Algo deu errado do nosso lado. Tente de novo em instantes; se continuar, fale com o suporte.';
  return 'Algum dado não está certo. Confira e tente de novo.';
}

/** Falha de rede do navegador (cada um escreve de um jeito). */
const NETWORK =
  /^(Failed to fetch|NetworkError|Load failed|Network request failed|The network connection was lost|net::|ERR_|The Internet connection appears to be offline|A conexão de rede foi perdida|fetch failed)/i;

/** Texto técnico: erro de programação, de biblioteca ou em inglês. */
const TECHNICAL = new RegExp(
  [
    '^(TypeError|SyntaxError|ReferenceError|RangeError|EvalError|URIError|AbortError|DOMException|InvalidStateError|NotAllowedError|QuotaExceededError|SecurityError|ChunkLoadError)\\b',
    'Cannot read propert',
    'Cannot set propert',
    'is not a function',
    'is not defined',
    'is not iterable',
    'is null',
    'is undefined',
    'undefined is not',
    'null is not',
    'Unexpected (token|end of JSON)',
    'JSON\\.parse',
    'in JSON at position',
    'Maximum call stack',
    'dynamically imported module',
    'Importing a module script failed',
    '^Erro \\d{3}$',
    '^Error\\b',
    '^\\[object ',
    '^undefined$',
    '^null$',
    '^(Internal Server Error|Bad Gateway|Service Unavailable|Gateway Timeout|Not Found|Forbidden|Unauthorized|Bad Request|Too Many Requests)$',
    'ThrottlerException',
    'Cannot (GET|POST|PUT|PATCH|DELETE) /',
    'The operation was aborted',
    'signal is aborted',
  ].join('|'),
  'i',
);

/** A frase que a pessoa lê para este texto de erro. */
export function friendlyText(text: unknown): string {
  if (typeof text !== 'string') return GENERIC_ERROR;
  const t = text.trim();
  if (!t) return GENERIC_ERROR;
  if (NETWORK.test(t)) return NETWORK_ERROR;
  const status = /^Erro (\d{3})$/.exec(t);
  if (status) return messageForStatus(Number(status[1]));
  if (TECHNICAL.test(t)) return GENERIC_ERROR;
  return text;
}

/** A frase para um erro pego num `catch`. */
export function friendlyError(e: unknown): string {
  if (e instanceof Error) return friendlyText(e.message);
  if (typeof e === 'string') return friendlyText(e);
  return GENERIC_ERROR;
}
