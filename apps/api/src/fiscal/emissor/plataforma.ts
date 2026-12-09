import { Inject, Injectable, Logger } from '@nestjs/common';
import { open } from '../../common/secret-box';
import { ENV, type Env } from '../../config/env';
import { PlatformDb } from '../../platform/platform-db.service';
import type { RespTecXml } from './nfe-xml';
import { SEGREDO } from './segredos';

/** Configuração do emissor que vale para todos os restaurantes (Super Admin › Emissor fiscal). */
export interface EmissorPlataforma {
  /** Desligado: ninguém passa para o emissor do Comandou (quem já está segue emitindo). */
  enabled: boolean;
  /** Emissor de quem configura a nota fiscal pela primeira vez. */
  defaultProvider: 'focus' | 'comandou';
  /** Série dada ao restaurante na troca para o emissor do Comandou. */
  series: number;
  respTec: { cnpj: string; contato: string; email: string; fone: string } | null;
}

const DESLIGADO: EmissorPlataforma = {
  enabled: false,
  defaultProvider: 'focus',
  series: 2,
  respTec: null,
};
const CACHE_MS = 60_000;

/** Resultado de uma rodada da consulta da SEFAZ (Emissor fiscal › Estados › Conferir agora). */
export interface ConferenciaSefaz {
  /** Estados e modelos consultados. */
  checked: number;
  /** Quantos responderam fora do ar ou com o serviço desativado. */
  down: number;
}

interface Row {
  enabled: boolean;
  default_provider: 'focus' | 'comandou';
  series: number;
  resp_cnpj: string | null;
  resp_contact: string | null;
  resp_email: string | null;
  resp_phone: string | null;
}

/**
 * Leitura da configuração da plataforma pelo lado do restaurante (emissor e tela fiscal), com
 * um minuto de memória. O CSRT só é aberto na hora de montar a nota e nunca sai daqui.
 * Sem o banco da plataforma (testes antigos, linha de comando), o emissor fica desligado.
 */
@Injectable()
export class EmissorDaPlataforma {
  private readonly logger = new Logger('EmissorPlataforma');
  private cache: { at: number; v: EmissorPlataforma } | null = null;
  private csrtCache = new Map<string, { at: number; v: { id: string; codigo: string } | null }>();
  private datasCache: { at: number; v: Map<string, string> } | null = null;
  private conferir: (() => Promise<ConferenciaSefaz>) | null = null;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly db: PlatformDb,
  ) {}

  /** Esquece o que leu (o Super Admin acabou de salvar). */
  esquecer() {
    this.cache = null;
    this.csrtCache.clear();
    this.datasCache = null;
  }

  /**
   * Data de produção (AAAA-MM-DD) de uma mudança do calendário fiscal (Super Admin › Emissor
   * fiscal › Atualizações), pela `emitter_key`. A daily atualiza a tabela; o emissor lê daqui,
   * nunca de uma data fixa no código. `padrao` só vale se a tabela não abrir.
   */
  async dataDeProducao(chave: string, padrao: string): Promise<string> {
    if (!this.db.enabled) return padrao;
    if (!this.datasCache || Date.now() - this.datasCache.at >= CACHE_MS) {
      try {
        const rows = await this.db.query<{ emitter_key: string; production_at: string | null }>(
          `SELECT emitter_key, to_char(production_at, 'YYYY-MM-DD') AS production_at
             FROM platform_fiscal_calendar WHERE emitter_key IS NOT NULL`,
        );
        const v = new Map<string, string>();
        for (const r of rows) if (r.production_at) v.set(r.emitter_key, r.production_at);
        this.datasCache = { at: Date.now(), v };
      } catch (err) {
        this.logger.warn(`calendário fiscal não abriu: ${(err as Error).message}`);
        return this.datasCache?.v.get(chave) ?? padrao;
      }
    }
    return this.datasCache.v.get(chave) ?? padrao;
  }

  /** O lado do emissor registra a consulta da SEFAZ (o painel chama pelo "Conferir agora"). */
  aoConferirSefaz(fn: () => Promise<ConferenciaSefaz>) {
    this.conferir = fn;
  }

  /** Consulta agora a SEFAZ dos estados com restaurante no emissor do Comandou. */
  async conferirSefaz(): Promise<ConferenciaSefaz> {
    return this.conferir ? this.conferir() : { checked: 0, down: 0 };
  }

  async config(): Promise<EmissorPlataforma> {
    if (!this.db.enabled) return DESLIGADO;
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache.v;
    try {
      const [r] = await this.db.query<Row>(
        `SELECT enabled, default_provider, series, resp_cnpj, resp_contact, resp_email, resp_phone
           FROM platform_fiscal_emitter LIMIT 1`,
      );
      const v: EmissorPlataforma = r
        ? {
            enabled: r.enabled,
            defaultProvider: r.default_provider,
            series: r.series,
            respTec:
              r.resp_cnpj && r.resp_contact && r.resp_email && r.resp_phone
                ? {
                    cnpj: r.resp_cnpj,
                    contato: r.resp_contact,
                    email: r.resp_email,
                    fone: r.resp_phone,
                  }
                : null,
          }
        : DESLIGADO;
      this.cache = { at: Date.now(), v };
      return v;
    } catch (err) {
      this.logger.warn(`configuração do emissor não abriu: ${(err as Error).message}`);
      return this.cache?.v ?? DESLIGADO;
    }
  }

  /** CSRT do estado, aberto na memória (null = sem CSRT cadastrado para o estado). */
  async csrt(uf: string): Promise<{ id: string; codigo: string } | null> {
    if (!this.db.enabled || !this.env.INTEGRATIONS_KEY) return null;
    const hit = this.csrtCache.get(uf);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.v;
    let v: { id: string; codigo: string } | null = null;
    try {
      const [r] = await this.db.query<{ csrt_id: string; csrt_enc: Buffer }>(
        `SELECT csrt_id, csrt_enc FROM platform_fiscal_csrt WHERE uf = $1`,
        [uf],
      );
      if (r)
        v = {
          id: r.csrt_id,
          codigo: open(this.env.INTEGRATIONS_KEY, r.csrt_enc, SEGREDO.csrt(uf)),
        };
    } catch (err) {
      this.logger.warn(`CSRT de ${uf} não abriu: ${(err as Error).message}`);
    }
    this.csrtCache.set(uf, { at: Date.now(), v });
    return v;
  }

  /** Grupo do responsável técnico da nota (com o CSRT do estado, quando houver). */
  async respTec(uf: string): Promise<RespTecXml | null> {
    const c = await this.config();
    if (!c.respTec) return null;
    return { ...c.respTec, csrt: await this.csrt(uf) };
  }
}
