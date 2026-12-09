import { Inject, Injectable, Logger } from '@nestjs/common';
import { ENV, type Env } from '../config/env';
import { PlatformDb } from '../platform/platform-db.service';
import { lerTabelaNcm, paraBusca } from './ncm-tabela';

/** A tabela muda poucas vezes por ano: renova a cada 30 dias. */
const RENOVAR_MS = 30 * 24 * 3_600_000;
/** Download que falhou: espera uma hora antes de tentar de novo (em qualquer réplica). */
const ESPERA_ERRO_MS = 3_600_000;
const TIMEOUT_MS = 60_000;
const MAX_BYTES = 40 * 1024 * 1024;

export interface NcmAchado {
  code: string;
  description: string;
}

/**
 * Tabela NCM oficial guardada no banco da plataforma (`platform_ncm`), baixada do Siscomex pelo
 * próprio servidor (`NCM_TABLE_URL`) na primeira busca e renovada a cada 30 dias, sem travar a
 * busca: enquanto baixa, quem busca recebe o que já está guardado (ou nada, e a tela mostra os
 * NCM comuns do cardápio).
 */
@Injectable()
export class NcmService {
  private readonly logger = new Logger('Ncm');
  private baixando: Promise<void> | null = null;
  private conferidoEm = 0;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly db: PlatformDb,
  ) {}

  /** Busca por código (começo) ou por palavras da descrição (todas). */
  async search(term: string, limit = 40): Promise<NcmAchado[]> {
    if (!this.db.enabled) return [];
    this.renovarSePreciso();
    const digits = term.replace(/\D/g, '');
    if (digits.length >= 2 && digits.length === term.replace(/[\s.]/g, '').length) {
      return this.db
        .query<NcmAchado>(
          `SELECT code, description FROM platform_ncm WHERE code LIKE $1 ORDER BY code LIMIT $2`,
          [`${digits.slice(0, 8)}%`, limit],
        )
        .catch(() => []);
    }
    const words = paraBusca(term)
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 2)
      .slice(0, 5);
    if (!words.length) return [];
    const where = words.map((_, i) => `search LIKE $${i + 1}`).join(' AND ');
    return this.db
      .query<NcmAchado>(
        `SELECT code, description FROM platform_ncm WHERE ${where} ORDER BY length(description), code LIMIT $${words.length + 1}`,
        [...words.map((w) => `%${w.replace(/[%_\\]/g, '')}%`), limit],
      )
      .catch(() => []);
  }

  /** Situação da tabela (para o painel e os testes). */
  async status() {
    if (!this.db.enabled) return null;
    const [m] = await this.db.query<{
      version: string | null;
      rows: number;
      loaded_at: Date | null;
      tried_at: Date | null;
      last_error: string | null;
    }>(`SELECT version, rows, loaded_at, tried_at, last_error FROM platform_ncm_meta`);
    return m ?? null;
  }

  /** Começa o download se a tabela está vazia ou velha (no máximo uma conferência por minuto). */
  private renovarSePreciso() {
    if (this.baixando || Date.now() - this.conferidoEm < 60_000) return;
    this.conferidoEm = Date.now();
    this.baixando = this.renovar()
      .catch((e: unknown) => this.logger.warn(`tabela NCM não renovou: ${(e as Error).message}`))
      .finally(() => {
        this.baixando = null;
      });
  }

  /** Espera o download em andamento (os testes usam para não depender do tempo). */
  async aguardar() {
    this.conferidoEm = 0;
    this.renovarSePreciso();
    await this.baixando;
  }

  /**
   * Baixa e grava a tabela, se ela precisa (vazia ou com mais de 30 dias) e ninguém tentou há
   * pouco. A "vez" é tomada no banco: só uma réplica baixa de cada vez.
   */
  private async renovar() {
    const url = this.env.NCM_TABLE_URL;
    if (!url) return;
    const vez = await this.db.query(
      `UPDATE platform_ncm_meta SET tried_at = now()
        WHERE (loaded_at IS NULL OR loaded_at < now() - $1::interval)
          AND (tried_at IS NULL OR tried_at < now() - $2::interval)
        RETURNING id`,
      [`${RENOVAR_MS / 1000} seconds`, `${ESPERA_ERRO_MS / 1000} seconds`],
    );
    if (!vez.length) return;
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'Comandou' },
        redirect: 'follow',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const tamanho = Number(res.headers.get('content-length') ?? 0);
      if (tamanho > MAX_BYTES) throw new Error('arquivo grande demais');
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > MAX_BYTES) throw new Error('arquivo grande demais');
      // O Siscomex manda em UTF-8 (às vezes com BOM).
      const tabela = lerTabelaNcm(JSON.parse(buf.toString('utf8').replace(/^﻿/, '')));
      await this.db.tx(async (c) => {
        await c.query(`DELETE FROM platform_ncm`);
        for (let i = 0; i < tabela.linhas.length; i += 1000) {
          const parte = tabela.linhas.slice(i, i + 1000);
          await c.query(
            `INSERT INTO platform_ncm (code, description, search)
             SELECT * FROM unnest($1::text[], $2::text[], $3::text[])`,
            [
              parte.map((l) => l.code),
              parte.map((l) => l.description),
              parte.map((l) => paraBusca(l.description).slice(0, 1000)),
            ],
          );
        }
        await c.query(
          `UPDATE platform_ncm_meta SET version = $1, act = $2, rows = $3, loaded_at = now(),
                  last_error = NULL`,
          [
            tabela.versao?.slice(0, 200) ?? null,
            tabela.ato?.slice(0, 300) ?? null,
            tabela.linhas.length,
          ],
        );
      });
      this.logger.log(
        `tabela NCM: ${tabela.linhas.length} códigos (${tabela.versao ?? 'sem versão'})`,
      );
    } catch (e) {
      await this.db
        .query(`UPDATE platform_ncm_meta SET last_error = $1`, [(e as Error).message.slice(0, 300)])
        .catch(() => undefined);
      throw e;
    }
  }
}
