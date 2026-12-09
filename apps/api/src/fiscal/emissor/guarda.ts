import { createHash } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { one, q } from '../../common/sql';
import type { Tx } from '../../database/database.service';

/**
 * Banco do emissor próprio: numeração (sequência por restaurante, modelo, ambiente e série, com
 * os números recusados pela SEFAZ voltando para a próxima nota) e a guarda do XML por 5 anos.
 * Tudo dentro da transação do restaurante (RLS).
 */

export type Modelo = 'nfce' | 'nfe';
export type Ambiente = 'homologacao' | 'producao';

export interface Serie {
  tenantId: string;
  kind: Modelo;
  environment: Ambiente;
  series: number;
}

/** Série do emissor próprio: separada da Focus (série 1) para nunca repetir número. */
export const SERIE_PROPRIA = 2;

/**
 * Próximo número da série. Primeiro um número que a SEFAZ recusou sem registrar (o menor);
 * senão a sequência. A linha fica travada até o fim da transação: grave a nota (com a chave)
 * nela mesma e faça o COMMIT antes de chamar a SEFAZ.
 */
export async function proximoNumero(tx: Tx, s: Serie): Promise<number> {
  const livre = await one<{ number: number }>(
    tx,
    `DELETE FROM fiscal_number_pool p
      WHERE (p.tenant_id, p.kind, p.environment, p.series, p.number) IN (
        SELECT tenant_id, kind, environment, series, number FROM fiscal_number_pool
         WHERE tenant_id = $1 AND kind = $2 AND environment = $3 AND series = $4
         ORDER BY number LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING p.number`,
    [s.tenantId, s.kind, s.environment, s.series],
  );
  if (livre) return livre.number;
  const r = await one<{ number: number }>(
    tx,
    `INSERT INTO fiscal_numbering (tenant_id, kind, environment, series, next_number)
     VALUES ($1, $2, $3, $4, 2)
     ON CONFLICT (tenant_id, kind, environment, series)
     DO UPDATE SET next_number = fiscal_numbering.next_number + 1, updated_at = now()
     RETURNING next_number - 1 AS number`,
    [s.tenantId, s.kind, s.environment, s.series],
  );
  const n = r!.number;
  if (n > 999_999_999) throw new Error('A série chegou ao último número: use outra série.');
  return n;
}

/**
 * Devolve o número de uma nota que a SEFAZ recusou SEM registrar (rejeição do lote ou da nota).
 * Nunca use para nota autorizada, denegada, em duplicidade ou sem resposta.
 */
