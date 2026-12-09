-- 0172: emissor fiscal, parte 4: o painel do Super Admin (Emissor fiscal).
-- Nada muda para os restaurantes: só leitura do painel, a situação da SEFAZ de cada estado, os
-- avisos de certificado e o calendário das notas técnicas.

-- ---------------------------------------------------------------- recusas agrupadas
-- O texto que a SEFAZ escreveu na recusa (exemplo do grupo em Emissor fiscal › Recusas). É o
-- texto padrão da rejeição, sem dado do cliente; o painel ainda corta e tira número de documento.
GRANT SELECT (sefaz_message) ON fiscal_documents TO comandou_platform;
-- Validade do certificado guardado na Focus, se o CSC dela está salvo (só sim ou não) e se a NF-e
-- está ligada (abas Certificados e Restaurantes).
GRANT SELECT (certificate_valid_until, csc_homolog_set, csc_prod_set, nfe_enabled)
  ON tenant_fiscal_settings TO comandou_platform;

-- ---------------------------------------------------------------- situação da SEFAZ por estado
-- Consulta de status (NfeStatusServico) a cada 5 minutos, só nos estados com restaurante emitindo
-- pelo emissor do Comandou, com o certificado de um deles. state: ok | slow (respondeu devagar) |
-- down (parada ou sem resposta) | off (serviço desativado).
CREATE TABLE platform_sefaz_status (
  uf          text NOT NULL CHECK (uf ~ '^[A-Z]{2}$'),
  model       text NOT NULL CHECK (model IN ('55','65')),
  environment text NOT NULL CHECK (environment IN ('homologacao','producao')),
  state       text NOT NULL CHECK (state IN ('ok','slow','down','off')),
  c_stat      text CHECK (c_stat IS NULL OR c_stat ~ '^[0-9]{3,4}$'),
  motive      text CHECK (motive IS NULL OR length(motive) <= 300),
  ms          integer CHECK (ms IS NULL OR ms >= 0),
  checked_at  timestamptz NOT NULL DEFAULT now(),
  -- Desde quando está fora (limpo quando volta) e a última vez que respondeu bem.
  down_since  timestamptz,
  last_ok_at  timestamptz,
  -- A consulta foi na SEFAZ simulada (desenvolvimento).
  simulated   boolean NOT NULL DEFAULT false,
  PRIMARY KEY (uf, model, environment)
);
ALTER TABLE platform_sefaz_status ENABLE ROW LEVEL SECURITY;
CREATE POLICY platform_all ON platform_sefaz_status TO comandou_platform USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON platform_sefaz_status TO comandou_platform;

