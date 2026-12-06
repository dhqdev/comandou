-- Contador (0.346): papel da equipe que só lê o Fiscal (notas emitidas e recebidas, XMLs e
-- inutilizações) para fazer a contabilidade. As permissões ficam no código (DEFAULT_ROLE_PERMISSIONS,
-- 'fiscal:read'); aqui só o papel passa a ser aceito.
ALTER TABLE memberships DROP CONSTRAINT memberships_role_check;
ALTER TABLE memberships ADD CONSTRAINT memberships_role_check
  CHECK (role IN ('owner','manager','cashier','waiter','kitchen','driver','attendant','accountant'));
