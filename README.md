<p align="center">
  <img src="apps/web/public/icons/icon-192.png" width="72" alt="Comandou" />
</p>

<h1 align="center">Comandou</h1>

<p align="center">
  Pedidos, salão, cozinha e caixa no mesmo lugar.<br />
  Sistema completo para restaurantes, vendido como serviço, com cardápio online próprio.
</p>

<p align="center">
  <img alt="versão" src="https://img.shields.io/badge/vers%C3%A3o-0.341-ea8a0b" />
  <img alt="NestJS" src="https://img.shields.io/badge/NestJS-11-e0234e" />
  <img alt="React" src="https://img.shields.io/badge/React-19-149eca" />
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-16-336791" />
  <img alt="AMD64 e ARM64" src="https://img.shields.io/badge/imagens-amd64%20%7C%20arm64-555" />
  <img alt="LGPD" src="https://img.shields.io/badge/LGPD-exportar%20e%20apagar%20pelo%20app-2f7d32" />
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screens/pdv-escuro.webp" />
  <img alt="PDV com o salão em cima e os pedidos andando por coluna embaixo" src="docs/assets/screens/pdv-claro.webp" />
</picture>

Cada restaurante tem o próprio endereço (`<restaurante>.comandou.com` ou um domínio próprio), o
próprio banco de dados e usa PDV, salão, cozinha, caixa, cardápio online, entregas, estoque,
financeiro, nota fiscal e avisos por WhatsApp. Funciona no computador, no tablet e no celular
(instala como app), com tema claro e escuro, e continua vendendo sem internet: o que foi feito
offline sobe sozinho quando a conexão volta. Os dados de um restaurante nunca aparecem para outro.

> As telas abaixo são da **Fumaça Burger & Co.**, a hamburgueria de demonstração que já vem no
> sistema (um ano de uso e fotos reais), na versão 0.341.

## Operação do dia a dia

| Salão | Cozinha |
| --- | --- |
| ![Mapa do salão com mesas livres, ocupadas e pedindo a conta](docs/assets/screens/salao-claro.webp) | ![Fila da cozinha: a fazer, preparando e pronto, com o tempo de cada pedido](docs/assets/screens/cozinha-claro.webp) |
| Mapa por área (salão, varanda, mezanino), comandas, delivery e para levar, QR Code de cada mesa e o app do garçom. | Fila por setor em tempo real, com tempo de espera, aviso de cancelamento e avanço por item ou pelo pedido inteiro. |
| **Caixa** | **Pedidos** |
| ![Caixa aberto com a linha do tempo de vendas, suprimentos e sangrias](docs/assets/screens/caixa-escuro.webp) | ![Lista de pedidos do dia com status de operação e de pagamento](docs/assets/screens/pedidos-claro.webp) |
| Abertura por terminal, suprimento, sangria, emissão de NFC-e e fechamento conferido por forma de pagamento. | Todos os pedidos com filtros salvos, busca por cliente, telefone, mesa ou item, e o que falta receber. |
| **Reservas** | **Equipe** |
| ![Calendário de reservas no mês, com a situação de cada reserva](docs/assets/screens/reservas-claro.webp) | ![Equipe em cartões, com a função, o acesso por PIN e os pagamentos de cada pessoa](docs/assets/screens/equipe-claro.webp) |
| Dia, semana, mês e lista, arrastar para remarcar, tempo na mesa e reserva feita pelo cliente no cardápio ou pela IA do WhatsApp. | Cada pessoa com a sua função, entrada por PIN, link de acesso, o botão Abrir e quanto tem a receber. |

## App do garçom

Três abas grandes, feitas para o dedo e para ler de longe: **Atender** abre com os cartões de
Mesas, Comandas e Delivery e os pedidos prontos para levar; **Pedidos** tem a mesma barra de
filtros do sistema (hoje, em andamento, prontos, últimos 7 dias, situação, tipo e pagamento) e o
detalhe de cada pedido com a situação de cada item na cozinha; **Perfil** junta o chat da equipe,
quanto o garçom vai receber, os desafios e a conta. No tablet deitado vira um menu ao lado.

