import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

/** Formato único de erro. Erros inesperados não vazam mensagem/stack ao cliente. */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('HttpExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const payload: Record<string, unknown> =
        typeof body === 'string' ? { message: body } : { ...(body as Record<string, unknown>) };
      // Mensagem padrão do Nest ou de biblioteca (em inglês, técnica) vira uma frase clara.
      payload.message = friendlyHttpMessage(status, payload.message);
      res.status(status).json({ statusCode: status, ...payload, path: req.originalUrl });
      return;
    }
    // Erro do leitor do corpo (body-parser/http-errors): corpo grande, JSON quebrado, charset ou
    // compressão inválidos. É erro de quem mandou (4xx), não do servidor; mensagem própria, sem
    // repetir o que o leitor disse.
    const client = exception as { status?: unknown; expose?: unknown; type?: unknown } | null;
    if (
      client &&
      client.expose === true &&
      typeof client.status === 'number' &&
      client.status >= 400 &&
      client.status < 500
    ) {
      const status = client.status;
      const message =
        status === 413
          ? 'O envio é grande demais'
          : status === 415
            ? 'Formato de envio não aceito'
            : 'Dados inválidos';
      res.status(status).json({ statusCode: status, message, path: req.originalUrl });
      return;
    }
    // Violações de integridade do Postgres viram 4xx claros (sem expor detalhes do banco).
    const pgCode = (exception as { code?: string } | null)?.code;
    const mapped: Record<string, [number, string]> = {
      '23505': [409, 'Já existe um cadastro com esses dados'],
      '23503': [422, 'Este registro está ligado a outro que não existe mais. Atualize a tela'],
      '23514': [422, 'Algum valor está fora do permitido. Confira os campos'],
      '40001': [409, 'Outra pessoa mexeu nisso ao mesmo tempo. Tente de novo'],
      '40P01': [409, 'Outra pessoa mexeu nisso ao mesmo tempo. Tente de novo'],
    };
    if (pgCode && mapped[pgCode]) {
      const [status, message] = mapped[pgCode];
      res.status(status).json({ statusCode: status, message, path: req.originalUrl });
      return;
    }
    // Banco lento ou cheio (consulta cancelada pelo tempo limite, sem conexão livre): é passageiro.
    // 503 diz ao app que pode tentar de novo, e o erro de um restaurante não vira "erro interno".
    if (isDatabaseBusy(exception)) {
      this.logger.warn(
        `banco ocupado em ${req.method} ${req.originalUrl}: ${(exception as Error).message}`,
      );
      res.status(HttpStatus.SERVICE_UNAVAILABLE).json({
        statusCode: 503,
        message: 'O sistema está demorando para responder. Tente de novo em instantes.',
        path: req.originalUrl,
      });
      return;
    }
    this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      statusCode: 500,
      message: INTERNAL_MESSAGE,
      path: req.originalUrl,
    });
  }
}

/** Erros passageiros do banco: tempo limite da consulta, pool sem conexão livre, banco fora. */
export function isDatabaseBusy(e: unknown): boolean {
  const err = e as { code?: string; message?: string } | null;
  if (!err) return false;
  // 57014 = query_canceled (statement_timeout); 57P01/57P03 = banco reiniciando.
  if (err.code === '57014' || err.code === '57P01' || err.code === '57P03') return true;
  if (err.code === 'ECONNREFUSED' || err.code === 'ECONNRESET') return true;
  const m = err.message ?? '';
  return (
    m.includes('timeout exceeded when trying to connect') ||
    m.includes('Connection terminated due to connection timeout') ||
    m.includes('Query read timeout')
  );
}

/** O que a pessoa lê quando algo falhou do lado do servidor (o detalhe fica só no log). */
export const INTERNAL_MESSAGE =
  'Algo deu errado do nosso lado. Tente de novo em instantes; se continuar, fale com o suporte.';

/** Frase clara para cada situação, quando a mensagem que veio não serve para a pessoa. */
const BY_STATUS: Record<number, string> = {
  400: 'Algum dado não está certo. Confira e tente de novo',
  401: 'Sua sessão acabou. Entre de novo para continuar',
  403: 'Você não tem permissão para fazer isso',
  404: 'Não encontramos o que você procurou. Pode ter sido apagado',
  405: 'Esta ação não está disponível aqui',
  408: 'A resposta demorou demais. Tente de novo',
  409: 'Isso mudou enquanto você mexia. Atualize e tente de novo',
  413: 'O envio é grande demais',
  415: 'Formato de envio não aceito',
  422: 'Algum dado não está certo. Confira e tente de novo',
  429: 'Muitas tentativas seguidas. Espere um pouco e tente de novo',
  500: INTERNAL_MESSAGE,
  501: 'Isto ainda não está configurado',
  502: 'O sistema está atualizando. Tente de novo em instantes',
  503: 'O sistema está demorando para responder. Tente de novo em instantes',
  504: 'O sistema está demorando para responder. Tente de novo em instantes',
};

/**
 * Mensagens padrão do Nest, do validador e de bibliotecas (inglês, nome de classe, caminho da
 * rota): nunca chegam assim na tela.
 */
const TECHNICAL =
  /^(Cannot (GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) |Validation failed|ThrottlerException|Too Many Requests|Forbidden resource|Unauthorized|Forbidden|Not Found|Bad Request|Conflict|Unprocessable Entity|Internal Server Error|Payload Too Large|Unsupported Media Type|Method Not Allowed|Request Timeout|Not Implemented|Service Unavailable|Bad Gateway|Gateway Timeout|Http Exception|[A-Z][A-Za-z]+Exception\b|Unexpected token|request entity too large)/i;

export function friendlyHttpMessage(status: number, message: unknown): unknown {
  const fallback = BY_STATUS[status] ?? (status >= 500 ? INTERNAL_MESSAGE : BY_STATUS[400]);
  if (Array.isArray(message)) {
    // class-validator manda uma lista em inglês; o Zod do projeto manda `issues` à parte.
    return message.every((m) => typeof m === 'string' && !TECHNICAL.test(m) && /[à-úç]/i.test(m))
      ? message
      : fallback;
  }
  if (typeof message !== 'string' || !message.trim()) return fallback;
  return TECHNICAL.test(message.trim()) ? fallback : message;
}
