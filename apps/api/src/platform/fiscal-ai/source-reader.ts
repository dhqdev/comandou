import { Injectable } from '@nestjs/common';
import { httpProblem, netProblem } from '../../common/net-problem';
import { safeFetch, SafeFetchError } from '../../common/safe-fetch';
import { icpBrasilCa } from '../../fiscal/emissor/icp-brasil';

export type SourcePage = { ok: true; html: string } | { ok: false; error: string };

/** Página oficial maior que isto fica só com o começo (onde estão os avisos novos). */
const MAX_BYTES = 3_000_000;

/** "text/html; charset=ISO-8859-1" → o decodificador certo (os portais antigos não são UTF-8). */
export function decodePage(body: Buffer, contentType: string): string {
  const cs = /charset=["']?([\w-]+)/i.exec(contentType)?.[1]?.toLowerCase();
  const meta = cs
    ? null
    : /<meta[^>]+charset=["']?([\w-]+)/i.exec(body.subarray(0, 2048).toString('latin1'))?.[1];
  const charset = (cs ?? meta ?? 'utf-8').toLowerCase();
  try {
    return new TextDecoder(charset === 'iso-8859-1' ? 'windows-1252' : charset).decode(body);
  } catch {
    return body.toString('utf8');
  }
}

/**
 * Baixa uma página oficial. Sempre pelo `safeFetch` (só endereço público, portas 80/443, tamanho
 * medido depois de descompactar, sem seguir para rede interna), com a cadeia da ICP-Brasil somada
 * às autoridades de sempre: o Portal SVRS e o Portal Nacional usam certificado da ICP-Brasil, que
 * não vem no Node (0.380: as 5 páginas apareciam "fora do ar" no servidor de produção).
 * Quando não abre, o erro diz o motivo de verdade (certificado, DNS, bloqueio, tempo).
 */
export async function readOfficialPage(url: string, ca: string[]): Promise<SourcePage> {
  try {
    const r = await safeFetch(url, {
      maxBytes: MAX_BYTES,
      truncate: true,
      timeoutMs: 25_000,
      accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
      ca,
    });
    if (r.status >= 400) return { ok: false, error: httpProblem(r.status) };
    if (!/html|text|xml/i.test(r.contentType) && r.contentType)
      return { ok: false, error: 'a página não veio em HTML' };
    return { ok: true, html: decodePage(r.body, r.contentType) };
  } catch (e) {
    const why = netProblem(e);
    if (why) return { ok: false, error: why };
    if (e instanceof SafeFetchError && /não é de um site público/.test(e.message))
      return { ok: false, error: 'o endereço aponta para a rede interna (recusado)' };
    return { ok: false, error: 'a página não respondeu (motivo não informado pela conexão)' };
  }
}

/** As páginas da leitura diária. Os testes trocam esta classe por uma que devolve páginas prontas. */
@Injectable()
export class FiscalSourceReader {
  read(url: string): Promise<SourcePage> {
    return readOfficialPage(url, icpBrasilCa());
  }
}