<p align="center">
  <img src="docs/assets/screens/celular-garcom-atender.webp" width="23%" alt="Garçom: aba Atender com Mesas, Comandas, Delivery e os prontos para levar" />
  <img src="docs/assets/screens/celular-garcom-mesas.webp" width="23%" alt="Garçom: mapa das mesas com a busca e a legenda" />
  <img src="docs/assets/screens/celular-garcom-pedidos.webp" width="23%" alt="Garçom: pedidos com filtros, no tema escuro" />
  <img src="docs/assets/screens/celular-garcom-perfil.webp" width="23%" alt="Garçom: Perfil com chat, ganhos, desafios e conta" />
</p>
<p align="center">
  <img src="docs/assets/screens/tablet-garcom-atender.webp" width="38%" alt="Garçom no tablet em pé: cartões grandes e os prontos para levar" />
  <img src="docs/assets/screens/tablet-garcom-pedidos.webp" width="56%" alt="Garçom no tablet deitado: menu ao lado e pedidos em duas colunas" />
</p>

## Cardápio online

O cliente pede pelo celular ou pelo computador, cria conta, salva endereços, junta pontos e
acompanha o pedido. A loja é montada pelo próprio restaurante, com prévia ao vivo.

**Comunidade (cardápio social):** cada cliente tem um perfil e posta fotos e vídeos (até 30 s) do
que pediu, com a nota, o que mais gostou e o que menos gostou; os outros curtem, comentam, salvam e
seguem. Os posts aparecem no Início (feed), no item (fotos e opinião dos clientes) e no Assistir (a
categoria em tela cheia). O post de um pedido rende pontos da fidelidade, e a loja controla tudo em
Loja online › Comunidade (o que aparece, quem posta, moderação, denúncias e números). Com a
comunidade ligada, o Início do cardápio é o feed (os posts dos clientes e os da própria loja, que
publica pelo painel), o Cardápio pergunta se é Delivery, Retirar ou Na mesa e confirma o local, e a
aba da conta vira o perfil do cliente com o menu lateral. Com o WhatsApp do restaurante conectado, o
cliente entra só com o celular e o código que chega pelo WhatsApp; sem ele, com o celular ou o
e-mail e a senha. A conta nova se faz em etapas curtas (celular, nome, e-mail, aniversário e
endereço), com uma barra mostrando quanto falta, e o cliente volta para onde estava.

| Loja no computador | Tema escuro |
| --- | --- |
| ![Loja online com capa, banner da promoção, categorias e a sacola ao lado](docs/assets/screens/loja-cliente-claro.webp) | ![A mesma loja no tema escuro](docs/assets/screens/loja-cliente-escuro.webp) |
| **Configuração da loja (com prévia do celular)** | **Política de privacidade da loja** |
| ![Cores, letra e cantos da loja, com a prévia do celular ao lado](docs/assets/screens/loja-online-claro.webp) | <img src="docs/assets/screens/celular-privacidade-claro.webp" width="46%" alt="Política de privacidade do cardápio, montada com os dados da loja" /> |

## No celular

O app instala na tela inicial e parece nativo: menu inferior grande, folhas que sobem de baixo e
cada função abre na sua tela (garçom no app dele, cozinha na Cozinha, entregador nas Entregas). No
tablet, em pé ou deitado, a tela se ajusta sozinha.

<p align="center">
  <img src="docs/assets/screens/celular-pdv-claro.webp" width="16%" alt="PDV no celular" />
  <img src="docs/assets/screens/celular-salao-escuro.webp" width="16%" alt="Salão no celular, tema escuro" />
  <img src="docs/assets/screens/celular-cozinha-claro.webp" width="16%" alt="Cozinha no celular" />
  <img src="docs/assets/screens/celular-entregas-claro.webp" width="16%" alt="Entregas no celular" />
  <img src="docs/assets/screens/celular-loja-claro.webp" width="16%" alt="Loja online no celular" />
  <img src="docs/assets/screens/celular-loja-escuro.webp" width="16%" alt="Loja online no celular, tema escuro" />
</p>
<p align="center">
  <img src="docs/assets/screens/tablet-pdv-claro.webp" width="70%" alt="Tela Hoje no tablet deitado: o que precisa de você, vendas do dia e pedidos por etapa" />
