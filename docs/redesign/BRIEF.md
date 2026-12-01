# Comandou: brief para implementar o redesenho (celular, tablet e notebook)

> Arquivo para começar outra conversa. Ela vai implementar no código o redesenho que o David aprovou no canvas.
> Ele vem na pasta `comandou-redesign/`, junto com as imagens de todas as telas (seção 1).
> Escrito em 30/11/2026, conferido com a `main` na **0.287.2** (commit `a0b999b`).
> Leia tudo antes de mexer em código. Onde estiver escrito **"confira"**, o caminho ou o detalhe veio de leitura rápida e pode ter mudado.

---

## 0. Como trabalhar com o David

- Ele é o dono do Comandou e prefere ir **passo a passo**: você constrói direto no código e mostra o resultado; ele aprova antes do passo seguinte. Não entregue um plano gigante para ele executar.
- Fale em **português do Brasil**, simples e direto.
- Faça uma fase por vez (seção 9). No fim de cada uma, mostre os prints nos três tamanhos e espere o ok.
- Só faça commit ou push quando ele pedir. Se for commitar, siga o padrão do repositório: versão no título, por exemplo `Algo (0.288.0)`, e entrada nova em `packages/shared/src/releases.ts`. Confira o skill `comandou-projeto`.

## 1. Onde está o desenho

### O que veio na pasta

```
comandou-redesign/
  BRIEF.md                  este arquivo
  LEIA-ME.md                como usar a pasta (para o David)
  telas/INDICE.md           cada quadro: imagens, página HTML e a nota do porquê
  telas/celular/*.png       celular, tema claro (390 × 844, imagem em 2x)
  telas/celular/escuro/     o mesmo no tema escuro
  telas/tablet/  (+ escuro/)   tablet deitado (1180 × 820)
  telas/notebook/ (+ escuro/)  notebook (1440 × 900)
  telas/prototipo/*.png     21 estados do protótipo (abas, folhas, telas de dentro, sem internet)
  telas/geral/              proposta, navegação, componentes, movimento, os três aparelhos, inventário
  telas/antes/              como as telas estão hoje
  html/*.html               cada quadro como página que abre no Chrome (CSS e imagens juntos)
  fonte/                    os quadros originais (.dc.html) e o canvas.json
```

- **Comece por `telas/INDICE.md`.** Ele liga cada quadro às imagens e traz a nota do canvas, que vale como critério de aceite.
- **Abra só as imagens da fase em que estiver** (a lista está na seção 9). São mais de 100; ler todas de uma vez enche o contexto.
- **Medidas e cores exatas:** abra a página em `html/` no Chrome e inspecione. As imagens foram comprimidas e servem para ver o desenho, não para tirar cor com conta-gotas.
- **Comportamento do protótipo:** as imagens de `telas/prototipo/` mostram os estados. Os tempos e as curvas estão na seção 3. A lógica completa está em `fonte/Prototipo.dc.html` (o `renderVals()` no fim do arquivo).
- `html/` e `fonte/` usam o kit de mentira do canvas (veja o "Atenção" abaixo). Sirva-se das medidas, não do código.

### O canvas

- **Canvas:** https://claude.ai/artifact/JRN8kNhwDFZU9mydrhZbhZ (o David abre e mostra; as imagens da pasta são o mesmo desenho em 30/11).
- Páginas do canvas:
  - **Os três aparelhos:** `Aparelhos` (o resumo) e `Inventario` (as 45 telas × 3 aparelhos, o que muda em cada uma).
  - **Celular:**
    - Quadros da primeira rodada: `Hoje`, `Menu`, `Pedidos`, `Pedido`, `NovaVenda`, `Sacola`, `Salao`, `Mesa`, `Cozinha`, `Caixa`, `Entregas`, `Cardapio`, `Estoque`, `Financeiro`, `Componentes`, `Navegacao` e `Movimento`.
    - Protótipo e quadros novos: `Prototipo` (interativo), `Item`, `Receber`, `FecharCaixa`, `Busca`, `Login`, `Reservas`, `Clientes`, `Equipe`, `Relatorios`, `LojaOnline`, `Fiscal`, `Ajustes`, `Conta`, `Impressao`, `Conversas`, `Garcom` e `Entregador`.
    - Telas de hoje: `Antes` e `Antes2`.
  - **Tablet:** `TabletAntes`, `TabPDV`, `TabPedidos`, `TabVenda`, `TabSalao`, `TabCozinha`, `TabCardapio`, `TabCaixa`.
  - **Notebook:** `NotebookAntes`, `NbPDV`, `NbVenda`, `NbSalao`.
