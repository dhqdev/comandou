-- 0166: Épocas do ano retiradas (0.369.1, pedido do David). A 0165 criou as duas tabelas do painel
-- e fica no histórico (migração aplicada não se apaga); aqui elas saem. Nenhuma versão em uso
-- depende delas: a leitura antiga caía em "nenhuma época" quando falhava.
DROP TABLE IF EXISTS tenant_seasons;
DROP TABLE IF EXISTS platform_seasons;
