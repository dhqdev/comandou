# Índice das telas

Cada quadro do canvas, com a imagem no tema claro, a do tema escuro (celular, tablet e notebook),
a página HTML que abre no navegador e a nota do canvas que explica o porquê (vale como critério de aceite).

Caminhos relativos à pasta `comandou-redesign/`.

## Os três aparelhos e as peças

### Proposta (`Main`)
- Imagens: `telas/geral/Main.png`
- Página: `html/Main.html`

### Navegação nova (`Navegacao`)
- Imagens: `telas/geral/Navegacao.png`
- Página: `html/Navegacao.html`
- Nota do canvas:
  > Escopo: agora entram todas as telas do celular, inclusive o app do garçom e o do entregador (fim da página).
  > O cardápio do cliente foi refeito há pouco (0.256 a 0.285.3) e fica como está, sem animação de tela.
  > Conferido com a main na 0.287.2: a criação pelo site e os Primeiros passos acabaram de mudar e ficam fora; receber em dinheiro sem internet (0.287.0) entrou no Receber e no protótipo.

### Componentes (`Componentes`)
- Imagens: `telas/geral/Componentes.png`
- Página: `html/Componentes.html`

### Movimento (toque para ver) (`Movimento`)
- Imagens: `telas/geral/Movimento.png`
- Página: `html/Movimento.html`
- Nota do canvas:
  > Decidido (30/11): o app da equipe ganha as transições de app baixado. Tela de dentro desliza da direita, folha sobe de baixo, voltar puxando da borda, aba troca na hora.
  > Só transform, nunca opacidade na tela, até 300 ms. O cardápio do cliente segue sem animação de tela (iPhone, 0.230.1).

### Um app, três aparelhos (`Aparelhos`)
- Imagens: `telas/geral/Aparelhos.png`
- Página: `html/Aparelhos.html`

### Todas as telas nos três aparelhos (`Inventario`)
- Imagens: `telas/geral/Inventario.png`
- Página: `html/Inventario.html`

## Celular (390 × 844)

### Hoje (`Hoje`)
- Imagens: `telas/celular/Hoje.png` · `telas/celular/escuro/Hoje.png`
- Página: `html/Hoje.html`
- Nota do canvas:
  > Hoje (tela nova): no celular ela entra no lugar do PDV.
  > • Fila do que precisa de você, do mais urgente ao menos: aceitar, mesa chamando, Pix, atraso.
  > • Cada linha se resolve com um botão de 44 px, sem abrir o quadro.
  > • Loja aberta e caixa viram pílulas no topo; tocar abre a folha (pausar 30 min, fechar, aceite automático).

### Menu (`Menu`)
- Imagens: `telas/celular/Menu.png` · `telas/celular/escuro/Menu.png`
- Página: `html/Menu.html`
- Nota do canvas:
  > Menu (no lugar do Mais):
  > • Uma área por quadrado, com a situação dentro (Caixa aberto, 2 acabando, 2 na rua).
  > • Subtelas (Itens, Famílias, Grupos…) moram dentro da área: de 1.230 px de quadrados para uma tela só.
  > • Suas abas: mostra e troca as abas da pessoa.

### Pedidos (`Pedidos`)
- Imagens: `telas/celular/Pedidos.png` · `telas/celular/escuro/Pedidos.png`
- Página: `html/Pedidos.html`
- Nota do canvas:
  > Pedidos:
  > • Etapas num seletor de 4 partes que cabe na largura, com o número de cada uma.
  > • Um pedido por linha de 84 px: 6 a 7 por tela (hoje 1 a 2).
  > • O próximo passo (Aceitar, Pronto, Saiu, Entregue) tem nome e 44 px; tocar na linha abre a folha.
  > • Deslizar a linha para a esquerda: Recusar ou Cancelar.

### Pedido (folha) (`Pedido`)
- Imagens: `telas/celular/Pedido.png` · `telas/celular/escuro/Pedido.png`
- Página: `html/Pedido.html`
- Nota do canvas:
  > Pedido (folha):
  > • Sobe de baixo por cima da lista; puxar para baixo fecha e a lista continua onde estava.
  > • Etapa em barrinhas, cliente com Ligar e WhatsApp, endereço que abre a rota.
  > • Rodapé fixo: Recusar + o passo seguinte. Imprimir, desconto e o resto ficam em Mais ações.

