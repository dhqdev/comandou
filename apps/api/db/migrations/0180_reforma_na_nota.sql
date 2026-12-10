-- 0.388: pendências da nota fiscal própria (pedido do David, 10/12/2026).
--
-- * NT 2026.005 (campos do Simples na reforma tributária, produção em 14/12/2026): o restaurante
--   informa em Fiscal › Padrões fiscais o regime do IBS/CBS (tpRegimeIBSCBS: vazio no caso
--   comum; 1 = Simples com regime regular; 2, 3 e 4 = regime normal com a opção pelo Simples
--   pendente), a atividade do Simples de cada item (cAtivSN, "01" para comida e revenda) e as
--   alíquotas efetivas do IBS e da CBS do Simples que o contador calcula (pIBSSN e pCBSSN, grupo
--   gTribSN). Sem a alíquota da CBS o grupo não vai (a SEFAZ ainda não recusa por isso).
-- * Rejeição 1115 (IBS/CBS obrigatório no regime normal): a data de produção fica no calendário
--   fiscal (`emitter_key` = 'ibscbs_obrigatorio', vazia até a SEFAZ marcar). Com a data, o
--   Comandou deixa de enviar a nota do regime normal sem o IBS/CBS. Em homologação a SEFAZ já
--   recusa desde 01/07/2026, e o Comandou barra antes.
-- Somente aditiva. O papel da aplicação já tem UPDATE em tenant_fiscal_settings na tabela
-- inteira (0003 e 0005), o que cobre as colunas novas.

ALTER TABLE tenant_fiscal_settings
  ADD COLUMN ibscbs_regime text CHECK (ibscbs_regime IN ('1', '2', '3', '4')),
  ADD COLUMN simples_activity text NOT NULL DEFAULT '01'
    CHECK (simples_activity IN ('01', '02', '03', '04', '90')),
  ADD COLUMN simples_ibs_rate numeric(7, 4) CHECK (simples_ibs_rate >= 0 AND simples_ibs_rate < 100),
  ADD COLUMN simples_cbs_rate numeric(7, 4) CHECK (simples_cbs_rate >= 0 AND simples_cbs_rate < 100);

INSERT INTO platform_fiscal_calendar
  (code, title, scope, homolog_at, production_at, what_changes, comandou_change, emitter_key, status, source_url)
VALUES
  ('Rejeição 1115', 'IBS/CBS obrigatório na nota do regime normal', 'ambos', '2026-07-01', NULL,
   'A SEFAZ recusa a nota do regime normal (CRT 3) com item sem o grupo IBSCBS (regra UB12-10). Em homologação desde 01/07/2026; em produção, implementação futura (NT 2025.002 v1.51).',
   'Com a data de produção marcada aqui, o Comandou deixa de enviar a nota do regime normal sem o IBS/CBS e diz qual padrão fiscal falta. Em homologação já barra. Antes da data, só avisa (com a data, se houver).',
   'ibscbs_obrigatorio', 'pronto', 'https://taxcel.com.br/rejeicao-1115-suspensa-ibs-cbs-nfe')
ON CONFLICT (code) DO NOTHING;

UPDATE platform_fiscal_calendar
   SET comandou_change = 'O emissor manda o cAtivSN (a atividade escolhida em Fiscal › Padrões fiscais, "01" por padrão) em cada item, o tpRegimeIBSCBS e o gTribSN com as alíquotas do Simples que o contador informar, pela tabela de preenchimento da NT: em homologação sempre, em produção a partir desta data.',
       updated_at = now()
 WHERE emitter_key = 'simples_rtc';