- Embaixo de cada tela há uma nota cinza com o "porquê". Ela vale como critério de aceite.
- **Atenção:** os quadros usam um kit de mentira (`kit/comandou.css`, classes `.row`, `.sheet`, `.tabs`…) só para desenhar. **Não copie esse CSS.** Implemente com o design system do app (`apps/web/src/design-system`, tokens `--cm-*`). As medidas, a ordem e o comportamento é que valem.

## 2. Repositório e como rodar

- Monorepo pnpm: React 19 + Vite 7 no `apps/web`, NestJS no `apps/api`, tipos e releases em `packages/shared`.
- Rodar só o web:
  ```bash
  pnpm install --filter "@comandou/web..."
  pnpm --filter @comandou/shared build   # sem isso o Vite não acha @comandou/shared
  pnpm --filter @comandou/web dev        # porta 5173
  ```
- **Sistema de exemplo** (sem login, com dados do Fumaça Burger & Co.): `http://localhost:5173/experimente?tela=pdv`.
  - Outras telas pelo mesmo `?tela=` ou mandando `window.postMessage({source:'comandou-site', go:'/caminho'}, location.origin)`.
  - O servidor de mentira fica em `apps/web/src/sandbox` (rotas em `sandbox/server/routes*.ts`, dados em `site/demo-data.ts`).
  - Equipe, Loja online, Fiscal, Reservas, Impressão, WhatsApp, IA e Conta aparecem como "fora do teste" no sandbox. Para elas, leia o código.
- Prints para conferir: Playwright com Chrome em **390×844** (celular), **1180×820** e **820×1180** (tablet deitado e em pé) e **1440×900** (notebook). Confira também 375×667 (celular baixo).

## 3. Regras de design que continuam valendo

Leia inteiro `.claude/skills/comandou-design/SKILL.md`. Resumo do que mais pesa aqui:
- Cores, raios e sombras só pelos tokens `--cm-*` de `design-system/tokens.css`. O laranja (`#E23A00`, botão `#D63400`) só vai na **ação principal, no item ativo ou no foco**. **Um botão principal por tela.**
- Nada de degradê decorativo, vidro, título pequeno em maiúsculas, borda colorida só de um lado ou ícone dentro de quadrado colorido.
- Toque mínimo de **44 px no celular** e **48 px no tablet**. Fonte Inter. Modo escuro em ardósia (os dois blocos de `tokens.css`).
- Campo de busca: o texto de dica é só **"Pesquisar"**.
- Valor em dinheiro **nunca quebra entre "R$" e o número** (use `white-space: nowrap` no valor ou espaço sem quebra). Isso apareceu nos quadros e foi corrigido em 30/11; confira nos prints de 375 px.
- Linhas `--cm-border` são transparentes: não volte para cinza chapado.
- Menu lateral do computador (`app-frame.tsx`, `RailMode`): 264 px aberto, itens de 42 px, letra de 16 px, ícone de 22 px, três jeitos (aberto, mouse, fechado). **Não mexa nele no notebook.** No notebook o menu fica exatamente como está.

### Mudança aprovada nesta rodada: transições de app instalado (só no app da equipe)

O skill hoje diz que "troca de tela inteira não anima" (por causa do pisca do iPhone, 0.230.1). **O David aprovou animar a navegação do app da equipe**, desde que siga estas regras:

| O quê | Como anima | Tempo e curva |
|---|---|---|
| Trocar de aba (barra de baixo / trilho) | **Não anima a tela.** Troca na hora; só a pílula do item ativo corre até a aba nova | 280 ms, `--cm-spring-snappy` (cubic-bezier(0.34,1.32,0.5,1)) |
| Abrir tela de dentro (ex.: Menu › Caixa) | A nova entra da direita (`translateX(100%) → 0`); a de trás recua para `translateX(-24%)` | Entrar 280 ms, voltar 200 ms, `--cm-spring-smooth` (cubic-bezier(0.32,0.72,0,1)) |
| Folha (pedido, mesa, opções do item, receber, loja) | Sobe de baixo (`translateY(104%) → 0`); fundo escurece com opacidade **só no véu** | Abrir 300 ms, fechar 200 ms, smooth |
| Nova venda | Tela cheia que sobe por cima de tudo, inclusive da barra de abas | 300 / 200 ms, smooth |
| Barra da sacola, aviso (toast) | Entram com transform | Entrar 300 ms snappy, sair 200 ms smooth |
| Seletores (etapas, mesas/comandas, tipo de venda) | O fundo do item escolhido desliza | 260 ms, snappy |

