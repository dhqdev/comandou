-- Partes do sistema por assinatura (0.339): o Super Admin › Preço liga e desliga cada parte do
-- valor único em quadrados. Guarda só as desligadas, então parte nova nasce ligada. Nota fiscal,
-- WhatsApp e domínio próprio seguem nas colunas feature_* (a lista ignora essas três).
-- Chaves válidas: PLAN_MODULES em packages/shared/src/plan-modules.ts.
ALTER TABLE plans ADD COLUMN modules_off text[] NOT NULL DEFAULT '{}';
