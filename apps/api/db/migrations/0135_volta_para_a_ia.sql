-- 0135: como a conversa volta da equipe para a IA no WhatsApp.
--
-- Pedido do David (0.283): "quando a pessoa fala com o atendente, como o atendente volta para a
-- IA? Coloque alguma configuração". Antes a IA ficava quieta 12 horas fixas depois de chamar a
-- equipe, sem jeito de devolver antes.
-- 1) ai_agent_settings.handoff_minutes: quanto tempo a IA fica quieta (0 = só quando a equipe
--    devolver na tela Assistente de IA, com teto de 30 dias). Padrão 720 (as 12 horas de antes).
-- 2) ai_agent_settings.handoff_menu_return: o cliente volta ao atendimento automático mandando
--    "menu" (padrão ligado).
-- 3) ai_customer_chats.handoff_at: quando a conversa foi para a equipe (lista "Com a equipe").
-- Somente aditiva.

ALTER TABLE ai_agent_settings
  ADD COLUMN handoff_minutes integer NOT NULL DEFAULT 720
    CHECK (handoff_minutes = 0 OR handoff_minutes BETWEEN 15 AND 10080),
  ADD COLUMN handoff_menu_return boolean NOT NULL DEFAULT true;

ALTER TABLE ai_customer_chats
  ADD COLUMN handoff_at timestamptz;