- **Só `transform`.** Nunca `opacity` na tela nem em nada que cubra a tela. A única opacidade permitida é a do véu escuro atrás da folha.
- Nada passa de 300 ms. `prefers-reduced-motion: reduce` → tudo sem animação.
- Camada própria (`will-change: transform`) só durante a animação.
- Voltar: botão ‹ no topo e, no celular, puxar da borda esquerda (gesto). Android: o voltar do sistema fecha a folha aberta ou volta a tela de dentro.
- **Continua sem animação de tela:** o cardápio do cliente (`pages/public`, `.screen`) e o acompanhamento do pedido (`PublicOrderPage`). Não toque neles; os testes `motion.test.tsx` e `PublicOrderPage.test.tsx` seguem valendo.
- Quando terminar, **atualize o skill `comandou-design`** com estas regras. Escreva que valem só para o app da equipe e explique por quê. E crie um teste que falhe se uma transição de tela do app da equipe usar `opacity`.

## 4. Os três aparelhos

| | Celular | Tablet | Notebook |
|---|---|---|---|
| Largura | até 599 px | 600 a 1099 px | 1100 px ou mais |
| Navegação | Barra de abas embaixo: **Hoje, Pedidos, [Vender], Salão, Menu** | **Trilho de ícones com nome à esquerda (88 px)**, com Vender em destaque no alto e Menu no pé | Menu lateral de hoje (não muda) |
| Detalhe | Folha que sobe ou tela de dentro | **Painel à direita**, sem cobrir a lista | Gaveta ou painel ao lado, como hoje |
| Movimento | Seção 3 | Painel troca o conteúdo na hora; folhas só para escolhas rápidas | Como hoje |
| Toque | 44 px | 48 px | Mouse e teclado; atalhos F2, Esc, Ctrl+Enter, Ctrl K continuam |

- **Confira os pontos de corte que o app já usa** (procure `max-width`/`min-width` em `app/` e `design-system/`) e combine com o David antes de trocar. O desenho usa 599/1099, mas o que importa é: celular em pé, tablet (deitado e em pé) e computador.
- Tablet em pé (820×1180): o trilho continua; listas com painel viram uma coluna quando não couber, e o painel abre por cima como folha larga.
- As duas abas do meio do celular (Pedidos e Salão) são escolha da pessoa. Já existe `TAB_PREFERENCE` em `app/AppShell.tsx`: `['/', '/pedidos', '/mesas', '/cozinha', '/caixa', '/entregas', '/cardapio']`. A tela Menu tem "Suas abas · Trocar". Hoje, Vender e Menu são fixas.

## 5. Peças novas (crie no design system antes das telas)

1. **Barra de abas do celular**: 5 itens, Vender no meio como botão laranja, contador no ícone (pedidos em análise), ponto no Salão quando alguma mesa chama, pede conta ou mandou Pix. Pílula que corre (seção 3).
2. **Trilho do tablet**: 88 px, logo, Vender (60×48 laranja), Hoje, Pedidos, Salão, Cozinha, Caixa, Cardápio e Menu no pé. Item de 76×62 com ícone num fundo de 52×30 que fica tingido quando ativo.
3. **Pilha de telas de dentro**: abrir e voltar com a animação da seção 3, guardando a rolagem de cada tela. **Confira como o roteador do app funciona** (`app/StaffApp.tsx`) e faça a pilha em cima dele: a URL continua mandando.
4. **Folha (sheet)**: alça, título, subtítulo, X, corpo que rola e pé preso com os botões. Alturas: pequena (~390 px), grande (até ~720 px). Arrastar para baixo fecha.
5. **Painel lateral (tablet)**: cabeçalho, corpo que rola, pé preso. Abre ao lado da lista; a linha escolhida ganha contorno laranja de 2 px.
6. **Linha de lista** (64 px no celular): ícone em círculo de 40 px, título, linha de apoio, valor e o botão do próximo passo **com nome** à direita. Tocar na linha abre o detalhe; o botão faz a ação sem abrir.
7. **Seletor com fundo que desliza**: etapas, mesas/comandas, tipo de venda, período.
8. **Doca de baixo**: botões fixos acima da barra de abas (ou no pé, quando a tela não tem abas).
9. **Faixa "Precisa de você"**: fila do que pede ação agora, um botão por linha. Some o item resolvido. Quando não tem nada: "Tudo em dia".
10. **Aviso (toast)**: curto (até ~36 letras), sai sozinho em 2,6 s.
11. **Faixa sem internet**: 30 px no topo quando o modo offline está ativo e sem conexão. Use a lógica que já existe em `app/OfflineBanner.tsx` e `lib/offline.ts`; mude só a forma.
12. **Cores de série para gráficos** (validadas para daltonismo no claro e no escuro, ordem fixa Pix, Crédito, Débito, Dinheiro): claro `#00b894`, `#257de0`, `#ee7fac`, `#6a4ce2`; escuro `#00a888`, `#338ced`, `#e24d8b`, `#9887ef`. Viram tokens; não reutilize cores de status (verde, âmbar, vermelho) como série.

