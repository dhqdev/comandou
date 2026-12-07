-- 0157: mensalidade própria de cada restaurante (Super Admin › restaurante › Assinatura).
--
-- Pedido do David (0.349): "quero conseguir mudar o preço que será cobrado mensalmente de cada
-- cliente dentro de cada cliente; se eu não alterar mantém o padrão de 400". `price_override`
-- vazio = vale o preço do plano (o padrão); preenchido = a mensalidade deste restaurante. A
-- cobrança (faturas, Asaas, previsão), o contrato e os números do painel leem
-- COALESCE(price_override, plano). Somente aditiva.

ALTER TABLE subscriptions
  ADD COLUMN price_override numeric(12, 2) CHECK (price_override IS NULL OR price_override >= 0);

GRANT UPDATE (price_override) ON subscriptions TO comandou_platform;
