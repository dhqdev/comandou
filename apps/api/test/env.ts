import { loadEnv, Env } from '../src/config/env';

export const OWNER_URL =
  process.env.TEST_DATABASE_OWNER_URL ??
  'postgres://comandou_owner:owner_dev_pw@localhost:5432/comandou_test';
export const APP_URL =
  process.env.TEST_DATABASE_URL ??
  'postgres://comandou_app:app_dev_pw@localhost:5432/comandou_test';
export const PLATFORM_URL =
  process.env.TEST_DATABASE_PLATFORM_URL ??
  'postgres://comandou_platform:platform_dev_pw@localhost:5432/comandou_test';

/** Segundo banco (simula um banco dedicado) para testar migrações em lista. */
export const DEDICATED_OWNER_URL =
  process.env.TEST_DATABASE_DEDICATED_OWNER_URL ??
  'postgres://comandou_owner:owner_dev_pw@localhost:5432/comandou_dedicado_test';

export function testEnv(overrides: Partial<Record<string, string>> = {}): Env {
  return loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: APP_URL,
    DATABASE_OWNER_URL: OWNER_URL,
    COMANDOU_BASE_DOMAIN: 'comandou.test',
    LOG_LEVEL: 'silent',
    // Os testes mudam a situação do restaurante direto no banco: sem memória de endereço.
    TENANT_CACHE_MS: '0',
    // Polling e varredura dos aplicativos só quando o teste chama (resultado previsível).
    CHANNELS_POLL_SECONDS: '0',
    CHANNELS_SWEEP_SECONDS: '0',
    PLATFORM_WA_ALERTS_SECONDS: '0',
    PLATFORM_TG_ALERTS_SECONDS: '0',
    // Leitura diária do emissor fiscal só quando o teste chama.
    FISCAL_DAILY_INTERVAL_SECONDS: '0',
    // Consulta de CNPJ nunca vai à internet nos testes (porta fechada; quem testa sobe um falso).
    CNPJA_API_URL: 'http://127.0.0.1:9',
    CNPJA_OPEN_URL: 'http://127.0.0.1:9',
    // Áudio sem o tratamento em Python (o teste do tratamento liga com um programa falso).
    VOICE_ENHANCE: 'off',
    ...overrides,
  });
}