export async function devolverNumero(tx: Tx, s: Serie, number: number): Promise<void> {
  await q(
    tx,
    `INSERT INTO fiscal_number_pool (tenant_id, kind, environment, series, number)
     VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
    [s.tenantId, s.kind, s.environment, s.series, number],
  );
}

/**
 * A rejeição deixa o número livre? Só quando a SEFAZ recusou sem registrar a nota: autorizada
 * (100/150), denegada (110/301/302/303), duplicidade (204/539), SEFAZ parada (108/109, a nota
 * segue em contingência com o mesmo número), erro interno (999) e qualquer dúvida ficam de fora.
 */
export function numeroFicaLivre(cStat: string): boolean {
  if (!/^\d{3,4}$/.test(cStat)) return false;
  const n = Number(cStat);
  if ([100, 150, 110, 301, 302, 303, 204, 539, 103, 104, 105, 108, 109, 999].includes(n))
    return false;
  return n >= 200;
}

/** Fim da guarda: 5 anos contados do primeiro dia do ano seguinte ao da nota (CTN, art. 173). */
export function guardarAte(emitidaEm: Date): string {
  const ano = Number(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric' }).format(
      emitidaEm,
    ),
  );
  return `${ano + 5}-12-31`;
}

export type TipoXml = 'signed' | 'proc' | 'event' | 'void';

export interface XmlParaGuardar {
  tenantId: string;
  kind: TipoXml;
  documentId?: string | null;
  voidId?: string | null;
  accessKey?: string | null;
  eventType?: string | null;
  sequence?: number | null;
  xml: string;
  /** Data da nota (conta o prazo de guarda). */
  emitidaEm: Date;
}

/**
 * Guarda um XML (compactado). O nfeProc e cada evento entram uma vez só: repetir devolve o que
 * já estava guardado em vez de duplicar.
 */
export async function guardarXml(tx: Tx, x: XmlParaGuardar): Promise<string> {
  const raw = Buffer.from(x.xml, 'utf8');
  const r = await one<{ id: string }>(
    tx,
    `INSERT INTO fiscal_xml (tenant_id, document_id, void_id, kind, access_key, event_type, sequence,
                             xml_gz, sha256, size, keep_until)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     ON CONFLICT DO NOTHING RETURNING id`,
    [
      x.tenantId,
      x.documentId ?? null,
      x.voidId ?? null,
      x.kind,
      x.accessKey ?? null,
      x.eventType ?? null,
      x.sequence ?? null,
      gzipSync(raw, { level: 9 }),
      createHash('sha256').update(raw).digest(),
      raw.length,
      guardarAte(x.emitidaEm),
    ],
  );
  if (r) return r.id;
  const antes = await one<{ id: string }>(
    tx,
    `SELECT id FROM fiscal_xml
      WHERE document_id = $1 AND kind = $2
        AND event_type IS NOT DISTINCT FROM $3 AND sequence IS NOT DISTINCT FROM $4
      ORDER BY created_at LIMIT 1`,
    [x.documentId ?? null, x.kind, x.eventType ?? null, x.sequence ?? null],
  );
  return antes!.id;
}

/** Abre um XML guardado e confere que não mudou (SHA-256). */
function abrir(r: { xml_gz: Buffer; sha256: Buffer }): string {
  const raw = gunzipSync(r.xml_gz);
  if (!createHash('sha256').update(raw).digest().equals(r.sha256))
    throw new Error('XML guardado não confere com o resumo: arquivo corrompido');
  return raw.toString('utf8');
}

/** O XML mais recente de um tipo para a nota (o nfeProc é o que vale para o contador). */
export async function lerXml(
  tx: Tx,
  documentId: string,
  kind: TipoXml = 'proc',
  /** Só o desta chave (a nota pode ter tido outra chave antes: contingência com outro número). */
  accessKey?: string | null,
): Promise<string | null> {
  const r = await one<{ xml_gz: Buffer; sha256: Buffer }>(
    tx,
    `SELECT xml_gz, sha256 FROM fiscal_xml WHERE document_id = $1 AND kind = $2
        AND ($3::text IS NULL OR access_key = $3)
      ORDER BY created_at DESC LIMIT 1`,
    [documentId, kind, accessKey ?? null],
  );
  return r ? abrir(r) : null;
}

/** Todas as versões de um tipo para a nota e a chave, da mais nova para a mais antiga. */
export async function lerVersoes(
  tx: Tx,
  documentId: string,
  kind: TipoXml,
  accessKey: string,
): Promise<string[]> {
  const rows = await q<{ xml_gz: Buffer; sha256: Buffer }>(
    tx,
    `SELECT xml_gz, sha256 FROM fiscal_xml WHERE document_id = $1 AND kind = $2 AND access_key = $3
      ORDER BY created_at DESC`,
    [documentId, kind, accessKey],
  );
  return rows.map(abrir);
}

/** Os XMLs dos eventos da nota (cancelamento e cartas de correção), na ordem. */
export async function lerEventos(
  tx: Tx,
  documentId: string,
): Promise<{ eventType: string; sequence: number; xml: string }[]> {
  const rows = await q<{ event_type: string; sequence: number; xml_gz: Buffer; sha256: Buffer }>(
    tx,
    `SELECT event_type, sequence, xml_gz, sha256 FROM fiscal_xml
      WHERE document_id = $1 AND kind = 'event' ORDER BY created_at`,
    [documentId],
  );
  return rows.map((r) => ({ eventType: r.event_type, sequence: r.sequence, xml: abrir(r) }));
}
