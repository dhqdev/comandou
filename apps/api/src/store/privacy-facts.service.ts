import { Injectable } from '@nestjs/common';
import { documentKind, type PrivacyFacts } from '@comandou/shared';
import { one, q } from '../common/sql';
import { DatabaseService, Tx } from '../database/database.service';
import { PlatformDb } from '../platform/platform-db.service';

/** Liga/desliga lido sem derrubar a página se a tabela ainda não existir num banco antigo. */
async function flag(tx: Tx, sql: string): Promise<boolean> {
  await q(tx, 'SAVEPOINT privacy_flag');
  try {
    const r = await one<{ on: boolean | null }>(tx, sql);
    await q(tx, 'RELEASE SAVEPOINT privacy_flag');
    return !!r?.on;
  } catch {
    await q(tx, 'ROLLBACK TO SAVEPOINT privacy_flag');
    return false;
  }
}

/**
 * O que a política de privacidade do cardápio precisa saber (LGPD, art. 9º): quem é a loja
 * (controladora: nome, razão social e CNPJ do cadastro) e quais partes que tratam dado pessoal
 * ela usa de verdade. Sem dado de cliente nenhum; CPF de dono (cadastro como pessoa física)
 * nunca sai: aí a página mostra só o nome.
 */
@Injectable()
export class PrivacyFactsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly platform: PlatformDb,
  ) {}

  async facts(tenant: { id: string; name: string }): Promise<PrivacyFacts> {
    const legal = this.platform.enabled
      ? (
          await this.platform.query<{ legalName: string | null; document: string | null }>(
            `SELECT legal_name AS "legalName", document FROM tenant_profiles WHERE tenant_id = $1`,
            [tenant.id],
          )
        )[0]
      : undefined;
    const uses = await this.db.withTenant({ tenantId: tenant.id }, async (tx) => {
      const s = await one<{
        address: string | null;
        whatsapp: string | null;
        accounts: boolean;
        delivery: boolean;
      }>(
        tx,
        `SELECT address, whatsapp, accounts_enabled AS accounts, accepts_delivery AS delivery
           FROM tenant_store_settings`,
      );
      return {
        address: s?.address ?? null,
        whatsapp: s?.whatsapp ?? null,
        accounts: s?.accounts ?? false,
        delivery: s?.delivery ?? false,
        messaging: await flag(tx, `SELECT bool_or(enabled) AS on FROM tenant_messaging_settings`),
        ai: await flag(tx, `SELECT bool_or(whatsapp_enabled) AS on FROM ai_agent_settings`),
        loyalty: await flag(tx, `SELECT bool_or(enabled) AS on FROM loyalty_programs`),
        onlinePay: await flag(
          tx,
          `SELECT bool_or(connected_at IS NOT NULL) AS on FROM online_pay_accounts`,
        ),
        fiscal: await flag(tx, `SELECT bool_or(enabled) AS on FROM tenant_fiscal_settings`),
        birthdays: await flag(tx, `SELECT bool_or(enabled) AS on FROM tenant_birthday_settings`),
      };
    });
    const doc = legal?.document ?? null;
    return {
      name: tenant.name,
      legalName: legal?.legalName?.trim() || null,
      // Só CNPJ (empresa) vai a público; CPF do dono fica guardado.
      cnpj: documentKind(doc) === 'cnpj' ? doc : null,
      address: uses.address,
      whatsapp: uses.whatsapp,
      uses: {
        accounts: uses.accounts,
        delivery: uses.delivery,
        whatsapp: uses.messaging || uses.ai,
        ai: uses.ai,
        loyalty: uses.loyalty,
        onlinePay: uses.onlinePay,
        fiscal: uses.fiscal,
        birthdays: uses.birthdays,
      },
    };
  }
}
