-- 0149: histórico do pedido (pedido do David, 04/12: "no histórico todo o percurso do pedido").
-- A aba Histórico do pedido lê o registro (audit_log) do próprio pedido, dos pagamentos dele e da
-- entrega: estes índices deixam essa leitura direta, sem varrer o registro do restaurante.

CREATE INDEX IF NOT EXISTS audit_log_entity_idx ON audit_log (tenant_id, entity, entity_id);
CREATE INDEX IF NOT EXISTS audit_log_order_ref_idx ON audit_log (tenant_id, (data->>'orderId'))
  WHERE data ? 'orderId';