</p>

## Gestão

| Relatórios | Financeiro |
| --- | --- |
| ![Relatórios por assunto: vendas, perdas, cardápio, equipe e delivery](docs/assets/screens/relatorios-claro.webp) | ![Visão geral do financeiro: números do mês, saldo com previsão e leituras automáticas](docs/assets/screens/financeiro-claro.webp) |
| **Estoque** | **Entregas** |
| ![Insumos com saldo, mínimo, custo médio e quantos dias ainda duram](docs/assets/screens/estoque-escuro.webp) | ![Pedidos prontos para sair e entregadores na rua, no mapa](docs/assets/screens/entregas-claro.webp) |
| **Clientes** | **Cardápio do restaurante** |
| ![Clientes do cardápio online com pedidos, total gasto e último pedido](docs/assets/screens/clientes-claro.webp) | ![Categorias e itens com foto, preço, estoque e situação](docs/assets/screens/cardapio-claro.webp) |

<p align="center">
  <img src="docs/assets/screens/login-claro.webp" width="60%" alt="Tela de entrada do restaurante" />
</p>

## Painel Super Admin

Onde o dono da plataforma cria restaurantes (cada um com banco próprio), acompanha uso, planos,
cobrança, contratos, servidor e backups. Entrada com senha e código do aplicativo autenticador.
O menu fica em grupos (Clientes, Vendas, Financeiro, Sistema) e as entradas no painel ficam em
Conta › Registro do painel.

**Valor único com partes por assinatura.** Em **Preço**, o valor da mensalidade e um quadrado para
cada parte do sistema (reservas, fidelidade, aplicativos de delivery, nota fiscal…): a parte
desligada some do app e a API recusa, e a página de preços do site se atualiza junto.

**Restaurantes de olho no sinal.** O painel abre na lista de restaurantes: cada linha mostra se o
site está no ar e em quanto tempo responde, o banco, o servidor, a versão, o WhatsApp e o último
backup, e a linha inteira fica **verde** (tudo bem), **amarela** (lenta ou pedindo atenção) ou
**vermelha** (fora do ar). No restaurante, a aba **Servidor e backups** confere o site na hora, faz
backup e teste só dele e diz por que cada backup existe (diário, pedido no painel, antes de
atualizar a versão, antes de trocar de servidor). Servidor e saúde dos serviços ficam em
Infraestrutura.

**Emissor fiscal do próprio Comandou.** A NFC-e e a NF-e podem sair **direto para a SEFAZ do
estado**, sem a Focus NFe: o Comandou monta o XML, assina com o certificado A1 do restaurante,
transmite, guarda o XML por 5 anos, entra em contingência sozinho quando a SEFAZ cai e conhece as
regras dos 27 estados. Quem emite pela Focus continua igual; o restaurante só muda quando o Super
Admin trocar, na aba **Nota fiscal** do restaurante. O acompanhamento fica em **Super Admin ›
Emissor fiscal** (notas de hoje, recusas, situação da SEFAZ de cada estado, certificados, a leitura
diária das 7h das páginas oficiais e o Pergunte à IA), e o restaurante preenche certificado e CSC em
Fiscal › Configuração › **Emissor do Comandou**. Cartão e Pix saem completos na nota (empresa da
maquininha, bandeira e autorização; Pix de QR Code fixo separado do dinâmico) e o assistente IA
explica a nota em palavras simples e leva ao campo que falta. Tudo testável sem CNPJ contra a SEFAZ
simulada.
Guia completo, com o que falta para a primeira nota de verdade:
[docs/emissor-fiscal.md](docs/emissor-fiscal.md).

**Credenciais num lugar só.** A aba **Credenciais** junta todas as chaves, tokens e senhas que o
Comandou usa (Focus NFe, OpenRouter, Resend, Asaas, PagBank, Backblaze B2, GitHub, os aplicativos
de delivery e os segredos do servidor) em cartões com a situação de cada uma, diz o que falta para
subir o sistema e, ao clicar no cartão, amplia com o cadastro, o passo a passo e os links.
As do painel se colam, testam e salvam ali mesmo, cifradas, e **Conferir todas agora** usa cada
chave salva no fornecedor e mostra a que foi recusada. Lista completa em
[docs/credenciais.md](docs/credenciais.md).

