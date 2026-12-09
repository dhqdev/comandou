-- 0.384: tabela NCM oficial guardada no Comandou (a busca de NCM não depende mais da Focus). O
-- servidor baixa o JSON do Siscomex e renova a cada 30 dias; a descrição de cada NCM já vem com
-- a da posição e dos níveis de cima ("Outros" sozinho não diz nada).

CREATE TABLE platform_ncm (
  code         text PRIMARY KEY CHECK (code ~ '^[0-9]{8}$'),
  description  text NOT NULL CHECK (length(description) BETWEEN 1 AND 1000),
  -- A descrição sem acentos e em minúsculas, para a busca.
  search       text NOT NULL CHECK (length(search) <= 1000)
);

CREATE TABLE platform_ncm_meta (
  id           boolean PRIMARY KEY DEFAULT true CHECK (id),
  version      text CHECK (length(version) <= 200),
  act          text CHECK (length(act) <= 300),
  rows         integer NOT NULL DEFAULT 0 CHECK (rows >= 0),
  loaded_at    timestamptz,
  -- Última tentativa (deu certo ou não) e o erro dela: segura o próximo download por um tempo.
  tried_at     timestamptz,
  last_error   text CHECK (length(last_error) <= 300)
);
INSERT INTO platform_ncm_meta (id) VALUES (true);

ALTER TABLE platform_ncm ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_ncm_meta ENABLE ROW LEVEL SECURITY;
CREATE POLICY platform_all ON platform_ncm TO comandou_platform USING (true) WITH CHECK (true);
CREATE POLICY platform_all ON platform_ncm_meta TO comandou_platform USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON platform_ncm TO comandou_platform;
GRANT SELECT, UPDATE ON platform_ncm_meta TO comandou_platform;
