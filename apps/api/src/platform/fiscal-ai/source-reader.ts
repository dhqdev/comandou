import { Injectable } from '@nestjs/common';
import { safeFetch } from '../../common/safe-fetch';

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
 * Baixa as páginas oficiais da leitura diária. Sempre pelo `safeFetch` (só endereço público,
 * portas 80/443, tamanho medido depois de descompactar, sem seguir para rede interna). Os testes
 * trocam esta classe por uma que devolve páginas prontas.
 */
@Injectable()
export class FiscalSourceReader {
  async read(url: string): Promise<SourcePage> {
    try {
      const r = await safeFetch(url, {
        maxBytes: MAX_BYTES,
        truncate: true,
        timeoutMs: 25_000,
        accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
      });
      if (r.status >= 400) return { ok: false, error: `a página respondeu com erro ${r.status}` };
      if (!/html|text|xml/i.test(r.contentType) && r.contentType)
        return { ok: false, error: 'a página não veio em HTML' };
      return { ok: true, html: decodePage(r.body, r.contentType) };
    } catch {
      return { ok: false, error: 'a página não respondeu (fora do ar ou recusou a conexão)' };
    }
  }
}