**Painel de bolso pelo WhatsApp.** Os números cadastrados em **WhatsApp › Menu do admin** (fora do menu desde a 0.382, em `/whatsapp`) recebem
um menu de opções ao escrever para o WhatsApp do painel: resumo do sistema, escolher um restaurante
(visão geral, movimento, varredura completa, equipe, histórico, banco e backup, limpar cache),
saúde do servidor, backups, bancos e servidores, restaurantes novos e cobrança. Os mesmos números
recebem avisos automáticos (site de um restaurante fora do ar, backup que falhou ou atrasou,
serviço ou servidor de banco fora do ar, banco que não ficou pronto, WhatsApp de um restaurante
desconectado, mensagem nova no Suporte, chamado novo ou esperando aprovação, restaurante novo,
assinatura em atraso) e o resumo do dia. Guia em [docs/whatsapp.md](docs/whatsapp.md).

**Painel de bolso pelo Telegram (0.382).** A aba **Telegram** do Super Admin (no lugar do WhatsApp
no menu) liga um bot só seu, criado no BotFather com o passo a passo da própria tela; o token fica
em Credenciais. O bot tem um menu de botões com emojis: resumo geral, problemas agora, servidor
(CPU, memória, disco, rede e atualizações da VM), serviços do Docker, saúde do sistema, bancos,
restaurantes (busca e a ficha de cada um), backups, novos e testes, cobrança e os seus avisos. Os
avisos chegam sozinhos (VM, serviços, backups, sites, restaurantes novos, cobrança, suporte, nota
fiscal, versão nova) com o "voltou ao normal", cada pessoa escolhe os assuntos e o resumo do dia
sai no horário escolhido. Só responde a quem foi ligado pelo painel com um código de uso único.
Guia em [docs/telegram.md](docs/telegram.md).

**E-mail próprio, sem n8n.** Todo e-mail do sistema (boas-vindas do teste, login e senha do
restaurante criado no painel, código de nova senha, avisos de fim do teste e de mensalidade,
contratos) sai pelo **Resend**, num desenho minimalista (com a logo do restaurante quando vai em
nome dele), por uma fila que tenta de novo sozinha. A aba **E-mail** tem a configuração do Resend, os **modelos** (prévia de cada
e-mail e os avisos automáticos) e o histórico de envios, com reenviar e cancelar. Toda tela de
entrada tem **Esqueci minha senha** com código por e-mail (o código vem no assunto: dá para
copiar da notificação). Passo a passo em [docs/email.md](docs/email.md).

<p align="center">
  <img src="docs/assets/screens/admin-restaurantes.webp" width="72%" alt="Lista de restaurantes no painel Super Admin" />
  <img src="docs/assets/screens/celular-admin.webp" width="20%" alt="Painel Super Admin no celular" />
</p>

## O que o sistema faz

