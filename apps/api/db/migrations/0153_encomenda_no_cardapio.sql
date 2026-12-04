-- 0153: encomenda pelo cardápio online. O cliente escolhe o dia e a hora em que quer o pedido
-- (orders.scheduled_for, que já existia para os aplicativos de delivery).
-- Loja: liga a encomenda, até quantos dias para frente aceita e a antecedência mínima de qualquer
-- encomenda (em minutos). Item: antecedência própria em horas (bolo de festa: 24 h); com ela, o item
-- só sai por encomenda. Somente aditiva.

ALTER TABLE tenant_store_settings
  ADD COLUMN schedule_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN schedule_days smallint NOT NULL DEFAULT 7 CHECK (schedule_days BETWEEN 1 AND 30),
  ADD COLUMN schedule_lead_min smallint NOT NULL DEFAULT 60
    CHECK (schedule_lead_min BETWEEN 0 AND 1440);

ALTER TABLE products
  ADD COLUMN min_notice_hours smallint CHECK (min_notice_hours BETWEEN 1 AND 720);
