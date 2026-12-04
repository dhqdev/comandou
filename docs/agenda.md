# Agenda

Agenda pessoal de cada pessoa da equipe, no jeito do Google Agenda. Fica no menu, embaixo, com o
nome **Agenda pessoal** (para não confundir com os calendários do sistema); no celular, em Mais ›
Conta. Novidades não fica mais na barra: está no menu que abre ao clicar no perfil. Não pede
permissão especial: todo mundo tem a sua, e ninguém vê a agenda do outro.

## O que tem

- **Visões** Dia, Semana, Mês e Lista (próximos 60 dias). A semana começa no domingo, como o
  calendário dos campos de data. A escolha fica gravada no aparelho.
- **Criar**: botão Criar (próxima meia hora do dia escolhido), clique num horário vazio da grade
  (dia/semana) ou num dia do mês (cria de dia todo).
- **Arrastar** (computador): o compromisso muda de dia e hora em passos de 15 minutos; a borda de
  baixo muda a duração. No mês, arrasta para outro dia mantendo a hora. Se tinha lembrete, ele
  anda junto (mesma antecedência).
- **Tags** da própria pessoa (nome + cor, até 50). No painel do lado elas são filtros (desmarcar
  esconde os compromissos). Excluir uma tag mantém os compromissos, só sem a tag.
- **Concluído**: círculo na Lista e no dia do celular; risca o título. Lembrete de compromisso
  concluído não sai.
- **Busca** pelo título, anotações e tag, no período que está na tela.

## Lembretes pelo WhatsApp

1. A pessoa permite uma vez em "Lembretes no WhatsApp" (liga/desliga + o número dela) e pode
   mandar uma mensagem de teste.
2. Em cada compromisso escolhe quando avisar: na hora, 10/30 min, 1/2 h, 1 dia antes; no dia todo,
   no dia às 8h ou na véspera às 18h; ou um dia e hora à mão.
3. `AgendaService.sweep` roda a cada `AGENDA_INTERVAL_SECONDS` (padrão 60; 0 desliga; desligado
   nas versões fixas de cliente). O papel do painel só descobre quais restaurantes têm lembrete
   vencido; o envio roda dentro do restaurante, marca `reminded_at` antes de mandar (com
   `FOR UPDATE SKIP LOCKED`, então duas réplicas não mandam duas vezes) e grava `remind_error`
   quando não deu (permissão desligada, WhatsApp desconectado, mais de 6 h de atraso).
4. Sai pelo WhatsApp do restaurante **conectado por QR Code** (`MessagingService.sendText`). A API
   oficial da Meta exige modelo aprovado por mensagem, então não manda lembrete.

Lembrete com horário que já passou, ao salvar, não sai (fica marcado como resolvido).

## Fiado

1. **Vender fiado** na Nova venda (Tipo de atendimento › **Fiado**, ao lado de Retirada: lança
   no balcão e pede quem deve, o WhatsApp e o dia e a hora para pagar; vai junto no
   `POST /orders` como `fiado`, conferido antes de lançar) ou num pedido já lançado (Fechar conta › Pagamento ›
   **Fiado**, desde a 0.321; grava antes o desconto/acréscimo digitado na conta e depois
   `POST /orders/:id/fiado`; quem não fecha conta ainda vê Vender fiado na barra do pedido). Dar fiado é o mesmo poder do "a
   receber" (`orders:cancel`, gerente).
2. `AgendaService.fiado` grava `orders.fiado_*` e cria (ou
   atualiza) **um** compromisso por pedido na agenda de quem vendeu, com a tag **Fiado** (criada
   sozinha, laranja) e a cobrança (`charge_name`, `charge_phone`, `charge_at` = horário do
   compromisso; no dia todo, 9h).
3. Pedido fiado conclui com saldo sem pedir o motivo: `transitionInTx` marca o "a receber" com
   `Fiado: <nome>`.
4. A mesma varredura dos lembretes manda a **cobrança para o cliente** quando `charge_at` vence
   (`sweepCharges`, mesma trava com `SKIP LOCKED`, texto em `chargeText`). Pedido já pago: não
   manda e conclui o compromisso. Compromisso concluído: não manda. Erro fica em `charge_error`.
5. Na agenda, o compromisso mostra o pedido, quanto falta e a situação da cobrança; dá para trocar
   o nome e o WhatsApp. Arrastar para outro dia muda a cobrança junto.
6. Fiados em aberto: Pedidos › Concluídos em aberto (como o "a receber") e a tag Fiado na agenda.

**0.285:** quem deve pode ser escolhido no cadastro de clientes (Nova venda › Fiado: o campo
"Quem está devendo" é a busca de clientes; Vender fiado do pedido: campo Cliente em cima), que traz o
nome e o WhatsApp e liga o pedido ao cliente (`customerId` no `POST /orders/:id/fiado`). O
compromisso na agenda diz quanto receber, de quem, o WhatsApp e os itens (`fiadoNotes`). Pedido
fiado ou pago inteiro não aceita mais desconto ou acréscimo (`OrdersService.adjust`).

## Onde fica

| Caminho | O que é |
| --- | --- |
| `apps/api/db/migrations/0083_fiado_na_agenda.sql` | `orders.fiado_*` e a cobrança no compromisso (`agenda_events.order_id`, `charge_*`). |
| `apps/web/src/features/orders/NewSaleModal.tsx` + `features/payments/FiadoDialog.tsx` | Opção Fiado da Nova venda e o formulário do fiado no pedido já lançado. |
| `apps/api/db/migrations/0080_agenda.sql` | `agenda_tags`, `agenda_events`, `agenda_settings` (RLS por restaurante; a API filtra por `user_id`). |
| `apps/api/src/agenda/` | Rotas `/api/v1/agenda/*` e a varredura dos lembretes. |
| `apps/web/src/pages/agenda/` | Tela (`AgendaPage`), janelas (`EventDialog`, `AgendaDialogs`), contas de data (`agenda-utils.ts`) e `agenda.css`. |
| `apps/api/test/agenda.e2e.test.ts` | Isolamento entre pessoas e restaurantes, tags, lembrete que anda junto, a varredura e o fiado (tag, concluir com saldo, cobrança uma vez só, pedido já pago). |
