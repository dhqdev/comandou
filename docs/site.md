# Site público e teste grátis pelo site

O domínio base (`comandou.com` e `www.comandou.com`) mostra o site público: o que o sistema faz,
com o sistema de exemplo para clicar (`/experimente`), o preço (vem de Super Admin › Planos) e o cadastro em que o
dono cria o próprio restaurante de teste.

## Desenho, 3D e movimento (0.245, refeito na 0.253)

Minimalista desde a 0.245: muito espaço, linha fina no lugar de cartão, título grande e escuro com
a segunda parte em cinza e laranja só na ação principal. Na 0.253 (pedido do dono: "minimalista,
mais legal e bonito", com os efeitos do React Bits e do Uiverse) ganhou o Shuffle nos títulos, o
cardápio de verdade no celular do topo (saiu na 0.285.2, quando a barra de criar foi para o meio)
e a lanchonete de demonstração. O código fica em `apps/web/src/site/`:

| Arquivo | O que é |
| --- | --- |
| `SiteApp.tsx` | Rota do site (`/` e `/demo`, sem o roteador do app: `useSitePath` e `SiteLink` de `fx.tsx`), o menu, a ordem das seções e o rodapé. |
| `LandingParts.tsx` | As peças da landing da 0.367 (faixa dos apps, recursos em quadrados, fila dos apps, cardápio social, perguntas, marca do rodapé e o botão preso no celular), testadas em `LandingParts.test.tsx`. |
| `Builder.tsx` + `create/CreatePage.tsx` | A barra de criar no meio do topo (texto, links e qualquer arquivo com prévia, com a aurora no contorno e o panda espiando; arquivo pode ser solto em qualquer lugar da página) e a conversa de criar em `/criar` (0.282), com o cardápio de verdade ao lado. |
| `Shuffle.tsx` | Shuffle do React Bits (MIT + Commons Clause, créditos no arquivo), passado do GSAP para Web Animations. Desde a 0.367 só a página `/precos` usa. |
| `DemoStore.tsx` + `demo-data.ts` + `demo.css` | A lanchonete de demonstração (`/demo`), num arquivo à parte que só baixa quando alguém abre. |
| `../sandbox/` + `../lib/sandbox.ts` | O sistema de exemplo (`/experimente`, seção abaixo): o app da equipe com um servidor de mentira no navegador. |
| `fx.tsx` + `fx.css` | Número que rola (`RollingValue`, `RollIn`) e a navegação entre o site e a `/demo`; o CSS do número e do Shuffle fica em `fx.css`, que a página `/precos` também usa. |
| `../pages/pricing/` | A página de preço (`/precos`, vitrine escura, 0.357): o botão Preço do menu leva para ela. |
| `site.css` / `landing.css` | Menu, campo de criar e efeitos / o topo com a barra de criar e as seções (bloco "landing 0.367" no fim). |

- **Topo** (no meio desde a 0.285.2, pedido do dono: "tirar completamente o celular... deixar no
  centro a barra de envio... efeitos bem bonitos"): título, frase e a **barra de criar**
  centralizados, sem o celular ao lado. Desde a 0.348 (pedido do dono) o topo é **só a frase de
  efeito e a barra**: "Seu restaurante no ar em minutos." grande, em duas linhas e escuro
  (`HeroTitle` de `fx.tsx`, 0.348.2): as letras sobem uma a uma, "minutos." fica na cor da marca
  com um traço à mão que se desenha embaixo e um pontinho "ao vivo" pulsa depois de "no ar"; o e2e
  lê o `h1`). A
  barra (`Builder.tsx`, estilos no topo de `landing.css`) é a peça central e a única do site com
  luz no contorno (sem brilho desfocado em volta desde a 0.364). Desde a 0.358.1 ela tem 860px (largura toda no celular) e a
  letra do campo de 19–23px (18px no celular), com o efeito **aurora**: o contorno corre nos tons da
  marca (um degradê cônico girando por trás da moldura, só `transform`) e no computador uma luz segue o mouse pelo contorno
  (`data-near`, `--mx`/`--my`). O panda (`LivePanda`) espia por trás da barra e, com foco ou com algo
  para mandar (`data-ready`) ou arrastando arquivo (`data-drag`), o contorno esquenta, o panda sobe um pouco e um brilho passa pelo botão. Fora da tela tudo pausa (`data-off`,
  por `IntersectionObserver`); com "reduzir movimento", fica parado e sem pulso. O teste
  `Builder.test.tsx` confere que os efeitos só mexem em `transform`, que param e o tamanho.
- **Landing refeita na 0.367** (pedido do David: "redesenhe ela deixando bem mais bonita… veja
  como são as de hoje", aprovada num mockup no canvas antes do código, com um efeito do React Bits
  ou do Uiverse por seção, todos feitos à mão em CSS; enxugada na 0.374 a pedido do David). Em
  ordem: **topo** com o `HeroTitle` com
  "minutos." em **Instrument Serif itálico** (`@fontsource/instrument-serif`, só o latim itálico,
  só no site: é o destaque dos títulos, `Accent`/`.st-accent`), e a barra de criar (sem selo da IA, sem frase de apoio e sem celulares desde a 0.374; sem as
  três garantias e sem a vitrine do notebook com os avisos desde a 0.378.1, pedido do David); a **faixa dos aplicativos** (`LogoLoop`, logos grandes e sempre coloridos que passam em roda sem parar, nem com o mouse nem com "reduzir movimento", desde a 0.379.0); **Recursos** (`#modulos`, `Squares`, 0.374: quadrados de cor bem clarinha, cada um falando
  uma coisa, sem foto; a lista sai de `squaresOf`: os números 1 login, 6 apps, 3 telas e Offline
  na diagonal, que rolam como odômetro, a base PDV, salão e caixa sempre, cada parte da assinatura
  só ligada, com o texto do `landing` dela, e as outras ligadas em pílulas no "E mais", que fecha a
  última linha por `--more4`/`--more3`; notebook 4 colunas, tablet 3, celular 2, com o primeiro
  largo quando a conta é ímpar); a seção **Telas** saiu na 0.374; **Aplicativos** (`#aplicativos`,
  `AppsQueue`: texto e o que dá para fazer de um lado, a fila do lado, como na 0.357); o **cardápio
  social** (`Social`: posts que trocam numa pilha a cada 3,8 s e o coração que pula ao curtir; some
  sem a parte `store`); **perguntas** (sanfona com a linha da grade 0fr → 1fr) e o rodapé (a chamada final laranja
  "Cole o link do seu cardápio" saiu na 0.378.1, pedido do David) com "comandou" grande em contorno que enche de laranja
  com o mouse. No celular, `MobileCta` prende "Ver o sistema" e "Testar grátis" embaixo depois que a
  barra sai da tela (e o "Testar grátis" do menu some enquanto isso). **O preço não fica na
  landing** (pedido do David): só na `/precos`, que lê o valor da API. Em laço, só transform (e a
  cor da borda dos anéis até transparente); o teste confere.
- **Menu de cima** (0.348; Telas entrou na 0.367 e saiu na 0.374): os botões Início, Recursos, Aplicativos, Preço e Perguntas são o
  `JellyRadio` do React Bits (`JellyRadio.tsx`, sem a biblioteca `motion`): o escolhido incha, os
  vizinhos abrem espaço e ele acompanha a seção na tela; tocar rola até ela (`scrollToSection` de
  `motion.ts`). **Preço** abre a página `/precos`. Ao lado: **Entrar**, **Ver o sistema** (entra
  no Bendito Lanche de verdade como visitante, seção abaixo; abaixo de 1280px fica só no menu e no rodapé)
  e **Testar grátis** (com um brilho que passa), que rola ao topo e chama
  a barra de criar (`askCompose()`: a moldura chacoalha, o contorno acende e o cursor vai para o
  campo). Barra vazia não manda: o Enter não faz nada e o botão só chama a atenção.
- **Página `/precos`** (0.357, `pages/pricing/PricingPage.tsx` + `pricing.css`): vitrine escura
  com o mesmo menu em pílula, brilho laranja que respira atrás de "Um preço só. Tudo dentro.", o
  cartão `PixelCard` com o preço que rola ao aparecer e a lista do que vem incluso entrando item a
  item, três "sem surpresa" (sem limite, pague como quiser, nada é apagado) e as perguntas. O
  "Testar grátis" de lá vai para `/#comecar`, que abre o site já chamando a barra.

## Ver o sistema (visitante no Bendito Lanche, 0.357 e 0.381)

Desde a 0.381 o site mostra o **Bendito Lanche** (`bendito.<domínio>`, lanchonete de
demonstração completa, catálogo em `apps/api/src/demo/lanches.ts`, endereço fixo em
`LANDING_DEMO_SLUG`); a Fumaça Burger continua subindo, mas só para os testes, e não aparece mais
no site. O botão **Ver o sistema** leva a `https://bendito.<domínio>/visitar` (o `demoSystemUrl` do
`GET /public/site`; sem a demonstração, o botão não aparece). A tela `/visitar` chama
`POST /auth/demo`, que abre uma sessão de **visitante** na conta do gerente da demonstração, sem
senha: a pessoa mexe à vontade (pedidos, mesas, caixa, cozinha, entregas, estoque, reservas,
financeiro), com a faixa "Sistema de exemplo do Bendito Lanche" no topo e o link para criar o
próprio restaurante. A API recusa com 403 `demo_blocked` o que trancaria a demonstração para os
próximos, gastaria dinheiro ou falaria com gente de verdade: senha, e-mail, equipe, assinatura,
WhatsApp, IA, aplicativos, pagamentos, nota fiscal, LGPD, suporte, fotos, cardápio e loja online e
impressoras (lista em `apps/api/src/auth/demo-visitor.ts`). A sessão dura no máximo 2 horas e
nunca fica lembrada. Só funciona no restaurante criado pela subida como demonstração
(`platform.demo_created`); para zerar o que os visitantes mexeram, suba com `COMANDOU_DEMO=reset`.
- **Prato em 3D**: saiu na 0.272 junto com o 3D dos itens do cardápio (`Dish3D.tsx`,
  `depth-photo.ts` e `public/site/3d` estão no git na 0.271.1).
- **Movimento**: Lenis no computador (no toque, a rolagem do aparelho), seções que entram ao chegar (`.st-reveal`), barra de
  leitura no topo, exemplos que se escrevem sozinhos no campo do site vazio e a pílula que desliza
  na escolha Site/Maps/Descrever. Tudo com transform e opacity; com "reduzir movimento", parado
  no estado final.

## Sistema de exemplo (`/experimente`, 0.277)

Desde a 0.357 a landing não mostra mais esta prévia (o botão Ver o sistema entra na Fumaça de
verdade); a rota continua para quem tiver o link e para o e2e. Nela roda o Comandou de verdade (`StaffApp`, o mesmo menu, telas e
botões), com os dados da Fumaça Burger respondidos **dentro do navegador**: nada vai para a API,
nada fica salvo e recarregar zera. Pedido do dono: "deixe o cliente clicar, como se fosse dentro
do sistema, cada tela mesmo".

- **Como liga**: `main.tsx` vê `/experimente` (`isSandboxPath` de `lib/sandbox.ts`) e baixa só
  então `sandbox/boot.tsx`, que troca o `window.fetch` das chamadas `/api/` pelo servidor de
  mentira (`sandbox/server/http.ts`: `on(método, caminho, resposta)`) e desenha o app num
  `MemoryRouter` (`SandboxApp.tsx`; trocar de tela não mexe no endereço de fora). `?tela=` escolhe
  a tela inicial (`SANDBOX_SCREENS`: pdv, pedidos, mesas, cozinha, caixa, cardapio, entregas,
  estoque, financeiro, relatorios).
- **Dados**: `server/state.ts` (loja, cardápio de `site/demo-data.ts`, clientes, mesas, caixas,
  motoboys), `seed.ts` (o dia de hoje: pedidos em cada etapa, mesas abertas, caixa aberto),
  `routes-ops.ts` (pedidos, mesas, cozinha, caixa), `routes-back.ts` (cardápio, estoque com fichas,
  entregas: o motoboy anda no mapa por `delivery.location` a cada 4 s) e `routes-reports.ts`
  (histórico sorteado e repetível por dia para Relatórios, Análise, Calendário, Financeiro, DRE e
  Acerto dos motoboys; hoje sai dos pedidos de verdade do exemplo). Fotos `demo:<chave>` viram
  `/site/food/<chave>.webp` (`mediaUrl`).
- **O que o app faz diferente no exemplo** (`inSandbox()`): sem conexão do tempo real (os avisos
  vêm do servidor de mentira por `emitLocal`), sem modo offline, a marca fica só na memória
  (`brand.ts`), e o menu mostra só as telas do exemplo, sem conversas, suporte, novidades,
  tutoriais e primeiros passos (`AppShell.tsx`, `StaffApp.tsx`).
- **Chamada que o exemplo não conhece**: GET responde 404 "Disponível no teste grátis" e o resto
  403; a lista fica em `window.__cmSandbox.unknown`. **Tela nova no app**: abra
  `/experimente?tela=…`, clique por ela e registre o que aparecer ali (o e2e
  `e2e/sandbox.spec.ts` falha com chamada desconhecida, erro na página ou pedido à API).
- **Moldura**: o Nginx serve `/experimente` com `security-headers-frame-self.conf` (só o próprio
  site emoldura) e o service worker não guarda essa página (`navigateFallbackDenylist`), senão
  viria o `index.html` com `X-Frame-Options: DENY`.

## Lanchonete de demonstração (`/demo`, fora do menu desde a 0.277)

`comandou.com/demo` abre a Fumaça Burger como o cliente vê (cardápio de `demo-data.ts`, com os
mesmos nomes, preços e fotos da demonstração do sistema): destaques, categorias que acompanham a
rolagem, item com escolhas obrigatórias (o botão diz o que falta e leva até lá), observação,
sacola com entrega ou retirada e pedido mínimo, e pagamento. Ao pedir, o cliente acompanha os
passos no topo da loja e o pedido aparece na **Cozinha** ao lado (no celular, na aba Cozinha),
junto de pedidos de exemplo do iFood, da mesa e do balcão. Aceitar, pronto e despachar andam
sozinhos (alguns segundos cada) ou no toque. Tudo roda no navegador: nada vai para a API, nada é
cobrado e recarregar a página zera. O botão "Criar a minha loja" volta para o cartão de criar.

## Campo único da criação (0.279)

Pedido do David: "ao invés de colocar uma coisa de cada vez, uma barra de texto para eu enviar o
que eu quiser sobre o restaurante, seja texto, imagem, link". O cartão do topo (`Builder.tsx`) é um
campo só, como o de uma conversa: texto (cresce), links reconhecidos em pílulas, fotos e PDF pelo
clipe, colando (Ctrl+V) ou arrastando. Cada envio manda só o que é novo:

- texto e links → `POST /public/site/compose` (`SiteAiService.compose`): abre até 3 links pela
  mesma leitura do site (Maps vira pesquisa na internet; Instagram e iFood que não abrem também),
  e a IA (modelo do Site com IA) lê pelo `COMPOSE_PROMPT` (`site-ai.ts`);
- cada arquivo → `POST /public/site/compose/file?rascunho=&sessao=&nome=` (até 3 MB, tipo pela
  assinatura; modelo "ler o cardápio"): a IA diz o que é (`logo`, `menu`, `cover`, `document`).
  Logo e capa (até 600 KB) ficam no rascunho como a própria imagem (`data:`) e viram logo, ícone e
  capa nos primeiros passos (`fetchExternal` aceita `data:`).

As partes somam num rascunho `site_ai_generations.source_kind = 'compose'` (`mergeCompose`: loja
que faltava, itens novos, sugestão sai quando chega cardápio de verdade) com o CNPJ/CPF (dígitos
conferidos) e a razão social em `draft.legal`. A loja aparece na prévia da conversa de criar; o
estoque sugerido vem do `/public/site/stock` de sempre. Sem IA, o texto segue o caminho antigo (link do site/Maps ou itens
escritos). Gasto por etapa: `conversa` e `anexo` em `CREATION_STEPS`.

**Qualquer arquivo e prévia (0.350.2,** pedido do David: "precisa aceitar todo tipo de arquivo no
prompt" e "uma parte para o cliente ver a prévia"). O campo da página inicial e a conversa `/criar`
aceitam qualquer arquivo; quem decide o caminho é `composeFile` (`create/create-api.ts`) pelo tipo
lido do conteúdo (`detectKind` de `create/any-file.ts`: assinatura primeiro, depois o nome):

- **documento** (docx, xlsx, pptx, odt/ods/odp: zip lido com `DecompressionStream`, `officeText`) e
  **texto** (txt, csv, html, rtf, md: `decodeText` UTF-8 ou Windows-1252 + `plainText`) → o texto vai
  pelo `compose` em até 3 partes de 5.800 letras, com o nome do arquivo na frente. O servidor não
  mudou: continua só imagem, PDF e texto;
- **PDF** até 3 MB vai como está; maior vai como as 4 primeiras páginas em JPEG (`pdfPages`);
- **foto** em qualquer formato que o navegador abra (`openImage` de `lib/media.ts`: bitmap com a
  orientação da foto, bitmap simples e `<img>` como reserva) é reduzida (`imageBody`); HEIC que o
  navegador não abre pede outro formato;
- desconhecido tenta como foto e, se não der, diz o tipo e o que mandar.

A prévia é `create/FilePreview.tsx` (+ `file-preview.css`, prefixo `fpv-`): `AttachmentThumb`
(miniatura da foto, 1ª página do PDF ou ícone, com o tipo; tocar abre) e `FilePreviewModal` (foto
grande, até 3 páginas do PDF ou o texto que a IA vai ler). Tudo no aparelho, sem subir nada só
para mostrar; o resultado fica num `WeakMap` por arquivo. Na conversa, a mensagem enviada guarda os
próprios arquivos (`Msg.files: File[]`) e mostra a mesma miniatura. Testes em
`create/any-file.test.ts` (docx e xlsx montados no teste) e `Builder.test.tsx`.

### Contrato na criação

A janela de criar pede **CNPJ ou CPF** (e a razão social com CNPJ), já preenchidos pela IA; vão
para `tenant_profiles` no cadastro. Quando o restaurante fica pronto, a tela chama `POST
/public/site/trials/:token/contract` (só com o token da criação, 2 horas): `SiteService.contract`
gera o contrato pelo mesmo `ContractsService.create` do painel (ator "Site", sem administrador),
guarda em `trial_signups.contract_id` (erro em `contract_error`) e devolve um link novo de
assinatura (`/assinar/<token>` do painel). A tela final mostra **Assinar contrato**; quando o
cliente assina, a contratada recebe o aviso de sempre (e-mail e Status). Sem os dados da contratada
(Contrato › Configurar), o contrato não sai e a aba Criações mostra o motivo.

### Super Admin › Criações

`platform/CreationsPage.tsx` (`GET /platform/site/creations`, `GET
/platform/site/creations/session/:session`): números do mês (começaram, viraram restaurante,
contratos assinados, gasto de IA), a lista de cada restaurante criado pelo site (o que mandou,
itens, CNPJ/CPF, contrato, custo) e das visitas que não terminaram, com o passo a passo de cada
uma (a aba Criação do restaurante, `TenantCreation.tsx`, dentro da janela).

### Sistema de exemplo em tela cheia

O botão **Expandir** da moldura (e "Abrir em tela cheia") abre o `/experimente` grande num
`<dialog>` por cima do site também no computador (antes só abria outra aba), para mexer nos dados.

## Criar em conversa (`/criar`, 0.282)

Pedido do David: "desde o inicial seja esse chat com a IA e ela vá perguntando o que é cada coisa,
para quando criar o domínio já conseguir acessar com tudo pronto"; "quero que esse modal seja uma
página mesmo"; "faça aparecer o cardápio do lado igual o meu dentro do sistema, igualzinho, e dê a
opção de modificar"; "tira essas animações do lado".

- **Página própria** `/criar` (`site/create/CreatePage.tsx`, rota no `SiteApp`): nada de janela;
  clicar fora não perde nada e sair no meio pergunta antes (`beforeunload`). "Testar grátis" e o
  campo do topo levam para lá; o que foi escrito e anexado vai junto (`create/handoff.ts`, em
  memória) e a conversa já começa lendo.
- **A conversa** é a dos Primeiros passos do sistema (mesmos balões e botões, `onboarding.css`):
  manda o que tiver → a IA lê (texto e links por `compose`, cada arquivo por `compose/file`; o
  `COMPOSE_PROMPT` pede TODAS as páginas e todos os itens do PDF) → confirma o nome → confere o
  cardápio (`create/MenuEditor.tsx`: renomear, preço, descrição, tirar e pôr itens e categorias;
  item sem preço fica marcado e só entra com preço) → logo e cores (logo trocado vira WebP pequeno
  em `data:`, cores sugeridas pelo logo) → como vende → WhatsApp → endereço → tempo de preparo →
  nome, e-mail e CNPJ/CPF → cria. Sem IA no site, os itens escritos com preço entram pelo
  `parseItems`. "Voltar" desfaz um passo com as respostas guardadas.
- **Cardápio de verdade ao lado** (`create/StorePreview.tsx`): uma moldura de celular com
  `/experimente?tela=loja&previa=1`, que roda o `StoreApp` real (`sandbox/store-preview.tsx`) com
  `GET /store`, `/store/status` e `/store/branding` respondidos no navegador a partir do que a
  página manda por `postMessage` (`lib/store-preview.ts`, `previewMenu`). Mudou algo na conversa:
  o cardápio busca de novo pelo `runSoftRefresh` (sem remontar nem voltar ao topo). No celular,
  o botão "Ver minha loja" abre a prévia em tela cheia. Pedido feito na prévia é recusado.
- **Tudo pronto ao entrar**: a criação manda `setup` (cardápio conferido, cores, logo trocado,
  WhatsApp, endereço, como vende, tempo de preparo; `SetupBody` em `site.schemas.ts`).
  `SiteAiService.saveSetup` grava no rascunho do restaurante (troca o cardápio pelo conferido e
  devolve as fotos da IA pelo nome do item; sem rascunho, cria um só com o combinado) e põe
  `draft.setup`. No primeiro acesso, os Primeiros passos veem `trial.setup` (`/menu-import/signup`)
  e aplicam sozinhos, sem perguntar (`applySetup` em `OnboardingChat.tsx`: `readSiteSetup` →
  `storeDraft` → `applyAll` → entrega/retirada e tempo), com o andamento na tela. Falhou: volta
  para a conferência de sempre.
- **Cardápio inteiro, não só os itens (0.361)**: o `saveDrafts` (`features/menu-import/menu-import.ts`)
  passa os itens por `planMenuStructure` (`packages/shared/src/menu-structure.ts`, regras puras
  sem IA, testadas com o cardápio da Dogueria em `menu-structure.test.ts`) e grava junto, por
  `features/menu-import/menu-structure.ts`: a família de cada item, os grupos de complementos
  (categorias Adicionais/Bordas viram opções, não itens; ingredientes que se repetem em metade dos
  itens da categoria viram "Retirar ingredientes · <categoria>") e o fiscal (NCM, unidade, origem;
  refrigerante, água e cerveja com CEST e o padrão de ICMS-ST, criando os padrões sugeridos se não
  houver nenhum). Para o que já está cadastrado: botão **Organizar o cardápio** (`OrganizeMenu.tsx`,
  em Famílias e Grupos de complementos), que não sobrescreve família nem NCM já preenchidos.
  Família, palavra ou NCM novo: mude a regra no shared e o teste.
- A página inicial não tem mais os cartões de pedidos e vendas flutuando nem o giro do celular
  e, desde a 0.285.2, nem o celular: a barra de criar fica no meio do topo.

O e2e `site.spec.ts` faz o caminho inteiro: escreve no campo, a conversa, a prévia de verdade
(com o preço mudando), cria e entra no restaurante, conferindo "Tudo aplicado".

### Nome certo e fotos dos itens (0.284)

O David mandou o cardápio do MACMAX BURGER com o texto "o nome está no PDF" e a IA sugeriu
"Pizzaria do Zé": o texto era lido primeiro, a IA inventava um nome para ele e o `mergeStores`
fica com o primeiro nome que vê. Agora:

- O `COMPOSE_PROMPT` só aceita o nome escrito (texto, logo, topo do cardápio, @ do Instagram);
  sem nome escrito, `null`. O servidor confere: no `compose` (texto e links), nome que não está
  no que a pessoa mandou (`nameInSource` em `site-ai.ts`, ignora "pizzaria", "burger" e outras
  palavras de tipo de casa) é descartado.
- A página manda **os arquivos antes do texto** (`send()` do `CreatePage`).
- Resposta "não, o nome é mcmax" vira "Mcmax" (`nameFromReply`), e a conversa diz "Anotado".
- **Fotos dos itens**: na foto do cardápio (não PDF) a IA devolve a caixa da foto de cada prato
  (`photo`, 0–1000) e do logo (`logoBox`); `cropMenuPhotos` (`platform/site/menu-photos.ts`)
  abre a imagem uma vez, recorta até 40 fotos e o logo e grava cada uma em WebP pequeno (`data:`)
  no rascunho. A prévia mostra e o restaurante criado sobe como a foto do item.
- Item ou categoria sem foto no cardápio online (prévia e loja de verdade): o desenho da comida
  pelo nome (`pages/public/food-glyph.ts`: "X-Bacon" → 🍔, "Bebidas" → 🥤; sem palavra de
  comida, as iniciais como antes), no lugar do quadrado em branco da categoria.

### Fotos, CEP e mapa, mesas, logo com IA e o panda (0.286)

Pedido do David: pôr as fotos dos itens durante a criação; "o cardápio que aparece do lado em
formato de celular … é uma réplica do que o cliente vai ver"; achar o endereço de qualquer jeito
pelo CEP e mostrar o mapa; quantidade e configurações das mesas; mais animação com o panda; logo
mais bonito com IA e trocar depois nas configurações.

- **Foto de cada item** (`MenuEditor.tsx`, câmera no item): a página reduz a foto
  (`itemPhoto` em `create-api.ts`, 720px), mostra na hora e manda para
  `POST /public/site/compose/photo` (`SiteAiService.addPhoto`): fica em `site_creation_photos`
  (migração 0136, só o painel lê; até 600 KB, 150 por rascunho) e volta `foto:<id>`. Sem rascunho
  ainda, o servidor cria um rascunho vazio e devolve o `claim`. No `setup`, `saveSetup` troca
  `foto:<id>` pela imagem, **só do mesmo rascunho**.
- **Prévia = cardápio real**: a moldura mostra o `StoreApp` em 390px (largura de celular) e
  encolhe com `transform: scale` no computador (`StorePreview.tsx`, `usePhoneScale`). O
  `previewMenu` liga o que a loja nova vai ter (conta, conversa, mesa), e o servidor de mentira
  (`sandbox/store-preview.tsx`) responde conversa e cupons vazios. A ordem das categorias e dos
  itens é a da conversa e segue igual na loja criada (`saveDrafts` grava `position`).
- **Endereço pelo CEP**: se o endereço lido não estiver certo, a conversa pede o CEP
  (`GET /public/site/cep/:cep`, `CepService`), mostra a rua e pergunta só o número (ou "Sem
  número"); sem CEP, a rua. Depois `GET /public/site/locate` (`GeocoderService.locate`) acha o
  ponto e o cartão do mapa (`PlaceMap.tsx`, Leaflet carregado só ali) mostra o pino caindo; dá
  para arrastar ou tocar no mapa. O ponto vai em `store.location` e o primeiro acesso usa ele
  (sem geocodificar de novo). Não achou: guarda o endereço escrito e segue.
- **Mesas** (`TablesCard.tsx`): ao marcar "Mesas no salão", quantas mesas (1 a 200), lugares,
  taxa de serviço e quem leva o pedido. Vai em `setup.tableSetup`; o primeiro acesso
  (`createTables` em `OnboardingChat.tsx`) chama `POST /tables/bulk`, grava a taxa em
  `PATCH /salon/settings` e `tableSelfPickup` na loja, só se ainda não houver mesas.
- **Logo com IA**: chegou o logo, a página pede `POST /public/site/logo` (`polishLogo`, pedido em
  `assets/ai/melhorar-logo.md`, modelo de imagem do Super Admin, pago pela chave do sistema na
  etapa `logo` de `CREATION_STEPS`). O cartão mostra Original × Com IA e a pessoa escolhe; falhou
  ou passou do limite (5 a cada 10 minutos por IP), fica o original sem travar a conversa. Depois,
  em Loja online › Aparência, o botão **Melhorar com IA** (`features/media/LogoAi.tsx`,
  `POST /catalog-ai/logo`, fonte `logo_polish` na parte "Fotos dos itens e logo").
- **O panda constrói a loja (0.287.1, pedido do David: "como se ele estivesse realmente
  construindo"):** `useBuildBeat` (em `BuildScene.tsx`) anda a obra sozinho (~1,4 s por etapa:
  tijolos, porta e vitrines, toldo de escada, letreiro descendo do guindaste) e só libera o "está
  no ar" quando a obra acabou e o restaurante ficou pronto; criação e pronto são o mesmo cartão,
  para a cena não recomeçar. Já pronto ao abrir (recarregou) ou com "reduzir movimento": aparece
  pronta.
- **Sem perguntas depois (0.287.2, pedido do David: "faça todas as perguntas direto naquela
  primeira conversa"):** restaurante criado pelo site (`trial.setup` ou `trial.aiSite`) nunca
  vê a apresentação nem as perguntas dos Primeiros passos. Aplica sozinho (sem o combinado, aplica
  o rascunho do site); falhou, avisa e tenta de novo na próxima abertura. A marca de "já
  aplicado" no navegador leva a data do teste (`trialSeenKey`), porque o mesmo endereço criado de
  novo é outro teste.
- **Panda e a loja subindo**: o panda do topo e do "digitando" muda de expressão com a conversa;
  ao criar, `BuildScene.tsx` monta a fachada (parede, toldo, letreiro com o nome e o logo, porta
  e vitrine) e solta confete no fim. Só `transform` (a vitrine acende pela cor de fundo); com
  "reduzir movimento" fica parado.
- **Conversa no celular rola até o fim** também quando algo cresce depois de aparecer (mapa,
  foto, cena): o `ResizeObserver` olha cada balão. Cartão direto na conversa nunca leva
  `overflow: hidden`/`clip` (na grade de altura fixa ele vira linha de altura 0 e cobre o fim).

### QR do WhatsApp na hora e Cancelar (0.349)

Pedido do David: "no momento que eu falei que quero conectar o WhatsApp ele não gerou pra mim o QR
code" e "coloque um botão de cancelar, que vai dar rollback e excluir tudo. sem backup sem nada".

- **QR na hora:** a sessão do WhatsApp no gateway tem o id do restaurante, que só existia no fim.
  Agora o "quero conectar" reserva o id (`site_wa_reservations`, migração 0156) por
  `POST /public/site/whatsapp` (`SiteService.whatsappEarly`): devolve um token de 43 caracteres
  (só o hash fica no banco) e o QR, que a página acompanha por `GET /public/site/whatsapp/:token`
  (`WhatsQr` com `load`, cartão `.stc-wacard` na conversa). O `POST /public/site/trials` leva
  `whatsapp: <token>` e o restaurante nasce **com o id reservado** (`claimWhatsapp`;
  `databases.create(..., { id })` no modo dedicado, `provisionTenant({ id })` no compartilhado).
  Até 3 reservas por IP a cada 3 horas; reserva não usada em 3 horas é desligada no gateway pela
  varredura (`sweepWhatsapp`). A coluna é `restaurant_id`, não `tenant_id`, para a tabela não entrar
  na lista de dados do restaurante.
- **Cancelar** (botão no topo da conversa, `.stc-cancel`, com a janela "Apagar tudo"):
  antes de criar, `POST /public/site/cancel` (`cancelDraft`) apaga os rascunhos da IA dos tokens
  que a página tem (`claim_hash`, só os sem restaurante; as fotos vão em cascata) e desliga a
  reserva do WhatsApp. Depois de criar, `POST /public/site/trials/:token/cancel` (`cancelTrial`,
  só com o token da criação nas primeiras 2 horas) desliga o WhatsApp e chama
  `PlatformDatabasesService.remove` com `backup: false`: o mesmo excluir do Super Admin, sem a
  cópia final. Ainda criando, responde 409 `creating` e a página tenta de novo a cada 3 s. No fim,
  apaga o que estava guardado no navegador e volta para o início do site.

## Página do restaurante (`<endereço>/site`): retirada na 0.365

Pedido do David (08/12): "pode retirar a criação do site do restaurante… pode deixar apenas o
cardápio". A criação (primeiros passos) não escreve mais a página, a seção Loja online › Página e
o atalho do PDV saíram, e as rotas `GET/PUT /store/site` e `POST /menu-import/site-page` não existem
mais. O endereço `<endereço>/site` (link antigo) abre o cardápio (`/pedir`). A coluna
`tenant_store_settings.site` fica no banco sem uso; o código antigo está no git na 0.364.0.

## Janela de criar o restaurante (até a 0.281)

Ao continuar no cartão do topo, a janela abre em tela cheia (no computador, um painel grande): à
esquerda a loja nascendo (o endereço que vai ficar, a capa, o nome e os módulos Cardápio, PDV e
caixa, Cozinha e Delivery), à direita os dados. O endereço aparece enquanto a pessoa digita o nome,
pela mesma regra da API (`slugPreview` em `site-data.ts` = `trialSlug` da API; se o endereço já
tiver dono, a tela final mostra o certo). Os avisos ficam no próprio campo depois do primeiro
"Criar e abrir". Ao criar: a barra do navegador da prévia carrega, os módulos acendem um a um e os
passos andam com o tempo e com cada consulta; "Seu restaurante está no ar" só aparece quando a API
diz que está pronto (e depois de a loja montar, ~2,6 s no mínimo). No celular, os dados vêm
primeiro e a loja nascendo aparece quando começa a criar; o rodapé com os botões fica preso
embaixo.

## Como o cadastro funciona

1. A pessoa informa o site que já tem, o link do Google Maps ou descreve os itens. O site mostra
   uma prévia (nome, ícone e cor do site dela), sem IA.
2. Ela informa o nome do restaurante, o próprio nome e o e-mail. O restaurante nasce pelo mesmo
   caminho do painel (banco próprio, plano padrão), com os **dias de teste do plano**: um tempo só
   para o site e para o sistema, que muda em **Super Admin › Planos** (campo "Dias de teste" do
   plano padrão). Plano sem dias de teste: o botão de criar no site fica fechado.
3. Quando fica pronto (poucos segundos), a tela mostra endereço, login e senha, e o botão abre o
   restaurante **já logado** (link de uso único, 1 hora). O mesmo login vai por e-mail.
4. No primeiro acesso, os primeiros passos começam sozinhos pelo que ela informou: a loja que a
   IA montou no site, ou leem o site, o lugar do Maps ou a descrição dos itens. Com a IA ligada, o
   link do Maps vira uma **pesquisa na internet** (plugin `web` do OpenRouter): a IA confirma o
   lugar e traz telefone, endereço, horário e os links do cardápio (cardápio digital, iFood, site),
   e o melhor link é lido em seguida (`MenuImportService.fromPlace`, prompt em
   `chat/place-research.ts`). Não achou: a conversa pede o PDF, fotos ou o link do cardápio. Nos
   primeiros passos há também a opção **Achar no Google Maps**, que pesquisa pelo nome da loja e
   a cidade do cadastro (`POST /menu-import/place`, uso "menu_place" no extrato da IA).
   Os itens escritos chegam mesmo **sem IA** (lidos linha por linha: "X-Burger 28,90"; linha sem
   preço antes dos itens vira categoria). Sem IA, a pessoa também pode escrever os itens ali. O
   PDF e as fotos do cardápio entram na conferência quando a IA está ligada. Ela confere, aplica
   e segue para o painel.
5. Nos últimos 3 dias, o topo do sistema avisa quando o teste acaba. Passou do prazo sem fechar
   (a assinatura continua "em teste"), o restaurante é **suspenso**. Nada é apagado. O contrato é
   feito depois, pelo Super Admin. Para continuar: Super Admin › Restaurantes › o cliente ›
   Reativar, e mude a assinatura para ativa (ou estenda o teste antes de vencer).

Em **Super Admin › Criações › Cadastro pelo site** (desde a 0.342 o Site é uma aba de Criações):
ligar/desligar o cadastro, limite por dia e se o e-mail está pronto. O tempo de teste aparece ali
só para conferir, com o atalho para Preço. Quem criou, de onde veio e o contrato ficam na aba
Criações.

Proteções: 6 tentativas de cadastro por hora por IP, limite por dia (padrão 40), um teste por e-mail e um
campo escondido contra robôs.

## Domínio

O Traefik passa a atender `comandou.com` e `www.comandou.com` sozinho (a lista de endereços que a
API entrega ao Traefik inclui os dois). Só é preciso o DNS: registros **A** de `@` e `www` para
o IP do servidor (o `@` já é pedido na instalação). Se o domínio base apontar para outro
servidor, desligue com `TRAEFIK_SITE_HOSTS=false` na API.

A página de planos continua em `/precos`.

## E-mail de boas-vindas

O Comandou monta e manda o e-mail sozinho, pelo envio configurado em **Super Admin › E-mail**
(Cloudflare, Resend ou SMTP; passo a passo em [email.md](email.md)). Em Super Admin › Criações › Cadastro pelo site,
**Enviar boas-vindas de teste** confere antes de abrir o cadastro.

O e-mail leva o endereço do restaurante, o login e a senha inicial. A senha fica cifrada no banco
só até o restaurante ficar pronto (no máximo 1 hora) e passa, ainda cifrada, para a fila de envio
na mesma transação; sai de lá assim que o e-mail é entregue. Se o provedor estiver fora, a fila
tenta de novo sozinha (1 min, 5 min, 15 min, 1 h, 3 h) e a lista de testes mostra o erro.

Sem envio configurado o cadastro funciona igual; o login aparece só na tela.

## Esqueci minha senha do cliente por e-mail

No cardápio online, o "Esqueci minha senha" pede o **e-mail da conta** e manda para ele um
código de 6 números (vale 15 minutos, uma vez só). Nunca pelo WhatsApp (0.346.1; desde a 0.349.1
a pessoa digita o e-mail, não o celular). Sai um código, não uma senha nova, e a resposta é a
mesma exista a conta ou não.

O e-mail sai pelo envio do Comandou (Super Admin › E-mail) com o **nome do restaurante** como
remetente e o endereço padrão do Comandou. O código vai cifrado na fila e é apagado ao sair.
**Enviar código de teste**, em Super Admin › Criações › Cadastro pelo site, mostra o e-mail como o cliente recebe.

Sem envio configurado, a tela manda falar com o restaurante: a equipe gera o código na ficha do cliente (Clientes).

## Site com IA

Com uma chave do OpenRouter, o site monta a loja do restaurante com IA na hora em que a pessoa
cola o link do site, do Google Maps ou descreve o cardápio. A conversa de criar (`/criar`) mostra
a IA lendo e, ao lado, a loja dela: nome, frase de abertura, cores, categorias e itens (com
descrição). Lugar sem cardápio (só o Maps) ganha itens sugeridos, sempre sem preço.

- **Só liga com chave.** Sem chave, desligado ou com o limite esgotado, o site funciona como
  antes, sem IA, e nada aparece de diferente para o visitante.
- **Chave (0.276).** Toda a criação pelo site sai da **chave do sistema** ("OpenRouter · chave
  do sistema (esteira)", Super Admin › Credenciais): é gasto do Comandou, não do restaurante.
  Sem ela, cai na dos restaurantes, e a aba Criação do restaurante avisa. Para segurar o gasto,
  use os limites abaixo.
- **Limites** (Super Admin › Criações › aba Site com IA): teto de tokens de resposta por site, tokens por dia
  e por mês somando todos os sites (0 = sem limite) e sites por visitante (IP) em 24 horas. Além
  disso, cada IP chama a geração no máximo 6 vezes em 10 minutos.
- **Consumo.** Cada site montado fica registrado com tokens, custo, de onde veio e, se a pessoa
  criou o restaurante, qual. A tela mostra o gasto do dia e do mês, quantos viraram restaurante,
  o gasto por cliente e o que a IA montou. O total também entra em Super Admin › Tokens
  (fonte "Sites com IA").
- **Rascunho vai junto.** O cadastro leva o site montado (token de uso único, válido por 3
  horas). Nos primeiros passos, a conferência já abre com a loja e o cardápio da IA, sem gastar o
  limite de IA do restaurante. Nada entra na loja sem a pessoa conferir.

### Cardápio e estoque na janela de criar (0.276)

Com o site com IA ligado, a janela de criar tem o campo **Seu cardápio (opcional)**: a pessoa
manda a foto ou o PDF (até 3 MB, uma página por vez, até 8 páginas) e a IA separa os itens com
os preços (`POST /public/site/menu`, modelo de "ler o cardápio" de Tokens). Logo depois, a IA
sugere o **estoque para começar** de cada item, com quanto avisar para repor (`POST
/public/site/stock`, modelo da conversa, o mais barato; uma vez por item; peso, rodízio e
adicional ficam "sem controle"). Sem cardápio enviado, a mesma sugestão sai para os itens do
site montado pela IA quando a janela abre.

- O cardápio enviado vira um rascunho em `site_ai_generations` (`source_kind = 'menu'`), com o
  mesmo token de 3 horas e o mesmo limite por visitante; o cadastro leva os dois (`aiSite` e
  `aiMenu`). Nos primeiros passos, os itens do cardápio enviado valem no lugar dos do site, e a
  conferência ganha a coluna **un** (estoque sugerido, editável; vazio = não controlar). Ao
  aplicar, o estoque entra pelo controle simples do item (`PUT /stock/products/:id/quantity`
  com `minQuantity`).
- **Primeiros passos pela chave do sistema.** Nos primeiros 7 dias do restaurante criado pelo
  site, o que a IA faz nos primeiros passos (ler foto, PDF, link e texto, achar no Google Maps,
  fotos dos itens) também sai da chave do sistema, até o limite "Tokens dos primeiros passos por
  restaurante" (Site com IA; padrão 400 mil, 0 = desligado). Passou disso ou dos 7 dias, volta a
  contar no limite de IA do restaurante. Leitura do site do restaurante (página da loja) segue
  no limite dele.
- **Gasto por etapa.** Cada chamada fica em `platform_ai_usage` com a etapa (`step`), o
  restaurante (`tenant_id`) ou o rascunho (`generation_id`). A visita ao site tem um id
  (`session`, guardado na aba do navegador) que junta os "Refazer" ao restaurante criado no fim.
  Super Admin › Restaurantes › restaurante › aba **Criação** (só para quem nasceu pelo site)
  mostra o gasto de cada etapa, o limite dos primeiros passos e as chamadas; a lista de testes de
  Site mostra o total.

Tabelas: `platform_site_ai_settings` e `site_ai_generations` (migração 0071); cardápio enviado,
sessão, etapa e limite dos primeiros passos na 0131.