| Área | Recursos |
| --- | --- |
| **Venda** | PDV com atalhos de teclado, adicionais e variações, pedidos de balcão, mesa, retirada e delivery, descontos com limite por papel, busca global (Ctrl+K) |
| **Salão** | Cliente da mesa chama o garçom e fecha a conta pelo celular (aba Garçom do cardápio do QR Code: o chamado aparece no PDV, no Salão e no app do garçom; a conta se paga pelo Pix da loja com comprovante, que o caixa aprova, ou pelo PagBank conectado: Pix que confirma sozinho e cartão, entrando no caixa e liberando a mesa), CPF no pedido pela mesa, mapa de mesas e comandas, reservas em calendário (dia, semana, mês e lista, arrastar para remarcar), QR Code por mesa em cartões para imprimir com a logo e a cor do restaurante (três estilos, 4 ou 9 por folha), app do garçom em três abas (Atender com Mesas, Comandas e Delivery; Pedidos com filtros e o detalhe de cada pedido; Perfil com chat, ganhos e desafios), que escaneia a mesa e monta cada item com opções, adicionais, retirar e observação, pedir a conta, transferência, divisão sem perder centavo |
| **Cozinha** | Fila por setor de produção (KDS) em tempo real, avisos de atraso, avanço por item ou pedido |
| **Caixa** | Abertura por terminal, pagamentos com troco, estornos, sangria e suprimento, fechamento conferido que vai sozinho para o financeiro (taxa da maquininha e dia em que cai na conta) |
| **Cardápio online** | Loja própria com capa, banners e destaques, contas de cliente com endereços e favoritos, acompanhamento do pedido, aceite manual ou automático; pelo QR Code da mesa (ou pelo "Está no restaurante?", que lê o QR dentro do app) vira o cardápio da mesa, só para pedir e acompanhar (sem conversa, entrega ou reserva; entrar na conta é opcional e guarda os pedidos no histórico); depois que a conta da mesa é paga, o celular não mostra mais o que foi pedido; cada item pode ter foto melhorada pela IA (retoque leve ou fundo limpo) ou criada pela IA no clique da imagem; app do cliente com os pontos e o nível no topo, aviso de loja aberta ou fechada, opções do item com foto e contador, cupons (porcentagem, valor ou entrega grátis), PIN de 6 números para usar pontos e cupons no balcão, níveis, Indique um amigo e a Conta em quadrados (notificações, pagamento, endereços, a loja, ajuda e sobre), tudo ajustado em Loja online › Cupons, Fidelidade e App do cliente |
| **Entregas** | Áreas desenhadas no mapa (bairro ou raio) com taxa e pedido mínimo, painel do entregador com login ou link, rastreio para o cliente e a aba Acerto com tudo o que se acerta com os entregadores: quanto falta pagar a cada um (Pagar com recibo e lançamento no Financeiro), o calendário de ganhos do mês (cada entregador numa cor, total por dia e detalhe que explica cada valor), o dinheiro recebido na porta e os pagamentos feitos |
| **Retaguarda** | Equipe em cartões com o ícone da função de cada pessoa (o Contador entra só no Fiscal, para ver e baixar as notas; link de acesso para copiar e mandar, o botão Abrir que leva o administrador direto à tela dela e o botão Pagamentos: como cada um ganha, quanto tem a receber e quanto já recebeu, com o pagamento lançado sempre no Financeiro; o garçom vê o próprio Perfil no app), estoque com ficha técnica e custo médio (a lista de itens do cardápio mostra quanto ainda tem de cada item, editável ali mesmo; em zero o item sai do cardápio sozinho, e o complemento com ficha que acabou aparece sem estoque no PDV, no garçom e no cardápio; mudou o preço de um insumo, o custo de todo preparo e item do cardápio que o usa é recalculado sozinho, com histórico e impacto na margem), relatórios com exportação para Excel |
| **Financeiro** | Visão geral com gráficos (saldo acumulado com previsão do fim do mês, despesas por grupo, formas de pagamento, dias da semana) e leituras automáticas do mês, contas a pagar e receber com plano de contas, fechamentos de caixa por dia, taxas e prazos das maquininhas, conciliação bancária pelo extrato OFX (os repasses casam sozinhos), DRE gerencial com CMV e indicadores (CMV, pessoal, ocupação, margem, ponto de equilíbrio), fluxo de caixa |
| **Agenda pessoal** | Agenda de cada pessoa da equipe no jeito do Google Agenda (dia, semana, mês e lista), tags próprias, arrastar para remarcar e lembrete pelo WhatsApp na hora escolhida. Vender fiado (PDV ou pedido) cria a cobrança na agenda com a tag Fiado e o WhatsApp do restaurante cobra o cliente no dia e hora combinados |
| **Conversas** | Botão Chat no topo com as conversas da equipe, Pessoas, Mural e Avisos, a conversa com os clientes do cardápio online e o Suporte com o Comandou; a caixa do WhatsApp da loja dentro do sistema (áudio, foto, vídeo, reações, respostas prontas, o pedido do cliente no topo); em todas vai foto e qualquer arquivo (PDF, Word, Excel, ZIP), até 16 MB, que abre ou baixa com o nome; o áudio gravado em qualquer conversa (WhatsApp, Suporte, chat da equipe e conversa do cardápio, onde o cliente também grava) sai tratado (sem ruído de fundo, sem o silêncio e o clique do começo e do fim, voz clara e no volume certo) e o microfone, a câmera e o som param sozinhos quando se sai do app |
| **Impressão** | App Comandou Impressão (Windows x64/ARM, Mac Intel/Apple Silicon e Linux x64/ARM) para impressoras térmicas por rede/Wi-Fi (acha sozinho pela porta 9100 e Bonjour, e segue a impressora se o IP mudar), USB (instala sozinho a que está sem driver), serial e Bluetooth (pareado ou BLE sem parear), e impressora comum (jato de tinta/laser) em folha; procura todas sozinho ao abrir, usa a cor, o tema e o ícone do restaurante, mostra a situação de cada impressora e tem modelos de comanda editáveis no estilo cupom (logo, negrito e letra grande na térmica) num editor visual (tocar na parte do papel e mudar tamanho, negrito, maiúsculas, alinhamento e o lugar da logo, QR Code com link e quatro estilos prontos) ou em código, com prévia em tempo real, e uma conversa com a IA no canto da tela (escolhe o papel e pede; skills testadas na bobina, mudança piscando na prévia, folha embaixo no celular) que monta o papel pelo restaurante; no sistema, a tela Impressão diz se está imprimindo e por que a fila espera, mostra o que está parado na fila do Windows do computador e tem validade, para a impressora não despejar comandas velhas quando volta |
| **Atendimento com IA** | IA que responde os clientes no WhatsApp com o cardápio liberado pelo gerente, faz e cancela reservas de mesa (grava só depois do SIM do cliente), manda o cardápio que o restaurante sobe (PDF ou fotos) e o calendário de reservas em PDF, lembra das conversas antigas e se protege de golpe, assunto indevido e tentativas de tirá-la do papel; para a equipe, o assistente do botão IA responde com os números do restaurante na hora (vendas, estoque, reservas, entregas, conforme a permissão de quem pergunta) e manda o link que leva à tela com o campo piscando; Conta › Uso de IA mostra quanto o restaurante usou e em que partes; modelos baratos por padrão (DeepSeek na conversa, com reserva automática de outro provedor) |
| **Aplicativos de delivery** | Pedidos do iFood, 99Food, Keeta, Rappi, aiqfome e de qualquer aplicativo Open Delivery chegam sozinhos e seguem o ciclo inteiro (aceitar, cozinha, pronto, saiu, entregue, cancelar com motivo) sem abrir o gestor de cada um; pago no app fora da gaveta, repasse na conciliação, nota com intermediador, aba **Aplicativos** em Pedidos e o relatório **Vendas por aplicativo**. iFood também com loja aberta/pausa, entregador, cardápio, repasse e avaliações. Guia em [docs/delivery-apps.md](docs/delivery-apps.md) |
| **Parabéns de aniversário** | Aniversário na ficha do cliente (ou o próprio cliente põe na conta do cardápio), aba Aniversariantes e, no dia, o WhatsApp da loja manda uma arte com o nome do cliente (4 estilos com a cor e a logo da loja) e a mensagem do restaurante, com presente opcional em pontos da fidelidade ou um presente escrito; uma vez por ano, com prévia, teste e histórico |
| **Integrações** | NFC-e e NF-e pela Focus NFe ou pelo emissor do próprio Comandou (direto na SEFAZ), avisos ao cliente pelo WhatsApp (conexão por QR Code), e-mail próprio pelo Resend, filas com novas tentativas |
| **Plataforma** | Painel Super Admin com dois fatores, banco de dados próprio por restaurante, planos e limites, domínio próprio, contratos com assinatura eletrônica, e-mail pelo Resend, site público com teste grátis e uma lanchonete de demonstração para testar sem cadastro (`/demo`: pedir como cliente e ver o pedido chegar na cozinha), atualização pelo painel, backups cifrados no Backblaze B2 com teste de restauração |