## 6. Tela por tela

Os caminhos de código são o ponto de partida. **Confira cada um** (`git grep` pelo título da tela) antes de editar.

### Operação

| Tela | Código | Celular | Tablet | Notebook |
|---|---|---|---|---|
| **Hoje** (era PDV) | `pages/pdv/PdvPage.tsx`, `home.css` | Topo com logo, "Boa noite, Thiago", Pesquisar e sino. Pílulas "Loja aberta ▾" (abre folha: aberta, pausar 30 min, fechar) e "Caixa 1 aberto" (abre o Caixa). **Precisa de você** (novo pedido: Aceitar; mesa chamando: Atender; Pix para conferir: Conferir; pedido atrasado: Ver). Vendas de hoje (total, pedidos, ticket, em andamento). Pedidos agora (4 números que levam a Pedidos na etapa). Os botões de 30 px (`.hcard__act`) somem. | Coluna "Precisa de você" (mesa chamando, Pix, pedido que quer cancelar, estoque acabando) e quadro de Análise, Produção e Prontos com o próximo passo escrito em botão de 48 px; o mais antigo leva o botão laranja | **Coluna "Agora"** antes das etapas (pedido que quer cancelar, mesa chamando, Pix, atraso), saindo do botão vermelho do topo do quadro. O cartão tem **botão com nome** (Aceitar, Pronto, Entregue, Saiu com…), não ícone. **Os 4 ícones sem nome do topo viram um botão "Loja online ▾"**. O resto fica |
| **Pedidos** | `pages/orders/OrdersPage.tsx`, `orders.css` | Seletor de 4 etapas com número (Análise fica laranja quando tem pedido), frase de resumo ("6 em produção · o mais antigo há 18 min"), um pedido por linha. Vazio com texto próprio por etapa | Lista à esquerda (432 px) e pedido aberto no painel; aceitou, o próximo da fila abre sozinho | Fica (o quadro do PDV resolve) |
| **Pedido aberto** | `features/orders/OrderDetailModal.tsx` | Folha grande: número, canal, "feito às 20:36 · há 5 min", barra de 4 etapas, cliente com Ligar e WhatsApp, endereço com Rota, itens, observação, totais, forma de pagamento. Pé: Recusar e o próximo passo; depois de aceito, Imprimir no lugar de Recusar. **Sem ícones em bolinhas coloridas** | No painel, cliente e entrega lado a lado | Fica |
| **Nova venda** | `features/orders/NewSaleModal.tsx` | Tela cheia por cima de tudo, com X. Tipo (Balcão, Mesa N, Retirada, Entrega) num seletor, Pesquisar, categorias, grade de **2 colunas** (foto, nome inteiro, preço, +). Se o item dá pontos de fidelidade, o selo "+44 pts" fica **sobre a foto**, no canto de baixo à esquerda (na linha do preço não cabe). Tocar soma; o número aparece na foto e a borda fica laranja. **Barra "Ver sacola · N · R$" presa embaixo**; a sacola é uma folha com cada item (− n +), cliente opcional, total e "Lançar na mesa 6 · R$". Mesa livre tocada no Salão abre a venda já com a mesa | Tela cheia: grade de 4 colunas na altura toda; **comanda inteira à direita** (tipo, cliente, itens com − n +, observação, desconto, total, Lançar). Nada cortado na borda | **Os itens saem de baixo da grade e vão para o painel "Pedido" da direita**, entre Tipo de atendimento e Total. A grade ganha a altura toda (3 fileiras). Atalhos iguais |
| **Opções do item** | dentro da Nova venda (confira; o garçom tem `waiter/ItemEditor.tsx`) | Folha: foto pequena, nome, descrição. Obrigatório primeiro com selo "Obrigatório" (vira "Escolhido"). Opcionais com caixinha e preço. Observação. Pé com − n + e "Adicionar · R$ total"; sem escolher o obrigatório, o botão diz "Escolha o ponto da carne" e fica apagado | Janela no centro | Fica |
| **Receber a conta** | `features/payments/PaymentModal.tsx`, `features/payments/CloseOrderPanel.tsx`, `sale-split.tsx` | Tela de dentro: falta receber em destaque, "Tirar taxa", dividir (Não dividir, Por pessoa, Por item), as partes com situação (paga, agora, depois), formas em botões de 60 px (Pix, Crédito, Débito, Dinheiro), CPF na nota, Vale-refeição ou fiado. Botão: "Receber R$ 85,58 no crédito" | No painel da mesa, com teclado de valor | Fica |
| **Salão** | `pages/tables/TablesPage.tsx`, `salon.css` | Seletor Mesas/Comandas, filtros (Todas, Livres, Ocupadas, Conta) e mesas em **3 colunas**, com a situação escrita (Chamando, Conta, Pix, tempo e valor). Livre: borda tracejada e "Livre · 4 lugares" | Mesas em 5 colunas e a mesa tocada no painel; dá para ir de mesa em mesa sem fechar nada | **A mesa abre num painel fixo à direita do mapa (~440 px)**, não numa janela por cima. "Escanear mesa" deixa de ser o botão laranja e vira botão comum |
| **Mesa** | `features/salon/TabModal.tsx` | Folha: avisos no topo (chamou o garçom com Atender; Pix enviado; **"Falta a cozinha terminar" com Marcar pronto**), falta receber, consumo, taxa, já pago, pedidos da mesa com situação, pé com "+ Pedido" e "Receber R$". **Receber fica apagado enquanto algum pedido da mesa não estiver pronto** (regra que já existe) | No painel do Salão | No painel do Salão |
| **Reservas** | `pages/reservations/ReservationsPage.tsx`, `pages/reservations/` | Faixa da semana com quantas reservas tem cada dia, "Hoje · 4 reservas · 20 pessoas", filtros por situação, lista por horário com a situação escrita e Confirmar na linha, "Reservas pelo cardápio" com Copiar link, botão flutuante Nova reserva | Agenda do dia e a reserva ao lado | Fica |
| **Cozinha** | `pages/kitchen/KitchenPage.tsx`, `kitchen/` | Uma etapa por vez; o mais antigo em destaque | Três colunas largas (~337 px); o nome do item cabe inteiro numa linha; botão de 48 px no pé de cada pedido (Começar, Tudo pronto); o mais antigo leva o laranja; atraso com contorno vermelho inteiro; faixa "A produzir" embaixo | Fica |
| **Caixa** | `pages/cash/CashPage.tsx` | Gaveta primeiro (na gaveta agora, fundo, vendas em dinheiro, suprimentos, sangrias), vendido no turno com barra das formas, últimos movimentos. Doca: Sangria, Suprimento, Fechar caixa. Sangria e suprimento numa folha com valores rápidos (R$ 50, 100, 200, 300) | Resumo e ações grandes à esquerda; **movimentos do turno em lista à direita** (a tabela de 9 colunas some) | Fica |
| **Fechar o caixa** | `CashPage.tsx`, `features/payments/close-math.ts` | Uma forma por vez, com barra de andamento: digitou o contado, mostra se bateu ou quanto faltou; "Fechar caixa" só aparece com as 4 conferidas. **Decisão pendente, seção 10** | Conferência no painel do Caixa | Fica |
| **Entregas** | `pages/deliveries/DeliveriesPage.tsx` | Prontos, Na rua e Entregadores; quem leva se escolhe tocando na pessoa | Lista e mapa lado a lado | Fica |