### Nova venda (`NovaVenda`)
- Imagens: `telas/celular/NovaVenda.png` · `telas/celular/escuro/NovaVenda.png`
- Página: `html/NovaVenda.html`
- Nota do canvas:
  > Nova venda (botão Vender, no meio das abas):
  > • Abre por cima de qualquer aba, em tela cheia.
  > • Tipo de atendimento num seletor; a mesa escolhida aparece nele.
  > • Produtos em 2 colunas com + de 44 px; a sacola fica presa embaixo com o total.

### Sacola (folha) (`Sacola`)
- Imagens: `telas/celular/Sacola.png` · `telas/celular/escuro/Sacola.png`
- Página: `html/Sacola.html`
- Nota do canvas:
  > Sacola (folha):
  > • Quantidade, opções e observação de cada item no mesmo lugar.
  > • Cliente e PIN opcionais numa linha só.
  > • Um botão diz o que vai acontecer: Lançar na mesa 6.

### Salão (`Salao`)
- Imagens: `telas/celular/Salao.png` · `telas/celular/escuro/Salao.png`
- Página: `html/Salao.html`
- Nota do canvas:
  > Salão:
  > • Escanear vira ícone no topo; as mesas começam logo abaixo dos filtros.
  > • Mesas e Comandas num seletor só (delivery e para levar ficam em Pedidos).
  > • Cada mesa diz a situação em texto e cor: chamando, conta, Pix, tempo e valor.

### Mesa (folha) (`Mesa`)
- Imagens: `telas/celular/Mesa.png` · `telas/celular/escuro/Mesa.png`
- Página: `html/Mesa.html`
- Nota do canvas:
  > Mesa (folha):
  > • Falta receber grande no topo e a conta logo embaixo.
  > • Pedidos da mesa com a situação de cada um.
  > • Rodapé com Adicionar pedido e Receber (dividir fica na tela de receber, como hoje).

### Cozinha (`Cozinha`)
- Imagens: `telas/celular/Cozinha.png` · `telas/celular/escuro/Cozinha.png`
- Página: `html/Cozinha.html`
- Nota do canvas:
  > Cozinha:
  > • Uma etapa por vez, com o número de cada uma.
  > • O pedido mais antigo leva o botão principal; atraso no contorno inteiro (âmbar, depois vermelho).
  > • Aqui a pessoa trocou a aba Salão por Cozinha: segurar uma aba deixa escolher outra.

### Caixa (`Caixa`)
- Imagens: `telas/celular/Caixa.png` · `telas/celular/escuro/Caixa.png`
- Página: `html/Caixa.html`
- Nota do canvas:
  > Caixa:
  > • O que importa no turno vem primeiro: quanto tem na gaveta e de onde veio.
  > • Formas de pagamento numa barra; últimos movimentos com Ver todos.
  > • Sangria, Suprimento e Fechar caixa na doca de baixo. Fechar abre a conferência, não fecha direto.

### Entregas (`Entregas`)
- Imagens: `telas/celular/Entregas.png` · `telas/celular/escuro/Entregas.png`
- Página: `html/Entregas.html`
- Nota do canvas:
  > Entregas:
  > • Prontos, Na rua e Entregadores num seletor; o mapa é um botão no topo.
  > • Quem leva se escolhe tocando na pessoa, com a situação dela, não numa lista suspensa.
  > • A doca diz o que vai acontecer: Saiu com Marcos.

### Cardápio (`Cardapio`)
- Imagens: `telas/celular/Cardapio.png` · `telas/celular/escuro/Cardapio.png`
- Página: `html/Cardapio.html`
- Nota do canvas:
  > Cardápio:
  > • Itens, Complementos, Cardápios e Famílias numa faixa só que corre de lado (ponta esmaecida).
  > • Esgotar e voltar a vender no interruptor da própria linha, a tarefa mais comum no celular.
  > • Adicionar item numa pílula acima das abas; Importar com IA fica dentro dela.