O histórico de versões aparece no próprio sistema, na tela **Novidades** (tela **Conta**, aberta pelo nome no pé do menu).

## Garantias

- **Isolamento entre restaurantes.** Cada restaurante tem o próprio banco de dados. Dentro dele, o
  restaurante vem do endereço validado (nunca de um campo enviado pelo navegador) e todas as
  tabelas têm `tenant_id` com Row-Level Security no PostgreSQL: o banco recusa ler ou referenciar
  dados de outro restaurante mesmo se a aplicação errar.
- **Dinheiro sem arredondamento errado.** Valores em decimal (nunca ponto flutuante); pagamento,
  fechamento de pedido e de caixa com chave de idempotência; registro financeiro confirmado nunca
  é apagado, só estornado.
- **LGPD na mão do cliente.** O cliente do cardápio baixa os próprios dados e apaga a conta em
  Conta › Privacidade e dados; a equipe atende pela ficha do cliente ou pelo telefone. Pedidos e
  notas ficam pelo prazo fiscal, sem nome, telefone e endereço. Cada cardápio tem a **política de
  privacidade** em `/pedir/privacidade`, montada sozinha com a razão social, o CNPJ e o que a loja
  usa de verdade (o restaurante é o controlador, o Comandou o operador), e o site tem a dele em
  `/privacidade`. Papéis, bases legais, fornecedores, prazos e o que fazer num incidente:
  [docs/lgpd.md](docs/lgpd.md).