### Cardápio, estoque e fiscal

| Tela | Código | Celular | Tablet | Notebook |
|---|---|---|---|---|
| **Cardápio** | `pages/menu/MenuPage.tsx`, `pages/menu/` | Esgotar no interruptor da própria linha; adicionar na pílula; Complementos, Cardápios e Famílias na faixa de cima | Categorias (208 px), itens com interruptor "à venda" e o item aberto no painel, **salvando sozinho** ("Salvo agora"). Nada de Editar cortado na borda | Fica |
| **Estoque** | `pages/stock/StockPage.tsx`, `pages/stock/`, `StockInventory.tsx` | O que acaba primeiro, com dias de duração; Entrada, Perda e Contar na doca; contar item por item | Lista e insumo lado a lado | Fica |
| **Fiscal** | `pages/fiscal/`, `features/fiscal/FiscalSection.tsx` | Situação no topo (NFC-e em produção), seletor NFC-e / NF-e / Recebidas, "Precisa de você" (recusada: Corrigir; sem resposta: Tentar), o dia em 3 números, notas de hoje com a situação escrita, aviso do certificado | Lista e nota ao lado | Fica |

### Gestão, sistema, conta e apps

| Tela | Código | Celular | Tablet | Notebook |
|---|---|---|---|---|
| **Loja online** | `pages/online-store/OnlineStorePage.tsx` | Aberta, pausar ou fechar no topo + "Aceitar sozinho"; link com QR e Copiar; números de hoje; seções em lista (Funcionamento, Entrega, Pagamentos, Aparência com **logo com IA**, Banners, Cupons e fidelidade) | Seções e prévia lado a lado | Fica (só o botão do topo do PDV) |
| **Clientes** | `pages/customers/CustomersPage.tsx`, `pages/customers/` | Busca primeiro; os 5 números viram uma faixa de 3; filtros numa linha que corre; aniversários num cartão; um cliente por linha com pedidos e total | Lista e ficha lado a lado | Fica |
| **Financeiro** | `pages/finance/FinancePage.tsx` | Mês com setas, números em 2 × 2, contas da semana (quadro da 1ª rodada) | Duas colunas | Fica |
| **Relatórios** | `pages/reports/ReportsPage.tsx` | Período (Hoje, Semana, Mês) e mês com setas; 4 números com comparação; barras por dia da semana (uma cor só, `--s2`, com título nas barras); relatórios em lista com o que cada um achou | Lista e relatório lado a lado | Fica |
| **Equipe** | `pages/team/TeamPage.tsx` | "No turno agora" com o que cada um faz, "Fora do turno"; tocar abre PIN, papel e ganhos; quem não entrou tem Criar PIN | Lista e pessoa lado a lado | Fica |
| **Agenda pessoal** | `pages/agenda/` | Dia em lista, no padrão das Reservas | Semana com o dia ao lado | Fica |
| **Ajustes** | `pages/account/SettingsPage.tsx`, `features/shell/DeviceSettings.tsx` | Grupos (Restaurante, Ligações com outros sistemas, Este aparelho). Cada linha diz como está (ex.: "iFood ligado · 1 item sem vínculo"). Cadeado: só gerente muda | Grupos e ajuste lado a lado | Fica |
| **Impressão** | `pages/printing/PrintingPage.tsx` | O problema primeiro (impressora desligada, quantas esperando, "Mandar para a do caixa"), impressoras com Teste, fila com Tirar e Imprimir de novo | Duas colunas | Fica |
| **Apps de delivery, WhatsApp, IA, Chamados** | `IntegrationsPage.tsx`, `WhatsAppPage.tsx`, `AiAgentPage.tsx`, `TicketsPage.tsx` | Uma tela de dentro cada; o padrão de Ajustes | Lista e detalhe | Fica |
| **Menu** (era Mais) | rota `/mais` (`AppShell.tsx`, `StaffApp.tsx`) | Perfil, "Suas abas · Trocar" e as áreas em quadrados de 3 colunas **com a situação dentro** (Cozinha "6 na cozinha", Estoque "2 acabando", Financeiro "2 vencidas"). Uma rolagem só | O que não cabe no trilho | Menu lateral de hoje |
| **Busca** | `features/shell/GlobalSearch.tsx` | Tela cheia por cima; resultados juntos (pedidos, clientes, telas) com o termo marcado e a ação na linha (Aceitar) | A mesma, aberta no topo | Ctrl K de hoje |
| **Avisos** | `features/shell/NewsBell.tsx`, `TableCalls.tsx` (confira) | Sino no topo do Hoje abre folha; o que pede ação está em Precisa de você | Sino no trilho | Fica |
| **Conversas** | `features/chat/` | Clientes e Equipe num seletor; "IA respondendo" com interruptor; "Precisa de uma pessoa" em cima; o pedido do cliente aparece na conversa | Lista e conversa lado a lado | Fica |
| **Conta, Assinatura, Novidades, Uso de IA** | `AccountPage.tsx`, `pages/account/`, `PlanPage.tsx`, `ReleasesPage.tsx`, `AiUsagePage.tsx` | Uma tela: você, assinatura (em dia, próxima fatura, faturas), Novidades, Uso de IA, Falar com a Comandou, tema escuro, sons, Sair embaixo | Igual, em painel | Fica |
| **Entrar** | `LoginPage.tsx`, `PinPad.tsx`, `features/staff/StaffPin.tsx` | "Quem está entrando?" com as pessoas do aparelho; tocar no nome pede o PIN; teclas de 64 px; Esqueci e Apagar; e-mail e senha embaixo | PIN no centro | Fica |
| **Primeiros passos** | `features/onboarding/` | **Fica como está** (mudou na 0.286 e na 0.287.2) | Fica | Fica |
| **App do garçom** | `waiter/` | Mesa: "N itens prontos para levar" com Levei, falta pagar, pedidos com situação, doca "Pediu a conta" e "Adicionar itens" com nome; abas Mesas, Meus pedidos, Chat, Perfil. "Pedir cancelamento" sai do meio da tela (**decisão pendente**) | Mesmo jeito do Salão no tablet | Não se usa |
| **App da cozinha** | `kitchen/KitchenApp.tsx` | Igual à Cozinha do celular | Três colunas largas | Fica |
| **App do entregador** | `driver/`, `features/delivery/DriverPanel.tsx`, `DriverTabs.tsx` | A entrega da vez inteira: mapa com a rota, endereço, cobrança (ex.: "Cobrar R$ 80,60 no Pix"), Ligar, WhatsApp e Rota em botões de 56 px, "Cheguei no endereço" e depois "Entregue"; a próxima embaixo; abas Na rua, Prontos, Ganhos, Perfil | Não se usa | Não se usa |
| **Cardápio do cliente** | `pages/public/` | **Não mexer** (refeito da 0.256 à 0.285.3) | Não mexer | Não mexer |