### Estoque (`Estoque`)
- Imagens: `telas/celular/Estoque.png` · `telas/celular/escuro/Estoque.png`
- Página: `html/Estoque.html`
- Nota do canvas:
  > Estoque:
  > • Números numa faixa só; o que está acabando vem primeiro, com quantos dias ainda dura.
  > • Entrada, Perda e Contar na doca de baixo: o que se faz no celular recebendo mercadoria.

### Financeiro (`Financeiro`)
- Imagens: `telas/celular/Financeiro.png` · `telas/celular/escuro/Financeiro.png`
- Página: `html/Financeiro.html`
- Nota do canvas:
  > Financeiro:
  > • Mês com setas no topo; números do mês em 2 × 2 com a variação.
  > • Leituras do mês e contas que vencem na semana, com Pagar na linha.
  > • Contas, Fechamentos, Aplicativos, Conciliação e DRE na faixa de cima.

### Protótipo: use como app (`Prototipo`)
- Imagens: `telas/celular/Prototipo.png` · `telas/celular/escuro/Prototipo.png`
- Página: `html/Prototipo.html`
- Nota do canvas:
  > Protótipo: aperte Play e use como app. Troque de aba, abra um pedido, venda alguma coisa, entre no Caixa pelo Menu e volte. As transições são as da proposta.
  > No painel de ajustes, Internet: sem mostra a 0.287: o Receber só aceita dinheiro e avisa que fica no aparelho.

### Opções do item (folha) (`Item`)
- Imagens: `telas/celular/Item.png` · `telas/celular/escuro/Item.png`
- Página: `html/Item.html`
- Nota do canvas:
  > Opções do item:
  > • Folha por cima da venda, sem trocar de tela.
  > • O obrigatório vem primeiro e vira Escolhido quando resolve.
  > • O botão mostra o total com os adicionais; sem o ponto, ele pede o ponto.

### Receber a conta (`Receber`)
- Imagens: `telas/celular/Receber.png` · `telas/celular/escuro/Receber.png`
- Página: `html/Receber.html`
- Nota do canvas:
  > Receber a conta:
  > • Tela de dentro, com formas de 60 px e dividir por pessoa ou por item.
  > • Cada parte paga fica marcada; o botão diz quanto e como.
  > • Sem internet, só Dinheiro fica ativo e o aviso aparece (0.287).

### Fechar o caixa (`FecharCaixa`)
- Imagens: `telas/celular/FecharCaixa.png` · `telas/celular/escuro/FecharCaixa.png`
- Página: `html/FecharCaixa.html`
- Nota do canvas:
  > Fechar o caixa:
  > • Uma forma por vez, com o andamento em cima.
  > • Você digita o que contou e só depois vê o esperado: a conferência vale.
  > • Fechar caixa aparece com as 4 formas conferidas.

### Busca (`Busca`)
- Imagens: `telas/celular/Busca.png` · `telas/celular/escuro/Busca.png`
- Página: `html/Busca.html`
- Nota do canvas:
  > Busca:
  > • Uma busca só para pedidos, clientes e telas.
  > • O resultado já traz a ação: aceitar sem abrir.
  > • Abre por cima de tudo; Cancelar volta.

### Entrar (`Login`)
- Imagens: `telas/celular/Login.png` · `telas/celular/escuro/Login.png`
- Página: `html/Login.html`
- Nota do canvas:
  > Entrar:
  > • Quem usa o aparelho aparece primeiro; tocar no nome pede o PIN.
  > • Teclas de 64 px, com Esqueci e Apagar no lugar de sempre.
  > • E-mail e senha continuam embaixo.

### Reservas (`Reservas`)
- Imagens: `telas/celular/Reservas.png` · `telas/celular/escuro/Reservas.png`
- Página: `html/Reservas.html`
- Nota do canvas:
  > Reservas:
  > • A semana numa faixa, com quantas reservas tem cada dia.
  > • O dia em lista por horário, com a situação escrita.
  > • Confirmar na própria linha; Nova reserva no botão flutuante.

### Clientes (`Clientes`)
- Imagens: `telas/celular/Clientes.png` · `telas/celular/escuro/Clientes.png`
- Página: `html/Clientes.html`
- Nota do canvas:
  > Clientes:
  > • Busca primeiro; os cinco números viram uma faixa de três.
  > • Filtros numa linha que corre, não uma lista em pé.
  > • Um cliente por linha, com pedidos e quanto já gastou.