-- ---------------------------------------------------------------- aviso de certificado
-- "Avisar o restaurante" em Emissor fiscal › Certificados: quando e por quem (e-mail ao dono e
-- mensagem no Suporte). where_used: certificado do emissor do Comandou ou o da Focus.
CREATE TABLE platform_fiscal_cert_notices (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  where_used  text NOT NULL CHECK (where_used IN ('comandou','focus')),
  valid_until timestamptz NOT NULL,
  days_left   integer NOT NULL,
  emailed     boolean NOT NULL DEFAULT false,
  sent_by     uuid REFERENCES platform_admins(id) ON DELETE SET NULL,
  sent_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX platform_fiscal_cert_notices_tenant_idx ON platform_fiscal_cert_notices(tenant_id, sent_at DESC);
ALTER TABLE platform_fiscal_cert_notices ENABLE ROW LEVEL SECURITY;
CREATE POLICY platform_all ON platform_fiscal_cert_notices TO comandou_platform USING (true) WITH CHECK (true);
GRANT SELECT, INSERT ON platform_fiscal_cert_notices TO comandou_platform;

-- ---------------------------------------------------------------- calendário fiscal
-- Notas técnicas e mudanças acompanhadas, com as datas de homologação e produção. A daily (IA das
-- 7h) atualiza as datas que encontrar nas páginas oficiais; o emissor lê a data de produção pela
-- `emitter_key` (data nunca fica fixa no código). Nenhuma linha muda código ou configuração.
CREATE TABLE platform_fiscal_calendar (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code            text NOT NULL UNIQUE CHECK (length(code) BETWEEN 2 AND 40),
  title           text NOT NULL CHECK (length(title) BETWEEN 3 AND 200),
  scope           text NOT NULL CHECK (scope IN ('nfce','nfe','ambos')),
  homolog_at      date,
  production_at   date,
  what_changes    text NOT NULL DEFAULT '' CHECK (length(what_changes) <= 1000),
  comandou_change text NOT NULL DEFAULT '' CHECK (length(comandou_change) <= 1000),
  emitter_key     text UNIQUE CHECK (emitter_key IS NULL OR emitter_key ~ '^[a-z_]{2,40}$'),
  -- acompanhando: lendo as páginas; pendente: precisa mudar o Comandou; pronto: o Comandou já
  -- faz; nao_afeta: não muda nada aqui.
  status          text NOT NULL DEFAULT 'acompanhando'
                    CHECK (status IN ('acompanhando','pendente','pronto','nao_afeta')),
  source_url      text CHECK (source_url IS NULL OR (source_url ~ '^https://' AND length(source_url) <= 500)),
  ticket_id       uuid REFERENCES platform_tickets(id) ON DELETE SET NULL,
  updated_by      text NOT NULL DEFAULT 'inicial' CHECK (updated_by IN ('inicial','daily','admin')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE platform_fiscal_calendar ENABLE ROW LEVEL SECURITY;
CREATE POLICY platform_all ON platform_fiscal_calendar TO comandou_platform USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE ON platform_fiscal_calendar TO comandou_platform;

-- O que já se sabe hoje (pedido do emissor próprio e pesquisa das SEFAZ de 08/12/2026).
INSERT INTO platform_fiscal_calendar
  (code, title, scope, homolog_at, production_at, what_changes, comandou_change, emitter_key, status, source_url)
VALUES
  ('NT 2026.005', 'Campos do Simples Nacional na reforma tributária', 'ambos', NULL, '2026-12-14',
   'Notas de empresa do Simples passam a levar tpRegimeIBSCBS, cAtivSN e gTribSN no IBS/CBS.',
   'O emissor do Comandou já monta os campos: em homologação sempre, em produção a partir desta data.',
   'simples_rtc', 'pronto', 'https://dfe-portal.svrs.rs.gov.br/NFe/Documentos'),
  ('PL_010i', 'Pacote de schemas 010i (versão 1.02)', 'ambos', '2026-12-07', NULL,
   'Schemas (XSD) novos publicados em 07/12/2026, com os grupos da reforma tributária.',
   'Os testes validam as notas de exemplo no pacote. Conferir os Ids com letra dos eventos novos e a validação em produção.',
   NULL, 'pendente', 'https://dfe-portal.svrs.rs.gov.br/NFe/Documentos'),
  ('Envio síncrono', 'Fim do envio assíncrono (rejeição 129)', 'ambos', NULL, '2027-04-05',
   'A SEFAZ recusa o lote assíncrono com a rejeição 129: só uma nota por vez, com resposta na hora.',
   'O emissor do Comandou só envia síncrono (indSinc=1, uma nota por lote).',
   'so_sincrono', 'pronto', NULL),
  ('NT 2026.011', 'Eventos novos da reforma tributária', 'ambos', NULL, NULL,
   'Eventos do IBS/CBS no documento fiscal.',
   'Ainda não entram no emissor do Comandou (pendência).', NULL, 'pendente', NULL),
  ('NT 2026.001', 'PAA: emissão de NF-e sem certificado para Simples e MEI', 'nfe', NULL, NULL,
   'Aplicativo autorizado pode emitir a NF-e de empresa do Simples e MEI sem o certificado dela.',
   'Possibilidade futura de o Comandou virar PAA (decisão do David).', NULL, 'acompanhando', NULL),
  ('Inutilização', 'AC, BA e SP sem o serviço de inutilização', 'ambos', NULL, '2026-11-01',
   'Os estados tiraram o serviço de inutilização de números.',
   'O emissor não tenta inutilizar nesses estados (número pulado fica registrado).',
   NULL, 'pronto', NULL);