## 7. Regras de negócio que o desenho respeita

- **Sem internet (0.287.0):** só dinheiro dá para receber; fica no aparelho e sobe quando a conexão volta. Cartão, Pix, desconto, acréscimo e taxa de entrega precisam de internet.
  - No Receber, as outras formas ficam apagadas e aparece o aviso "Sem internet: só dinheiro".
  - Fechar a conta da mesa funciona e a mesa fica livre na hora.
  - Conferir um Pix enviado pelo cliente precisa de internet.
  - Não mude a lógica de `lib/offline.ts`, `offline-overlay.ts`, `CloseOrderPanel` e `PaymentModal`; só a apresentação.
- **Mesa só recebe quando a cozinha terminou:** o aviso "Falta a cozinha terminar" tem "Marcar pronto" e o Receber fica apagado até lá.
- Pedido lançado pela equipe vai direto para Produção. Do cardápio online, entra em Análise, a não ser com "Aceitar sozinho".
- Taxa de serviço de 10%, com "Tirar".
- O próximo passo de um pedido de delivery pronto é "Saiu" (escolher quem leva). Nos outros canais, é "Entregue".

## 8. O que não mexer

- O cardápio do cliente, o acompanhamento do pedido (`PublicOrderPage`), o site e a criação pelo site (`site/`, 0.286), os Primeiros passos.
- O notebook, fora as três mudanças da seção 6 (PDV, Nova venda e Salão).
- A lógica do modo offline, pagamentos, notas fiscais e permissões (`useCan`). Só a interface muda.
- A API: se uma tela pedir dado que não existe, pare e pergunte ao David.

