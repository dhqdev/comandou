import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { isUf } from '@comandou/shared/sefaz';
import { ENV, type Env } from '../../config/env';
import { PlatformDb } from '../../platform/platform-db.service';
import { EmissorNaoConfigurado, EmissorProprioService } from './emissor.service';
import { type ConferenciaSefaz, EmissorDaPlataforma } from './plataforma';
import { SefazServicoDesativado } from './transporte';

/** Resposta mais lenta que isto conta como "devagar" (a SEFAZ responde em 1 a 3 s). */
export const SEFAZ_LENTA_MS = 5_000;

interface Uso {
  tenant_id: string;
  environment: 'homologacao' | 'producao';
  uf: string | null;
  provider_nfce: string;
  provider_nfe: string;
  nfe_enabled: boolean;
  own_paused_until: Date | null;
}

export type SituacaoSefaz = 'ok' | 'slow' | 'down' | 'off';

/** O que a resposta (ou a falta dela) quer dizer para a tela Estados. */
export function situacaoDoStatus(cStat: string, ms: number): SituacaoSefaz {
  if (cStat === '108' || cStat === '109') return 'down';
  return ms > SEFAZ_LENTA_MS ? 'slow' : 'ok';
}

/**
 * Situação da SEFAZ de cada estado para o Super Admin › Emissor fiscal › Estados: a cada
 * `SEFAZ_STATUS_INTERVAL_SECONDS` (5 minutos) consulta o NfeStatusServico só nos estados, modelos
 * e ambientes em que há restaurante emitindo pelo emissor do Comandou, com o certificado de um
 * deles (restaurante pausado pelo 656 fica de fora: a consulta também conta como consumo).
 * Grava em `platform_sefaz_status`, que o painel e os avisos do WhatsApp leem.
 */
@Injectable()
export class SefazStatusService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('SefazStatus');
  private timer?: NodeJS.Timeout;
  private running: Promise<ConferenciaSefaz> | null = null;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly db: PlatformDb,
    private readonly emissor: EmissorProprioService,
    private readonly plataforma: EmissorDaPlataforma,
  ) {}

  onApplicationBootstrap() {
    this.plataforma.aoConferirSefaz(() => this.checkAll());
    const s = this.env.SEFAZ_STATUS_INTERVAL_SECONDS;
    if (!s || !this.db.enabled) return;
    this.timer = setInterval(() => void this.checkAll().catch(() => undefined), s * 1000);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /** Uma rodada (duas chamadas juntas viram uma só). */
  checkAll(): Promise<ConferenciaSefaz> {
    if (!this.running)
      this.running = this.run().finally(() => {
        this.running = null;
      });
    return this.running;
  }

  /** Restaurantes no emissor do Comandou, de todos os bancos. */
  private async users(): Promise<Uso[]> {
    const sql = `SELECT tenant_id, environment, upper(company->>'uf') AS uf, provider_nfce,
                        provider_nfe, nfe_enabled, own_paused_until
                   FROM tenant_fiscal_settings
                  WHERE enabled AND own_cert_set
                    AND (provider_nfce = 'comandou' OR provider_nfe = 'comandou')
                  ORDER BY tenant_id`;
    const rows = [...(await this.db.query<Uso>(sql))];
    for (const d of await this.db.eachDedicated<Uso>(sql))
      rows.push(...d.rows.filter((r) => r.tenant_id === d.tenantId));
    return rows;
  }

  private async run(): Promise<ConferenciaSefaz> {
    if (!this.db.enabled) return { checked: 0, down: 0 };
    const groups = new Map<
      string,
      { uf: string; kind: 'nfce' | 'nfe'; env: string; ids: string[] }
    >();
    const now = Date.now();
    for (const u of await this.users()) {
      if (!u.uf || !isUf(u.uf)) continue;
      if (u.own_paused_until && u.own_paused_until.getTime() > now) continue;
      const kinds: ('nfce' | 'nfe')[] = [];
      if (u.provider_nfce === 'comandou') kinds.push('nfce');
      if (u.provider_nfe === 'comandou' && u.nfe_enabled) kinds.push('nfe');
      for (const kind of kinds) {
        const key = `${u.uf}:${kind}:${u.environment}`;
        const g = groups.get(key) ?? { uf: u.uf, kind, env: u.environment, ids: [] };
        g.ids.push(u.tenant_id);
        groups.set(key, g);
      }
    }
    let checked = 0;
    let down = 0;
    for (const g of groups.values()) {
      const r = await this.checkGroup(g.ids, g.kind);
      if (!r) continue;
      checked++;
      if (r.state === 'down' || r.state === 'off') down++;
      await this.save({
        uf: g.uf,
        model: g.kind === 'nfe' ? '55' : '65',
        environment: g.env,
        ...r,
      });
    }
    return { checked, down };
  }

  /**
   * Consulta com o certificado do primeiro restaurante do grupo que abrir. Certificado que não
   * abre passa para o próximo; sem nenhum, não grava (a tela mostra a última consulta).
   */
  private async checkGroup(ids: string[], kind: 'nfce' | 'nfe') {
    let failure: { state: SituacaoSefaz; motive: string } | null = null;
    for (const id of ids.slice(0, 3)) {
      try {
        const st = await this.emissor.statusServico(id, kind);
        return {
          state: situacaoDoStatus(st.cStat, st.ms),
          cStat: st.cStat,
          motive: st.xMotivo,
          ms: st.ms,
        };
      } catch (err) {
        if (err instanceof EmissorNaoConfigurado) continue;
        failure = {
          state: err instanceof SefazServicoDesativado ? 'off' : 'down',
          motive: (err as Error).message,
        };
        // Conexão que falhou pode ser o certificado deste restaurante: tenta mais um.
      }
    }
    return failure ? { ...failure, cStat: null, ms: null } : null;
  }

  private async save(r: {
    uf: string;
    model: '55' | '65';
    environment: string;
    state: SituacaoSefaz;
    cStat: string | null;
    motive: string;
    ms: number | null;
  }) {
    try {
      await this.db.query(
        `INSERT INTO platform_sefaz_status
           (uf, model, environment, state, c_stat, motive, ms, checked_at, down_since, last_ok_at, simulated)
         VALUES ($1, $2, $3, $4, $5, left($6, 300), $7, now(),
                 CASE WHEN $4 IN ('down','off') THEN now() END,
                 CASE WHEN $4 IN ('ok','slow') THEN now() END, $8)
         ON CONFLICT (uf, model, environment) DO UPDATE
            SET state = EXCLUDED.state, c_stat = EXCLUDED.c_stat, motive = EXCLUDED.motive,
                ms = EXCLUDED.ms, checked_at = now(), simulated = EXCLUDED.simulated,
                down_since = CASE WHEN EXCLUDED.state IN ('down','off')
                                  THEN coalesce(platform_sefaz_status.down_since, now()) END,
                last_ok_at = CASE WHEN EXCLUDED.state IN ('ok','slow') THEN now()
                                  ELSE platform_sefaz_status.last_ok_at END`,
        [
          r.uf,
          r.model,
          r.environment,
          r.state,
          r.cStat && /^[0-9]{3,4}$/.test(r.cStat) ? r.cStat : null,
          r.motive.replace(/\s+/g, ' ').trim(),
          r.ms,
          !!this.env.SEFAZ_SIMULADA_URL,
        ],
      );
    } catch (err) {
      this.logger.warn(`situação da SEFAZ de ${r.uf} não foi gravada: ${(err as Error).message}`);
    }
  }
}