### Equipe (`Equipe`)
- Imagens: `telas/celular/Equipe.png` · `telas/celular/escuro/Equipe.png`
- Página: `html/Equipe.html`
- Nota do canvas:
  > Equipe:
  > • Quem está no turno agora e o que está fazendo.
  > • Tocar na pessoa abre PIN, papel e ganhos.
  > • Quem ainda não entrou ganha o botão Criar PIN.

### Relatórios (`Relatorios`)
- Imagens: `telas/celular/Relatorios.png` · `telas/celular/escuro/Relatorios.png`
- Página: `html/Relatorios.html`
- Nota do canvas:
  > Relatórios:
  > • Período no seletor e o mês com setas.
  > • Os quatro números que importam em cima, com a comparação.
  > • Cada relatório numa linha com o que ele achou; perdas em destaque.

### Loja online (`LojaOnline`)
- Imagens: `telas/celular/LojaOnline.png` · `telas/celular/escuro/LojaOnline.png`
- Página: `html/LojaOnline.html`
- Nota do canvas:
  > Loja online:
  > • Aberta, pausada ou fechada no topo, com Aceitar sozinho.
  > • Link e QR para copiar sem procurar.
  > • Cada parte da loja numa linha que abre por dentro; logo com IA em Aparência.

### Fiscal (`Fiscal`)
- Imagens: `telas/celular/Fiscal.png` · `telas/celular/escuro/Fiscal.png`
- Página: `html/Fiscal.html`
- Nota do canvas:
  > Fiscal:
  > • Em cima, o que precisa de você: nota recusada ou sem resposta, já com o conserto.
  > • O dia em três números.
  > • Notas do dia com a situação escrita e o aviso do certificado.

### Ajustes e sistema (`Ajustes`)
- Imagens: `telas/celular/Ajustes.png` · `telas/celular/escuro/Ajustes.png`
- Página: `html/Ajustes.html`
- Nota do canvas:
  > Ajustes:
  > • Grupos em lista: restaurante, ligações e este aparelho.
  > • Cada linha diz como está (iFood com item sem vínculo, impressora desligada).
  > • O cadeado avisa que só gerente muda.

### Conta (`Conta`)
- Imagens: `telas/celular/Conta.png` · `telas/celular/escuro/Conta.png`
- Página: `html/Conta.html`
- Nota do canvas:
  > Conta:
  > • Você, a assinatura e a ajuda numa tela.
  > • Novidades e uso de IA ficam aqui, não no Menu.
  > • Sair fica embaixo, longe dos toques do dia.

### Impressão (`Impressao`)
- Imagens: `telas/celular/Impressao.png` · `telas/celular/escuro/Impressao.png`
- Página: `html/Impressao.html`
- Nota do canvas:
  > Impressão:
  > • O problema aparece primeiro, com a saída: mandar para a do caixa.
  > • Cada impressora com Teste.
  > • Fila com Tirar; as que falharam têm Imprimir de novo.

### Conversas (`Conversas`)
- Imagens: `telas/celular/Conversas.png` · `telas/celular/escuro/Conversas.png`
- Página: `html/Conversas.html`
- Nota do canvas:
  > Conversas:
  > • Clientes e equipe numa caixa só, com o seletor.
  > • Quem pediu uma pessoa fica em cima, separado da IA.
  > • O pedido do cliente aparece na conversa.

### App do garçom (`Garcom`)
- Imagens: `telas/celular/Garcom.png` · `telas/celular/escuro/Garcom.png`
- Página: `html/Garcom.html`
- Nota do canvas:
  > App do garçom:
  > • A mesa mostra o que falta pagar e o que está pronto para levar.
  > • Levei, Pediu a conta e Adicionar itens com nome.
  > • Pedir cancelamento sai do meio e vai para o menu da mesa.

### App do entregador (`Entregador`)
- Imagens: `telas/celular/Entregador.png` · `telas/celular/escuro/Entregador.png`
- Página: `html/Entregador.html`
- Nota do canvas:
  > App do entregador:
  > • A entrega da vez inteira: mapa, endereço, cobrança e contato.
  > • Ligar, WhatsApp e Rota em botões de 56 px.
  > • Cheguei e depois Entregue no botão grande; a próxima embaixo.

