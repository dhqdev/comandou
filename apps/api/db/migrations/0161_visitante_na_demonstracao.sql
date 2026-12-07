-- 0161: visitante na demonstração (0.357, pedido do David).
--
-- O botão "Ver o sistema" do site leva a pessoa para dentro da Fumaça Burger (o restaurante de
-- demonstração) sem senha. A sessão entra pela conta do gerente da demonstração e fica marcada como
-- visitante: dura no máximo 2 horas, nunca é lembrada e a API trava o que é perigoso (senha, e-mail,
-- equipe, assinatura, WhatsApp, IA, credenciais, nota fiscal, LGPD e o que aparece no cardápio
-- público). Só vale em restaurante criado pela própria subida como demonstração
-- (`platform.demo_created`): um restaurante de verdade com o mesmo endereço nunca abre assim.
-- Somente acrescenta coluna e funções.

ALTER TABLE sessions ADD COLUMN visitor boolean NOT NULL DEFAULT false;

/** O restaurante é a demonstração criada na subida (banco central). */
CREATE FUNCTION app_demo_tenant(p_tenant uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM platform_audit_log a JOIN tenants t ON t.id = a.tenant_id
     WHERE a.tenant_id = p_tenant AND a.action = 'platform.demo_created'
       AND t.status = 'provisioned'
  )
$$;
REVOKE ALL ON FUNCTION app_demo_tenant(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_demo_tenant(uuid) TO comandou_app;

/** Conta usada pelo visitante: o primeiro gerente ativo do restaurante (banco do restaurante). */
CREATE FUNCTION app_demo_visitor_user(p_tenant uuid)
RETURNS TABLE (user_id uuid, name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT u.id, u.name
    FROM users u JOIN memberships m ON m.user_id = u.id
   WHERE m.tenant_id = p_tenant AND m.role = 'manager' AND m.status = 'active'
     AND u.disabled_at IS NULL
   ORDER BY m.created_at, u.email
   LIMIT 1
$$;
REVOKE ALL ON FUNCTION app_demo_visitor_user(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_demo_visitor_user(uuid) TO comandou_app;
