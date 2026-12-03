-- 0147: convite de postar uma vez por pedido e marcações com @ (pedido do David, 03/12).
--
-- 1) community_prompt_skips: o cliente fechou o convite "Como foi o pedido #N?" daquele pedido.
--    Ele não volta (nem em outro aparelho). Postar sobre o pedido também tira o convite.
-- 2) community_mentions: @fulano numa legenda ou num comentário. Quem foi marcado vê o aviso
--    em Atividade.
-- Somente aditiva.

CREATE TABLE community_prompt_skips (
  tenant_id        uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  customer_id      uuid NOT NULL,
  order_id         uuid NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, customer_id, order_id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES customers(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, order_id) REFERENCES orders(tenant_id, id) ON DELETE CASCADE
);
ALTER TABLE community_prompt_skips ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON community_prompt_skips
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, DELETE ON community_prompt_skips TO comandou_app;

CREATE TABLE community_mentions (
  id               uuid NOT NULL DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  post_id          uuid NOT NULL,
  -- NULL: marcado na legenda do post; senão, no comentário.
  comment_id       uuid,
  -- Quem foi marcado e quem marcou.
  customer_id      uuid NOT NULL,
  actor_id         uuid NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id),
  CHECK (customer_id <> actor_id),
  FOREIGN KEY (tenant_id, post_id) REFERENCES community_posts(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, comment_id) REFERENCES community_comments(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, customer_id) REFERENCES community_profiles(tenant_id, customer_id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, actor_id) REFERENCES community_profiles(tenant_id, customer_id) ON DELETE CASCADE
);
CREATE INDEX community_mentions_customer_idx ON community_mentions(tenant_id, customer_id, created_at DESC);
ALTER TABLE community_mentions ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON community_mentions
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, DELETE ON community_mentions TO comandou_app;

-- Busca de pessoas pelo @ ou pelo nome.
CREATE INDEX community_profiles_name_idx ON community_profiles(tenant_id, lower(display_name));