- **Confirmação só depois do servidor.** A tela não mostra pagamento ou operação de caixa como
  confirmados antes da resposta do backend; o aviso em tempo real é só um sinal.
- **Tudo ao vivo, com o sinal à vista.** Pedidos, cozinha, mesas, caixa, entregas, reservas,
  estoque, cardápio, financeiro, clientes, equipe, agenda e chats se atualizam sozinhos; as
  barrinhas de sinal no topo mostram se a conexão do aparelho está excelente, boa, lenta ou ruim.
- **Segredos protegidos.** Tokens de integração, chaves de backup e do e-mail e sessões do WhatsApp
  cifrados no banco; e-mail com senha ou código fica cifrado na fila e é apagado ao sair; senhas,
  cookies e tokens nunca vão para os logs.

Cada garantia tem testes automatizados: ver [docs/testing.md](docs/testing.md).

## Instalar em um servidor

Entre no servidor por SSH (Windows: PowerShell; Mac e Linux: Terminal) e rode:

```bash
curl -fsSL https://admin.comandou.com/instalar | sudo bash
```

Ubuntu ou Debian, AMD64 ou ARM64. Não precisa de token: o instalador vem da imagem pública. O instalador prepara Docker/Swarm, HTTPS (Traefik) e os segredos; o Super Admin
nasce do e-mail e da senha que você informa. Para atualizar, rode o mesmo comando ou use o botão
de atualização no painel. Detalhes, stack para Portainer e alternativas:
[docs/install.md](docs/install.md).

## Começar em desenvolvimento

```bash
cp .env.example .env    # troque as senhas
docker compose up -d --build
docker compose run --rm -e PROVISION_ADMIN_PASSWORD='uma-senha-forte' migrate \
  node dist/provisioning/provision-cli.js demo "Restaurante Demo" dono@demo.local "Dono Demo"
# abra http://demo.comandou.localhost:8080
```