## Protótipo: estados que o quadro `Prototipo` mostra quando você toca

O `Prototipo` é o celular funcionando como app (abas, telas de dentro, folhas, sem internet).
Estas imagens são paradas; o movimento está na seção 3 do BRIEF e a lógica em `fonte/Prototipo.dc.html`.

- `telas/prototipo/01-hoje.png`: Hoje, como abre
- `telas/prototipo/02-pedidos.png`: Pedidos, etapa Análise
- `telas/prototipo/03-pedidos-em-producao.png`: Pedidos, etapa Produção
- `telas/prototipo/04-pedido-aberto.png`: Pedido aberto (folha)
- `telas/prototipo/05-salao.png`: Salão
- `telas/prototipo/06-mesa-aberta.png`: Mesa 5 aberta, com "Falta a cozinha terminar" e Receber apagado
- `telas/prototipo/07-receber.png`: Receber a mesa 5 (o aviso "Mesa 5: tudo pronto" ainda está no topo)
- `telas/prototipo/08-receber-dinheiro.png`: Receber em dinheiro
- `telas/prototipo/09-nova-venda-mesa.png`: Nova venda aberta pela mesa livre 6
- `telas/prototipo/10-opcoes-do-item.png`: Opções do item sem o obrigatório: botão apagado pedindo o ponto
- `telas/prototipo/11-opcoes-escolhidas.png`: Opções escolhidas: "Adicionar · R$ 85,80"
- `telas/prototipo/12-venda-com-sacola.png`: Nova venda com a barra "Ver sacola" presa embaixo
- `telas/prototipo/13-sacola.png`: Sacola (folha) com "Lançar na mesa 6"
- `telas/prototipo/14-menu.png`: Menu
- `telas/prototipo/15-caixa.png`: Caixa (tela de dentro, a de trás recua)
- `telas/prototipo/16-sangria.png`: Sangria (folha com valores rápidos)
- `telas/prototipo/17-loja-online.png`: Loja online (folha aberta pela pílula do Hoje)
- `telas/prototipo/18-sem-internet-salao.png`: Sem internet: faixa de 30 px no topo
- `telas/prototipo/19-sem-internet-mesa.png`: Sem internet: mesa 7 pode ser recebida
- `telas/prototipo/20-sem-internet-receber.png`: Sem internet: só Dinheiro fica ativo
- `telas/prototipo/21-hoje-escuro.png`: Hoje no tema escuro

## Tablet (1180 × 820)

### Hoje (tablet) (`TabPDV`)
- Imagens: `telas/tablet/TabPDV.png` · `telas/tablet/escuro/TabPDV.png`
- Página: `html/TabPDV.html`
- Nota do canvas:
  > Hoje no tablet:
  > • Trilho de ícones (88 px) no lugar do menu de 264 px: o conteúdo ganha espaço e tudo fica a um toque.
  > • À esquerda o que precisa de você; à direita os pedidos por etapa, com o próximo passo escrito e 44 px.
  > • Em pé, o quadro vira o seletor de etapas do celular.

### Pedidos (tablet) (`TabPedidos`)
- Imagens: `telas/tablet/TabPedidos.png` · `telas/tablet/escuro/TabPedidos.png`
- Página: `html/TabPedidos.html`
- Nota do canvas:
  > Pedidos no tablet:
  > • Lista à esquerda e o pedido aberto ao lado, sem cobrir a lista.
  > • O pedido seguinte abre no mesmo painel: dá para atender a fila sem fechar nada.
  > • Rodapé do pedido com Recusar e o passo seguinte.

### Nova venda (tablet) (`TabVenda`)
- Imagens: `telas/tablet/TabVenda.png` · `telas/tablet/escuro/TabVenda.png`
- Página: `html/TabVenda.html`
- Nota do canvas:
  > Nova venda no tablet:
  > • A comanda fica à direita, inteira: itens, cliente, tipo e o botão Lançar.
  > • A grade usa a altura toda, 4 produtos por linha.
  > • Hoje os campos da direita saem da tela no tablet (Buscar cliente e Fiado cortados).

