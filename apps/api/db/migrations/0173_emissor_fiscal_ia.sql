-- 0173: emissor fiscal, parte 5: a IA do Emissor fiscal (leitura diária das 7h e "Pergunte à IA").
-- Tudo no banco central, só para o painel. Nada muda para os restaurantes.

-- ---------------------------------------------------------------- chamados do próprio Comandou
-- A leitura diária abre um chamado por ação na esteira, sem restaurante (é mudança do Comandou).
-- source 'emissor' = aberto pela leitura diária; espera a aprovação do Super Admin como o do
-- cliente (a daily nunca muda código nem configuração sozinha). As telas do restaurante filtram
-- por tenant_id, então chamado sem restaurante nunca aparece para cliente.
ALTER TABLE platform_tickets ALTER COLUMN tenant_id DROP NOT NULL;
ALTER TABLE platform_tickets DROP CONSTRAINT platform_tickets_source_check;
ALTER TABLE platform_tickets ADD CONSTRAINT platform_tickets_source_check
  CHECK (source IN ('client','admin','emissor'));
ALTER TABLE platform_tickets ADD CONSTRAINT platform_tickets_owner_check
  CHECK (tenant_id IS NOT NULL OR source = 'emissor');

-- ---------------------------------------------------------------- páginas oficiais
-- Última leitura de cada página oficial (texto e hash), para comparar com a do dia seguinte e
-- só chamar a IA quando houver item novo. Texto público das SEFAZ, sem dado de ninguém.
CREATE TABLE platform_fiscal_sources (
  id          text PRIMARY KEY CHECK (id ~ '^[a-z_]{2,30}$'),
  url         text NOT NULL CHECK (url ~ '^https://' AND length(url) <= 500),
  content     text CHECK (content IS NULL OR length(content) <= 120000),
  hash        text CHECK (hash IS NULL OR hash ~ '^[0-9a-f]{64}$'),
  -- Só o MOC: "NT 2025.002 v.1.30" da linha "atualizado até a NT ...".
  moc_version text CHECK (moc_version IS NULL OR length(moc_version) <= 80),
  ok          boolean NOT NULL DEFAULT false,
  error       text CHECK (error IS NULL OR length(error) <= 300),
  checked_at  timestamptz NOT NULL DEFAULT now(),
  changed_at  timestamptz
);
ALTER TABLE platform_fiscal_sources ENABLE ROW LEVEL SECURITY;
CREATE POLICY platform_all ON platform_fiscal_sources TO comandou_platform USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE ON platform_fiscal_sources TO comandou_platform;

-- ---------------------------------------------------------------- leitura diária
-- Uma por dia (Brasília). running trava outra réplica; o relatório (resumo, notas técnicas,
-- fontes que não abriram, números, mudanças no calendário e chamados abertos) fica em report.
CREATE TABLE platform_fiscal_dailies (
  day         date PRIMARY KEY,
  status      text NOT NULL CHECK (status IN ('running','done','failed')),
  started_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  -- agenda: a das 7h; painel: "Ler agora" no Super Admin.
  trigger     text NOT NULL DEFAULT 'agenda' CHECK (trigger IN ('agenda','painel')),
  admin_id    uuid REFERENCES platform_admins(id) ON DELETE SET NULL,
  report      jsonb,
  error       text CHECK (error IS NULL OR length(error) <= 500)
);
ALTER TABLE platform_fiscal_dailies ENABLE ROW LEVEL SECURITY;
CREATE POLICY platform_all ON platform_fiscal_dailies TO comandou_platform USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON platform_fiscal_dailies TO comandou_platform;

-- ---------------------------------------------------------------- Pergunte à IA
-- Pergunta (já sem e-mail, CPF e telefone) e resposta de cada Super Admin: o histórico da aba e
-- o limite por hora. Apagadas depois de 90 dias pela leitura diária.
CREATE TABLE platform_fiscal_questions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id   uuid NOT NULL REFERENCES platform_admins(id) ON DELETE CASCADE,
  question   text NOT NULL CHECK (length(question) BETWEEN 1 AND 500),
  answer     text CHECK (answer IS NULL OR length(answer) <= 4000),
  citations  text[] NOT NULL DEFAULT '{}' CHECK (cardinality(citations) <= 8),
  web        boolean NOT NULL DEFAULT false,
  model      text CHECK (model IS NULL OR length(model) <= 120),
  error      text CHECK (error IS NULL OR length(error) <= 300),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX platform_fiscal_questions_admin_idx ON platform_fiscal_questions(admin_id, created_at DESC);
ALTER TABLE platform_fiscal_questions ENABLE ROW LEVEL SECURITY;
CREATE POLICY platform_all ON platform_fiscal_questions TO comandou_platform USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON platform_fiscal_questions TO comandou_platform;