## 9. Ordem sugerida (uma fase por vez, com prints e ok do David)

1. **Base:** pontos de corte, barra de abas do celular, trilho do tablet, pilha de telas de dentro, folha, painel, seletor que desliza, toast, faixa sem internet, tokens de série. Atualize o skill. Crie o teste de "sem opacidade na troca de tela".
   - Imagens: `telas/geral/Componentes.png`, `Navegacao.png`, `Movimento.png`, `Aparelhos.png`; `telas/tablet/TabPDV.png` (trilho); `telas/prototipo/04-pedido-aberto.png` (folha), `15-caixa.png` (tela de dentro), `07-receber.png` (aviso no topo), `18-sem-internet-salao.png` (faixa).
2. **Vender e atender no celular:** Hoje, Pedidos, Pedido, Nova venda + sacola + opções do item, Salão, Mesa, Receber. Use o quadro `Prototipo` como referência de comportamento.
   - Imagens: `telas/celular/` Hoje, Pedidos, Pedido, NovaVenda, Item, Sacola, Salao, Mesa, Receber (claro e `escuro/`); `telas/prototipo/01` a `13` e `18` a `21`. Como está hoje: `telas/antes/Antes.png` e `Antes2.png`.
3. **Tablet, mesmas telas:** Hoje, Pedidos, Nova venda, Salão e Mesa com painel.
   - Imagens: `telas/tablet/` TabPDV, TabPedidos, TabVenda, TabSalao (claro e `escuro/`). Hoje: `telas/antes/TabletAntes.png`.