### Salão (tablet) (`TabSalao`)
- Imagens: `telas/tablet/TabSalao.png` · `telas/tablet/escuro/TabSalao.png`
- Página: `html/TabSalao.html`
- Nota do canvas:
  > Salão no tablet:
  > • Mesas à esquerda e a mesa tocada no painel da direita.
  > • De mesa em mesa sem fechar janela; Receber e Adicionar pedido sempre no pé do painel.
  > • Chamando, conta e Pix na própria mesa, escritos.

### Cozinha (tablet) (`TabCozinha`)
- Imagens: `telas/tablet/TabCozinha.png` · `telas/tablet/escuro/TabCozinha.png`
- Página: `html/TabCozinha.html`
- Nota do canvas:
  > Cozinha no tablet:
  > • Três colunas com cartões mais largos: o nome do item cabe inteiro (hoje quebra em três linhas).
  > • Botão de 48 px no pé de cada pedido; o mais antigo leva o principal.
  > • A produzir continua na faixa de baixo.

### Cardápio (tablet) (`TabCardapio`)
- Imagens: `telas/tablet/TabCardapio.png` · `telas/tablet/escuro/TabCardapio.png`
- Página: `html/TabCardapio.html`
- Nota do canvas:
  > Cardápio no tablet:
  > • Categorias, itens e o item aberto lado a lado.
  > • Esgotar no interruptor da linha; nada de botão cortado na borda (hoje Esgotar some à direita).
  > • Editar o item no painel, salvando sozinho como no computador.

### Caixa (tablet) (`TabCaixa`)
- Imagens: `telas/tablet/TabCaixa.png` · `telas/tablet/escuro/TabCaixa.png`
- Página: `html/TabCaixa.html`
- Nota do canvas:
  > Caixa no tablet:
  > • Gaveta, vendas e ações grandes à esquerda.
  > • A linha do tempo vira lista de movimentos à direita (hoje a tabela de 9 colunas corta na borda).
  > • Fechar caixa abre a conferência no painel.

## Notebook (1440 × 900)

### PDV com a coluna Agora (notebook) (`NbPDV`)
- Imagens: `telas/notebook/NbPDV.png` · `telas/notebook/escuro/NbPDV.png`
- Página: `html/NbPDV.html`
- Nota do canvas:
  > PDV no notebook:
  > • Coluna Agora: mesa chamando, Pix, cancelamento pedido e atraso num lugar só (hoje viram faixas no topo e uma pílula no quadro).
  > • O botão do cartão diz o próximo passo (Aceitar, Pronto, Saiu, Entregue).
  > • Os 4 ícones soltos do topo viram um menu Loja online.

### Nova venda com a comanda à direita (notebook) (`NbVenda`)
- Imagens: `telas/notebook/NbVenda.png` · `telas/notebook/escuro/NbVenda.png`
- Página: `html/NbVenda.html`
- Nota do canvas:
  > Nova venda no notebook:
  > • Os itens saem de baixo da grade e vão para a comanda da direita, junto do cliente e do total: o olho não pula entre dois lugares.
  > • A grade ganha a altura toda: 3 fileiras de produtos em vez de 2.
  > • Os atalhos ficam: F2, Ctrl+Enter e Esc.

### Salão com a mesa ao lado (notebook) (`NbSalao`)
- Imagens: `telas/notebook/NbSalao.png` · `telas/notebook/escuro/NbSalao.png`
- Página: `html/NbSalao.html`
- Nota do canvas:
  > Salão no notebook:
  > • Tocar na mesa abre o painel ao lado em vez da janela por cima do mapa: vai de mesa em mesa sem fechar nada.
  > • Escanear mesa vira botão comum (no computador quase não se usa a câmera).
  > • Mapa e painel dividem a tela; o resto do Salão fica como está.

## Como está hoje (prints da versão atual)

### Como está hoje (v0.285.3) (`Antes`)
- Imagens: `telas/antes/Antes.png`
- Página: `html/Antes.html`

### Como está hoje, parte 2 (`Antes2`)
- Imagens: `telas/antes/Antes2.png`
- Página: `html/Antes2.html`

### Tablet: como está hoje (`TabletAntes`)
- Imagens: `telas/antes/TabletAntes.png`
- Página: `html/TabletAntes.html`

### Notebook: o que fica e o que muda (`NotebookAntes`)
- Imagens: `telas/antes/NotebookAntes.png`
- Página: `html/NotebookAntes.html`