Já vem um restaurante de demonstração completo, a hamburgueria **Fumaça Burger & Co.**, em
http://fumaca.comandou.localhost:8080 (`dono@fumaca.comandou.local`, senha `comandou123`).
Em produção ela fica em `fumaca.<domínio>`; detalhes e como desligar em
[docs/install.md](docs/install.md#restaurante-de-demonstração).

Desenvolvimento sem Docker, testes e migrações: [docs/development.md](docs/development.md).
Quem trabalha com o Claude Code no projeto tem as skills em [`.claude/skills`](.claude/skills)
(padrão visual e o mapa do projeto, mantidos junto com o código). Para o site público há também a
[Impeccable](https://github.com/pbakaus/impeccable) (Apache 2.0), skill de design de páginas de
venda, usada como régua de acabamento abaixo da `comandou-design`.

## Tecnologia

| Camada | Tecnologia |
| --- | --- |
| Backend | NestJS 11 + TypeScript (monólito modular), filas BullMQ, Socket.IO |
| Banco | PostgreSQL 16, um banco por restaurante, Row-Level Security, migrações SQL versionadas |
| Cache e filas | Redis |
| E-mail | Fila própria no PostgreSQL com novas tentativas; envio pela API do Resend |
| Frontend | React 19 + Vite 7 + TypeScript, Design System próprio (claro e escuro), PWA; site público sempre claro, com rolagem suave (Lenis), efeitos no jeito do React Bits e do Uiverse feitos em CSS (um por seção) e o destaque dos títulos em Instrument Serif itálico |
| Borda | Traefik (TLS e roteamento por endereço) → Nginx (arquivos estáticos) e NestJS (`/api`) |
| Infra | Docker, Compose (desenvolvimento), Swarm + Portainer (produção), imagens amd64 e arm64 |
| Qualidade | Vitest, supertest, Playwright, GitHub Actions (testes → imagens → Release) |

## Estrutura

```
apps/
  api/                API NestJS (auth, restaurantes, cardápio, pedidos, caixa, estoque,
                      entregas, loja online, financeiro, nota fiscal, WhatsApp, planos, plataforma,
                      e-mail)
    db/migrations/    SQL versionado (tabelas, RLS, permissões)
    test/             testes de integração e ponta a ponta
  web/                React + PWA (restaurante, cardápio online e painel Super Admin), e2e/ com Playwright
    src/pages/<área>/   telas do restaurante, uma pasta por área (pdv, stock, finance…)
    src/features/<assunto>/  peças usadas por várias telas (payments, orders, delivery…)
    src/design-system/  botões, modais e tokens; src/platform/ é o Super Admin, src/site/ o site
  whatsapp-gateway/   serviço separado do WhatsApp por QR Code
packages/
  shared/             regras comuns: dinheiro, papéis e permissões, planos, Novidades
tools/
  print-agent/        agente de impressão que roda no computador do restaurante
  load/               testes de carga
infrastructure/       Dockerfiles, Nginx, Traefik, stack do Swarm, backups e alertas
scripts/              instalação, checagem pré-produção, saúde
docs/                 arquitetura, decisões (ADR), operação, deploy, testes; auditorias/ datadas
```

## Documentação

- [Arquitetura](docs/architecture.md) · [Roadmap](docs/roadmap.md) · [Riscos](docs/risks.md) · [Decisões (ADR)](docs/decisions/README.md)
- [Desenvolvimento local](docs/development.md) · [Testes](docs/testing.md) · [Carga](docs/load-testing.md)
- [Financeiro: fechamento, conciliação e DRE](docs/financeiro.md) · [Site público e teste grátis](docs/site.md) · [E-mail (Resend)](docs/email.md) · [Contratos](docs/contratos.md) · [Cobrança](docs/cobranca.md) · [WhatsApp com muitos restaurantes](docs/whatsapp.md) · [Agenda](docs/agenda.md) · [Reservas](docs/reservas.md) · [IA: modelos, assistente e uso](docs/ia.md) · [IA nas fotos dos itens](docs/ia-fotos.md)
- [Nota fiscal no Comandou](docs/fiscal-guia.md) · [Emissor fiscal do Comandou (direto na SEFAZ)](docs/emissor-fiscal.md) · [Focus e SEFAZ simuladas](tools/focus-simulada/README.md)
- [Aplicativos de delivery: como ligar e problemas comuns](docs/delivery-apps.md) · [Desenho dos canais (ADR 0015)](docs/decisions/0015-canais-de-delivery.md)
- [LGPD e proteção de dados](docs/lgpd.md) · [Credenciais: todas as chaves e como conseguir](docs/credenciais.md) · [Instalação](docs/install.md) · [Deploy](docs/deploy.md) · [Operação](docs/operations.md) · [Backups e restauração](docs/backups.md) · [Segurança](docs/security.md) · [Auditoria de 2026-11](docs/auditorias/auditoria-2026-11.md) · [Auditoria das integrações e da nota fiscal](docs/auditorias/auditoria-integracoes-2026-11.md) · [Comparativo com os concorrentes](docs/comparativo-concorrentes.md) · [CrowdSec](docs/crowdsec.md)

## Licença

Código privado. A licença ainda não foi definida pelo dono do projeto.