4. **Notebook, as três mudanças:** coluna Agora + botões com nome + "Loja online ▾"; itens no painel da Nova venda; painel da mesa no Salão.
   - Imagens: `telas/notebook/` NbPDV, NbVenda, NbSalao (claro e `escuro/`). O que fica e o que muda: `telas/antes/NotebookAntes.png`.
5. **Produzir e fechar:** Cozinha (celular e tablet), Caixa, Fechar o caixa (depois da decisão), Entregas.
   - Imagens: `telas/celular/` Cozinha, Caixa, FecharCaixa, Entregas; `telas/tablet/` TabCozinha, TabCaixa; `telas/prototipo/14` a `16`.
6. **Retaguarda e gestão no celular e no tablet:** Cardápio, Estoque, Fiscal, Loja online, Clientes, Financeiro, Relatórios, Equipe, Reservas, Agenda.
   - Imagens: `telas/celular/` Cardapio, Estoque, Fiscal, LojaOnline, Clientes, Financeiro, Relatorios, Equipe, Reservas; `telas/tablet/TabCardapio.png`; `telas/prototipo/17-loja-online.png`. Para o tablet das outras telas, a regra está no `telas/geral/Inventario.png`.
7. **Sistema, conta e apps:** Menu, Busca, Avisos, Conversas, Ajustes, Impressão, integrações, Conta, Entrar, garçom, entregador e app da cozinha.
   - Imagens: `telas/celular/` Menu, Busca, Conversas, Ajustes, Impressao, Conta, Login, Garcom, Entregador; como está hoje: `telas/antes/Antes.png` (Mais) e `Antes2.png` (garçom).

**Para cada fase dar como pronta:**
- Prints em 390×844, 375×667, 1180×820, 820×1180 e 1440×900, claro e escuro.
- Nada cortado na borda e nenhum toque menor que 44 px (celular) ou 48 px (tablet).
- Um botão laranja por tela.
- A rolagem é uma só por tela: nada de rolagem dentro de rolagem, a não ser no corpo da folha.
- Testes do web passando (`pnpm --filter @comandou/web test`; confira o comando no `package.json`) e o novo teste de movimento.
- Nenhuma regra da seção 3 quebrada.

## 10. Decisões que o David ainda precisa tomar (pergunte antes de fazer)

1. **Fechar o caixa às cegas:** a pessoa digita o que contou e só depois vê o esperado. Hoje o esperado aparece antes e existe "Confirmar valores esperados", que preenche tudo. O desenho propõe tirar esse botão.
2. **Garçom:** "Pedir cancelamento" sai do meio da tela da mesa e vai para o menu "…" da mesa.
3. **Pontos de corte:** 599/1099 do desenho ou os que o app já usa.
4. **Tablet em pé:** painel por cima (folha larga) ou lista em uma coluna, tela por tela.

## 11. Dados de exemplo usados nos quadros

Fumaça Burger & Co., segunda, 30 de novembro, ~20:41.
- **Pessoas:** gerente Thiago Ferraz; garçons Paula e Ruan; entregadores Marcos e Diego.
- **Pedidos em análise:** #18599 (delivery, Ana Almeida, R$ 80,60) e #18600 (retirada, Bruno Hashimoto, R$ 56,80).
- **Mesas:**
  - Mesa 5: Família Rocha, comanda 12, R$ 256,74, com #18594 em preparo há 18 min.
  - Mesa 2: R$ 232,43.
  - Mesa 4: chamando.
  - Mesa 7: pediu a conta.
  - Mesa 10: Pix de R$ 88,77.
- **Caixa 1:** R$ 540,00 na gaveta e R$ 5.393,00 no turno (Pix 2.480, Crédito 1.310, Débito 963, Dinheiro 640).

Servem só para comparar print com quadro. No app, os dados vêm do sandbox.
