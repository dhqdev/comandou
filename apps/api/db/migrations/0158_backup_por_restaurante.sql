-- 0158: backup e teste de restauração de UM restaurante, pedidos pelo Super Admin › Restaurante.
--
-- Pedido do David (0.350): a lista de restaurantes no jeito da tela de infraestrutura que ele
-- usa, com "Backup agora" e "Testar backups" dentro de cada restaurante ("cada restaurante é de
-- um jeito diferente e pode ser em um servidor diferente"). Até aqui o painel só pedia o backup
-- de tudo (platform_backup_settings.backup_requested_at). Cada pedido vira uma linha aqui; o
-- serviço de backup pega uma de cada vez, apaga ao pegar e grava o resultado em backup_runs como
-- sempre. Restaurante no banco central = backup do banco central. Coluna `restaurant_id` (não
-- tenant_id) de propósito: não é dado do restaurante, fica só no banco central. Somente aditiva.

CREATE TABLE tenant_backup_requests (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  restaurant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  kind           text NOT NULL CHECK (kind IN ('backup','restore_test')),
  requested_by   uuid,
  requested_at   timestamptz NOT NULL DEFAULT now()
);
-- Um pedido esperando por restaurante e tipo (clicar de novo não enfileira outro).
CREATE UNIQUE INDEX tenant_backup_requests_one ON tenant_backup_requests(restaurant_id, kind);
ALTER TABLE tenant_backup_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY platform_all ON tenant_backup_requests TO comandou_platform USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, DELETE ON tenant_backup_requests TO comandou_platform;

-- O teste de cada arquivo é achado pelo object_key do backup testado.
CREATE INDEX backup_runs_key_idx ON backup_runs(object_key, kind) WHERE object_key IS NOT NULL;
