-- 0146: NF-e de devolução do cliente (pedido do David, 03/12).
--
-- O cliente devolve a mercadoria depois do prazo de cancelamento da NFC-e: a loja emite uma NF-e
-- de entrada (finalidade 4) que aponta para a nota original. Ela é do mesmo pedido, mas não é "a
-- nota da venda": fica fora da regra de uma nota viva por pedido e por comanda.

ALTER TABLE fiscal_documents
  ADD COLUMN returns_document_id uuid,
  ADD CONSTRAINT fiscal_documents_returns_fk FOREIGN KEY (tenant_id, returns_document_id)
      REFERENCES fiscal_documents(tenant_id, id) ON DELETE RESTRICT;

DROP INDEX fiscal_documents_one_live;
CREATE UNIQUE INDEX fiscal_documents_one_live
  ON fiscal_documents(tenant_id, order_id)
  WHERE returns_document_id IS NULL
    AND status IN ('draft','pending','processing','authorized','cancelling');

DROP INDEX fiscal_documents_one_live_tab;
CREATE UNIQUE INDEX fiscal_documents_one_live_tab
  ON fiscal_documents(tenant_id, tab_id)
  WHERE tab_id IS NOT NULL AND returns_document_id IS NULL
    AND status IN ('draft','pending','processing','authorized','cancelling');

-- No máximo uma devolução viva por nota.
CREATE UNIQUE INDEX fiscal_documents_one_live_return
  ON fiscal_documents(tenant_id, returns_document_id)
  WHERE returns_document_id IS NOT NULL
    AND status IN ('draft','pending','processing','authorized','cancelling');
