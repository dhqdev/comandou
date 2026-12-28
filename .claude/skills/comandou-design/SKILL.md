---
name: comandou-design
description: Padrão visual do Comandou (minimalista e clean, laranja #E23A00, sem enfeites, movimento de mola, modais que abrem perto do botão) e as exceções do site público (sempre claro, menu solto, React Bits e Uiverse). Use ao criar ou mudar qualquer tela, botão, cartão ou modal do app web, do painel Super Admin ou do site comandou.com.
---

# Design do Comandou

Visual de **sistema de trabalho**: sóbrio, limpo e confortável para turnos longos. Este guia manda sobre as outras skills de design desta pasta (`frontend-design`, `web-design-guidelines`, `emil-design-eng`, `impeccable`), que servem de referência de acabamento, não de estilo: aqui nada de ousadia, gradiente ou vidro.

## Regras

- **Tokens, sempre.** Cor, raio, sombra e fonte só por `var(--cm-*)` (`apps/web/src/design-system/tokens.css`). O lojista troca a cor da marca (`brand.ts`): nunca escreva `#e23a00` ou outro laranja numa tela.
- **Super Admin sem título no topo (0.358, pedido do David):** telas e abas do painel não mostram título nem descrição em cima ("Servidor", "Sistema da VM", "Banco"…); o conteúdo começa direto. Não volte com `PageHead` de título/sub no painel. Terminal (`.adm-term*`): fundo escuro próprio do xterm, barra com bolinha de estado, Colar `secondary` e Fechar `ghost`; colunas com `minmax(0,1fr)`/`min-width: 0` (senão o xterm encolhe a cada ajuste no celular).
- **Laranja padrão `#E23A00`** (botão `--cm-brand-600` `#D63400`, texto branco 4,8:1). Use só na ação principal da tela, item ativo e foco. O resto é neutro.
- **Sem enfeites:** nada de gradiente, brilho, sombra forte ou cartão colorido cheio. Separe com linha fina (`--cm-border`). Sombra só em camada flutuante (modal, menu). O vidro (`backdrop-filter`) só existe nas janelas e folhas, ligado por `liquid.ts`.
- **Cara de site feito por IA, nunca:** faixa colorida grossa no topo ou na esquerda de cartão/aviso, rótulo minúsculo em CAIXA ALTA com letra espaçada, ícone dentro de quadradinho colorido, cartão que "sobe" no hover. Estado é uma bolinha de cor ou o contador; título de seção é texto normal, cinza e semibold. Limpeza da 0.244 (não volte): "Online" dos cartões do PDV, títulos dos submenus (`.cm-flyout__title`) e rótulos do garçom, Fiscal, Estoque e Relatórios em caixa normal; Cozinha com urgência no contorno inteiro (2px âmbar/vermelho, fundo tingido no atrasado) e colunas sem faixa no topo, ícone solto; Caixa com bolinha de cor na sangria/suprimento; Status do Super Admin com fundo leve na linha; números do Estoque numa faixa só (`st-kpis`, linhas finas, sem cartão por número); ícone da Impressão solto, sem quadradinho laranja com brilho; círculos de ícone do rodapé do pedido sem degradê; topo do chamado sem lavagem de cor. Na hora de revisar, a varredura é: `text-transform: uppercase` com `letter-spacing`, `border-left`/`inset Npx 0 0` colorido, `linear-gradient` decorativo, `:hover` com `translateY(-…)` e emoji em texto da interface (emoji do lojista, como ícone de categoria e respostas prontas, fica).
- **Botões:** um primário por tela (`Button variant="primary"`), o resto `secondary` ou `ghost`. Alturas 30/38/44. Cancelar/Fechar `ghost` ou `secondary`. O `ghost` com texto tem fundo cinza leve (nunca parece texto solto); só ícone fica sem fundo.
- **Cor do restaurante (`brand.ts`, 0.369):** o botão e os selos cheios ficam na cor exata escolhida também no modo escuro (pedido do David: o dourado virava verde-oliva); a letra é a que ler melhor (`onColor`: escura nas cores claras). Só cor escura demais (claridade OKLCH < 0,5) clareia para aparecer no fundo escuro. Nunca volte a escurecer a cor para forçar letra branca.
- **Movimento:** molas de `tokens.css` (`--cm-spring` para algo nascendo, `--cm-spring-snappy` para toque/liga-desliga/indicador, `--cm-spring-smooth` para folha), com as durações `--cm-spring*-dur`. Curvas geradas por `spring.ts` (o teste confere). Só `transform` e `opacity`; o que se toca afunda (`scale(.96–.98)`) e volta com a mola. **Rápido acima de tudo** (pedido do David): janela abre em ~0,25 s e fecha em ~0,16 s, mola quase sem pulo; nada passa de 300 ms. Janela nunca muda de lugar depois de aberta (carregou mais conteúdo: cresce, não desliza). Troca de tela inteira não anima (sem fade nem deslize; **exceção desde 30/11: o app da equipe**, só com transform, veja "App da equipe nos três aparelhos"): no cardápio do cliente a entrada de tela (`.screen`) voltava a rodar sozinha no iPhone e a tela do pedido piscava (0.230.1); a moldura do painel também troca na hora (`transition.ts`, `ENABLED = false`). **Acompanhamento do pedido do cliente: movimento sem opacidade (0.240.1/0.241.1):** `PublicOrderPage` (abre em `/pedido/:token`, fora do `StoreApp` e do `.screen`; é por ali que o pedido da mesa abre) mantém os desenhos com `live`/`ride`, mas nenhuma animação da tela pode mexer em `opacity`: o vapor que sumia e aparecia fazia o Safari do iPhone esmaecer a tela inteira em ~50% e voltar, sem parar. Vapor e vento passam desenhando o traço (`stroke-dasharray` + `stroke-dashoffset`) e deslizando; o resto é `transform`; o desenho fica numa camada própria (`will-change: transform`) e o pulso do motoboy no mapa fica parado nessa tela. O teste `PublicOrderPage.test.tsx` lê `art.css`/`public.css` e falha se uma animação que vale para a tela tiver `opacity`. Desenho novo animado: só transform e traço. **Celular numa tela só (0.285.3, pedido do David: "não quero que o cliente precise rolar"):** até 699px (`@media (max-width: 699px)` no fim de `public.css`) a `.track` é uma coluna com `min-height` da tela menos o menu de baixo: topo compacto, status deitado (desenho à esquerda), etapas na horizontal, resumo com 2 itens (1 no celular baixo, ≤760px de altura) e "+ N itens" (`useMedia` no `PublicOrderPage`), ações presas no pé dividindo a largura; "atualiza sozinha" vira a bolinha no canto do cartão. Entradas `trk-*` só com transform (e anel com `border-color`), dentro de `prefers-reduced-motion: no-preference`. Conferir em 414×896 e 375×667 sem rolar.
- **Dark mode:** azul-ardósia (slate) no jeito do MAX que o David mostrou (moldura `#1b2230`, fundo `#222a37`, cartão `#283141`, realce `#2e3849`, linha `#3e4a5e`; desde a 0.164.1). **Campos** no escuro saltam do cartão (pedido do David, 0.182.1): fundo `#323d50`, linha `#66728a`, texto branco, pelos tokens `--cm-input-bg/-line/-text` (campo grande) e `--cm-field-bg/-line` (campo compacto do formulário no computador); campo novo usa esses tokens, nunca `--cm-surface-sunken` direto e laranja suave; escreva só com tokens e ele vem junto. Nada de preto puro ou grafite neutro de volta. `DARK_SURFACE` em `brand.ts` acompanha o cartão. Se criar token novo, defina também no bloco escuro de `tokens.css` (os dois blocos) e confira `brand.ts`.
- **Acabamento fino (0.198.3, lista "10 ajustes finos" que o David mandou):** linhas `--cm-border`/`--cm-border-strong` são **transparentes** (preto 7%/12% no claro, azul-claro 20%/32% no escuro): não volte para cinza chapado e não sobreponha duas linhas com `margin: -1px` (escurece; tire a borda de um lado). `color-mix` sempre `in oklab` (nunca `in srgb`); degradê entre duas cores com `in oklch` numa segunda linha depois da versão comum (navegador antigo ignora a de baixo). **Raio concêntrico:** dentro de algo com folga pequena, raio de dentro = raio de fora − folga − linha (`calc(var(--cm-radius-md) - 3px)` no `.cm-seg`; submenu `.cm-flyout` = link 8px + 8px + 1px). Foto de produto em `.ph` (cardápio) usa `--cm-photo-bg` + `mix-blend-mode: var(--cm-photo-blend)` (multiply no claro, normal no escuro). Ainda **não** feitos (decidir antes): traço do ícone acompanhando o peso do texto, troca com desfoque, altura animada fora do menu lateral e máscara nas faixas que rolam do cardápio.
- **Tipografia:** Inter, títulos de seção pequenos e discretos, números tabulares; sem caixa alta em rótulos.
- **Ícone animado no menu (0.366.1; refeito na 0.370.1, pedido do David: "faça uma animação diferente para cada ícone" e "começa com eles apagados… quero que dê o efeito direto"):** `design-system/nav-fx.ts` + `nav-fx.css`. Cada ícone do menu lateral, do trilho do tablet e das abas do celular tem a **sua** animação curta (até ~600 ms, só transform no `<svg>` ou nos traços, com `transform-box: fill-box`): loja balança o toldo, casa pula, grade pulsa mesa por mesa, calendário vira a folha, chapéu estufa, carteira chacoalha, caminhão arranca com as rodas quicando, livro fecha e abre, caixas caem empilhando, maleta é erguida, controles deslizam os botões, + gira um quarto, Menu respira (lista no topo do `nav-fx.css`; ícone novo no menu ganha a sua lá, pela classe `lucide-*`). Os outros (Pedidos, Fiscal, qualquer ícone sem animação própria) ganham a **caneta**: uma cópia de cada traço (`.cm-fx-ink`, `pathLength="1"`, posta pelo `nav-fx.ts`) passa na cor da marca por cima do ícone e some. **O ícone nunca some nem começa apagado** (não volte ao `stroke-dashoffset` no traço de verdade). Roda pelo atributo `data-fx` (mouse entrando no item no notebook, toque no tablet/celular), nunca por `:hover` (no toque o hover fica preso). **Fica quieto** com o menu lateral aberto (largo, fixo ou espiando: só roda recolhido), com uma janela (`dialog[open]`) ou o submenu ao lado aberto, e no item que abre uma folha (`data-nofx`). Nada com "reduzir movimento". **Toque (0.384, pedido do David: "no tablet, quando passo de um pro outro, dá uma travada"):** no tablet e no celular o item recebe `data-fx="tap"` e o `<svg>` inteiro se mexe (`cm-fxt-*`, um jeito por ícone, só transform no próprio svg, que o navegador anima fora da página), sem caneta nem partes; as partes e a caneta são só do mouse (`data-fx="hover"`). Não volte a animar as partes por dentro do desenho no toque: a tela nova monta em seguida e a animação parava no meio.
- **Menu lateral (computador):** uma barra só, com o mesmo desenho aberta e recolhida. Aberta: 264px, itens de 42px com letra de 16px e ícone de 22px numa coluna de 24px, subitens de 15px, títulos de seção de 13px (maiores na 0.242, pedido do David); o painel encosta reto no menu e no topo (sem canto arredondado no encontro, pedido do David). Recolhida: 68px, **só os ícones, sem nome** (o ícone fica parado no mesmo lugar; recolher só estreita a barra e apaga os nomes), o painel mantém o canto de 18px. **Três jeitos** (`RailMode` em `app-frame.tsx`, 0.242, guardado em `cm-rail-mode`; `data-rail-mode` na moldura): `aberto` (fixa; abrir/fechar troca a coluna do conteúdo **de uma vez** e só a barra anima a largura, 280 ms, `--rail-ease`, passando por cima do conteúdo enquanto recolhe; nunca volte a animar `grid-template-columns`: refazia o layout da tela inteira a cada quadro e travava, 0.370.1), `mouse` (recolhida; **encostar o mouse abre por cima do conteúdo**, `data-peek`, sombra de camada solta, e sair fecha) e `fechado` (só ícones sempre; o mouse não abre, grupo abre o submenu ao lado, nome do item na etiqueta escura `.cm-railtip` ao lado do ícone, que corre de um item para o outro; nunca volte ao `title`). A escolha é **só no botão do topo da barra** (`.cm-rail__toggle`, ao lado do nome): **cada clique passa para o próximo jeito** (aberto → mouse → fechado → aberto), **sem janela nem submenu** (pedido do David, 0.244.1); só o ícone gira no lugar (`.cm-rail__toggle-ic[data-spin]`, mola rápida, não anima ao abrir a tela) e mostra o jeito atual (`PanelLeft`/`PanelLeftDashed`/`PanelLeftClose`), com o próximo no `title`; no `fechado` ele aparece no lugar da logo ao encostar o mouse (ou pelo Tab). Nada de botão para isso no pé do menu (pedido do David). A coluna da barra é `minmax(0, 1fr)` e item, grupo e seção têm `min-width: 0`: sem isso o título da seção e os subitens escondidos alargavam a barra recolhida e, no clique num grupo, ela rolava de lado e sumia com os ícones. Grupos abrem embaixo deslizando (`.cm-rail__subwrap`, 0fr ↔ 1fr). Não troque o desenho entre aberta e recolhida (a animação depende de os itens serem os mesmos). **Galhos dos subitens (0.348, pedido do dono, BranchedMenu do React Bits):** no grupo aberto, um tronco sai do ícone e cada subitem tem um galho com curva (`design-system/rail-branches.tsx`, `RailSub` + `RailBranches`, SVG medido pela posição real de cada subitem, porque a altura muda com a tela baixa e o `rail-fit.ts`); o caminho até a tela aberta é um traço `--cm-brand-500` que corre do topo (`stroke-dashoffset`, 400 ms), recolhe ao fechar o grupo e redesenha ao abrir. Linha em cor sólida (`--rail-line`, mistura com o fundo do menu), nunca `--cm-border-strong` (transparente: escurece onde o galho encontra o tronco). Não volte com o fio `border-left` nem com o traço `::before` no subitem ativo. O elemento do grupo chega ao desenho por `useState` + ref de função (o efeito do filho roda antes da ref do pai).
- **Busca só "Pesquisar"** (0.244, pedido do David): todo campo de busca mostra só "Pesquisar". O que a busca encontra fica no `aria-label` (leitor de tela e e2e) e, quando ajuda, no `title` (dica ao parar o mouse). Lista: `ListToolbar` com `searchLabel` + `searchHint`; nunca volte com "Buscar: nº, cliente, telefone…" escrito no campo.
- **Topo do app do restaurante (0.242):** sem número da versão (fica no pé da tela Conta) e sem o nome do restaurante (fica no menu aberto e no `title` da logo). A busca mostra só **"Pesquisar"** e o atalho Ctrl K (o que dá para achar aparece ao abrir). No celular (até 640px) o botão de tema também sai do topo (`.topbar__theme`; fica em Conta › Este aparelho), para sobrar espaço ao nome da tela. Sem botão de som no topo: os ajustes ficam em Conta › Este aparelho › **Sons de aviso** (`SoundSettings` de `features/shell/SoundControl.tsx`); o botão de som (`SoundControl`) segue só na barra da cozinha e do entregador, e o PDV mantém o Silenciar.
- **Campo que pisca ao chegar** (link do assistente de IA com `?foco=`, busca do topo e cartão de Credenciais): sempre o `.cm-spotlight` (`lib/spotlight.css`, importado por `lib/deep-link.ts`, por isso vale também no Super Admin), aplicado por `spotlight()`/`useSearchSpotlight`. Não crie outro efeito de destaque; elemento novo que deve piscar ganha `data-search-id`.
- **Esqueleto nunca pisca a opacidade** (0.244): só o brilho que passa (`cm-sk-shine`, fundo), como o `.cm-bone`, o `.sk` do cardápio e o `.board__skeleton` do PDV. E esqueleto feito com elemento HTML no mesmo lugar do conteúdo leva `key` própria (ex.: `<main key="carregando">` × `<main key="pedido">` no `PublicOrderPage`), para o React montar a tela do zero. Era a tela do pedido piscando no iPhone: o `<div className="sk">` pulsava a opacidade (1 ↔ 0,5), o React o reaproveitava como o `.track` da página inteira (bloco → grade no meio da animação acelerada) e o Safari seguia pulsando tudo a 50%. Os testes do `PublicOrderPage.test.tsx` conferem as duas coisas.
- **Sem selecionar a tela ao arrastar o mouse** (pedido do David, 0.251): `#root` tem `user-select: none` em `base.css` (e sem o menu de copiar ao segurar o dedo no iPhone, `-webkit-touch-callout: none`; foto não arrasta). Volta a selecionar só onde faz sentido copiar: campos, `contenteditable`, `pre`/`code`, `dd`, o texto dos balões de conversa (`.scx-text`, `.tc-ai__text`, recado e comentário do Mural) e qualquer coisa com `.cm-selectable` ou `data-selectable`. Texto novo que a pessoa vai querer copiar (código, chave Pix, link, número de pedido grande): ponha `.cm-selectable` nele.
- **Mensagem enviada sem pulo** (0.251): os balões entram só com `transform` (`scx-in`/`scx-send`, sem opacity), o botão Enviar é o `SendButton` (`store-chat/ChatKit.tsx`: fica laranja no voo do aviãozinho, não ganha o foco no toque) e a conversa desliza o que já estava na tela com `glide` (`features/chat/glide.ts`, FLIP com `translate3d`) em vez de dar o salto. A foto enviada segue mostrando a prévia local (não recarrega da rede) e o nome de quem mandou não muda depois de salvar (senão o agrupamento dos balões trocava). Pontinhos de "digitando" e cursor só com `transform`/fundo.
- **Erro nunca técnico (0.352, pedido do David):** texto de erro passa por `friendlyText`/`friendlyError` (`lib/friendly-error.ts`); o `toast(..., 'danger')`, o `Alert tone="danger"` e o `errorMessage` da API já fazem isso sozinhos. Tela que quebra mostra o `.cm-crash` (panda `wow`, título curto, "Tentar de novo" + "Recarregar o app"); nunca mostre `e.stack`, nome de exceção ou inglês. **Rodinha no cursor:** `html[data-busy]` (`lib/busy-cursor.ts`): gravação, leitura logo depois de clique/tecla e tela baixando; carregamento novo fora do `api()` usa `trackBusy(promessa)`. Polling de fundo não usa.
- **Arquivo na conversa (0.351):** documento é o cartão `.scx-doc` do `ChatKit` (ícone pelo tipo, nome numa linha, "Excel · 18 KB", baixar à direita; fundo `currentColor` 8%, sem cor própria) e, sem legenda, a hora vai embaixo do cartão (nunca a pílula escura por cima, que fica só na foto/vídeo). Anexo antes de enviar: ícone + nome + tipo/tamanho (`.scx-attach__doc`). Foto e vídeo em tela cheia com o botão de baixar (`.scx-viewer__save`) ao lado do fechar. Ligue com `allowFiles` no `ChatPane` (e `documentPath` quando o documento sobe por outra rota, 0.353: cardápio, Clientes, Suporte e Super Admin › Conversas). Chat da equipe (0.353): clipe no campo (foto JPEG/PNG/WebP/GIF segue reduzida; o resto vai como documento), `DocCard` exportado do `ChatKit` no balão e "Arquivo apagado para liberar espaço" (`.scx-gone`) quando o limite tira o arquivo.
- **Cardápio do cliente sem piscar ao voltar (0.254):** nada em laço anima `opacity` no cardápio (`pages/public/*.css` e `store-chat.css`): anel que cresce e some usa `border-color`/`background-color` até `transparent` + `transform` (`acct-pulse`, `sf-here-wave`, `tw-ring`), carimbo e folha do calendário encolhem até `scale(0)` (`art-stamp`, `art-rsv-*`); o teste `pages/public/motion.test.tsx` falha se voltar. Foto que já apareceu na visita volta na hora (`Photo` de `ui.tsx` guarda as já vistas e marca `data-instant`, sem o fade). Cartões e banners do início só entram com fade na primeira vez (`:root[data-sf-seen]`, posto pelo `useFirstViewOnly` da `HomeScreen`): voltar do item, buscar e filtrar não refazem a entrada. Animação que liga por atributo que já vem ligado (ex.: coração favoritado) só roda no toque (`data-pop` do `HeartButton`), nunca ao montar a lista. Sacola: a foto vira bolinha e voa em arco até a sacola à vista (`pages/public/fly-to-cart.ts`, 0.254.4: camadas `.fly` X / `.fly__y` arco / `.fly__lift` pegar / `.fly__disc` recorte e encolher, cada uma anima uma coisa; tempo, arco e tamanhos puros em `flightPlan`, testados; foto fora da tela sai do botão tocado; no máximo 4 no ar) e a sacola (`[data-cart-target][data-bump]`) recebe com `sf-land` (amassa e volta), o anel `sf-land-ring` (border-color até transparent) e o número com `sf-count`; `onLand` vem um pouco antes do fim do voo para casar e o total dá o pulinho `sf-tick` (inline-block + `sum-tick`). O ícone e o total são irmãos remontados pelo `bump`: cada um com a sua chave (`bag-${bump}` e `sum-${bump}`). Com a mesma `key={bump}` nos dois, o React deixava sacolas velhas na tela e a pílula mostrava "1 2 2" com dois itens (0.254.1).
- **Carregamento é esqueleto** (pedido do David, 0.206): conteúdo que está chegando usa `Skeleton` (`design-system/skeleton.tsx`) no formato do que vem: `list` (padrão), `table`, `cards`, `grid` (produtos), `form`, `detail` (janela/gaveta), `board` (cozinha, chamados), `chat`, `page` e `qr`; formato próprio se monta com `Bone` (ex.: `MenuSkeleton` do cardápio). App inteiro abrindo: `AppSkeleton` (igual ao `#cm-boot` do `index.html`; mudou um, mude o outro). `Spinner` fica só para ação em andamento (entrar, salvar, enviar, buscar, abrir um link) e dentro de botão. Nunca "Carregando…" solto nem ícone girando no lugar de uma lista.
- **Celular e PWA:** um campo por linha, alvo de toque 44px, folha que sobe de baixo (padrão Planejai: alça, rodapé fixo, botão principal ocupa o espaço que sobra). Com janela ou folha aberta (`dialog` modal) a página de trás não rola: `html:has(dialog[open]:modal)` em `base.css` e `installModalScrollLock` (`design-system/modal-scroll-lock.ts`) barram o arrasto que não tem o que rolar dentro da janela (pedido do David, 0.229). Folha nova feita sem `<dialog>` precisa do mesmo cuidado.
- **App do cliente (0.256, pedido do David com prints de outro app só como ideia de layout; nada de marca, cor ou texto de lá):** início com a saudação, o nível e os pontos no topo, aviso de loja aberta/fechada com o horário, banner em cima das categorias em quadrados e o selo "Ganhe N pts" no cartão do item (sem a parte de entrega no início). Opções do item em cartões com a foto à esquerda (`.og__list[data-cards]`) e contador + / − (`.og__qty`) quando o grupo pode repetir. Conta em quadrados (`acct-tile`): 3 por linha no celular, sem a explicação (só o número de avisos), 4 com a explicação no tablet e no computador; Sair é o quadrado em vermelho. Cupom é um tíquete com recortes (`.cpn`), nunca cartão colorido cheio. Estilos novos ficam no fim de `pages/public/app.css` (carregado por último). Painel: classes `aa-*` em `features/loyalty/app-admin.css`; cor de nível é dado da loja (`LEVEL_COLORS`), como as cores dos entregadores.

- **Início no estilo de app (0.289, cardápio social fase 1, pedido do David com prints de outro app só como ideia):** `SocialHome.tsx` + `social.css` (prefixo `so-`). "Bom dia, nome" em 22px com o selo da loja e a conta, cartão da loja com linha fina, `SlideTabs` Salão/Delivery centrado (até 320px), carrossel de ponta a ponta no celular (quadrado, sem canto; no tablet/notebook na coluna, 16:7), atalhos numa barra só de linha fina (`so-quick`, divididos por linha; três atalhos até 420px viram ícone em cima), Meus pontos em três números com linha fina (nunca cartão escuro ou colorido), destaques (4) e categorias em grade de 4. O Cardápio é o botão redondo do meio no menu de baixo (`.mnav__item[data-center]`, 52px na cor da loja, sobe 22px). Vídeo do banner (`BannerVideo`) toca só na tela e fica parado com movimento reduzido; nunca cresce no hover. **iPad e notebook (0.289.1):** no `desktop` (notebook e iPad deitado) o Início é `so-hero` em duas colunas (carrossel 16:10 à esquerda, coluna de 300–360px com loja, Salão/Delivery, atalhos em lista e pontos); no `tablet` (iPad em pé) o carrossel 16:7 em cima e a loja ao lado do Salão/Delivery embaixo. A conta sai do topo fora do celular (fica no menu). Os queridinhos (`.so-feat`) mostram uma fileira cheia: 4 no celular (2×2), 3 no tablet (4 a partir de 960px), 4 no notebook. Com o Início novo, o Cardápio (`HomeScreen`) troca o topo por `so-mhead` (título + selo) e não repete banners nem atalhos. `social.css` é importado no `StoreApp` depois do `app.css`. Abas Salão/Delivery e Entrega/Retirada da sacola dividem a largura (`flex: 1 1 0`).
- **Comunidade do cardápio (0.301, cardápio social fase 2, pedido do David: "bastante animação entre as transações", "rápido, abrir as fotos rápido"):** `pages/public/community.css` (prefixo `cy-`). Post no feed = cabeçalho (avatar desenhado, nome, selo `BadgeCheck` "Pediu aqui" na cor da loja, "★ 5,0 · pediu no delivery · 2 h", "Destaque da casa" quando a loja fixou), foto em quadro de 16 px (proporção da foto presa entre 4:5 e 16:10), item marcado numa pílula branca em cima da foto, botões curtir/comentar/enviar/salvar (contador some no zero), legenda em 3 linhas e "Mais gostou / Menos gostou" com polegar verde/âmbar. Feed: uma coluna no celular (abas Para você/Seguindo embaixo do título), duas colunas no tablet, coluna de 600 + "Em alta"/"Quem mais posta" no notebook. Categorias viram bolinhas de 68 px com anel na cor da loja (primeira é "Seu post"); no celular o "+" do topo sai (a bolinha publica) e fica só o coração dos avisos. **Exceção ao "troca de tela não anima" do cardápio, só nas telas da comunidade:** `motion.ts` usa a View Transitions do navegador (foto da tela, não a tela; o defeito do iPhone da 0.230.1 era a `.screen` animando de verdade): `push` entra da direita e a de trás recua 24%, `back` o contrário, `up` sobe de baixo (post e publicar), `zoom` faz a bolinha crescer até o Assistir; a foto do cartão e a do post aberto têm o mesmo `view-transition-name` (`mediaName`); abas de baixo, barra do tablet e menu lateral ficam paradas (`sf-nav`, `sf-appbar`, `sf-side`). Só transform, ≤300 ms, desligado com "reduzir movimento", sem `startViewTransition` e no navegador de teste. Abrir o item a partir da comunidade usa o `navigate` de sempre (o item tem a foto que cresce própria, `morph.ts`). Curtir: coração pula (`cy-heart-pop`) e solta 6 bolinhas; toque duplo mostra o coração grande que cresce e encolhe até sumir (sem opacidade). **Assistir** (tela cheia preta): rolagem com encaixe nativa (para cima = próximo item, para o lado = fotos da casa e dos clientes, vídeo de cliente primeiro), barrinhas no topo, ações na lateral, Adicionar na cor da loja; a **sombra escura em degradê em cima e embaixo da foto é a única exceção ao "sem gradiente" aqui** (funcional, para o texto ler sobre a foto); no notebook a foto fica em pé (9:16) no meio e as informações ao lado, setas e teclado. Foto rápida: miniatura `?w=640` na hora e a original por cima só onde é grande (`MediaView full`); vídeo baixa só quando entra na tela (≥60%), toca mudo e para fora dela. Painel (Loja online › Comunidade, `cya-`): pílulas Posts/Ajustes/Números, linha por post com a miniatura, pílulas de estado (denúncia vermelha suave, escondido âmbar, destaque na cor da loja), Destacar/Esconder `ghost`, interruptores `os-toggle--lead` (salvam na hora) e marcações em pílulas com X.
- **Topo do cardápio no celular (0.264.1, pedido do David; 0.265.2):** a primeira linha é só o **"Olá, nome"** (ou "Olá!"), em 22px, com o sino dos avisos à direita quando há aviso (linha de 44px com ou sem o sino); os pontos ficam na linha de baixo, de ponta a ponta (`.hm-hello` em grade, `.hm-hello__text` com `display: contents`), e o topo tem 18px em cima e 16px entre as partes. **Selo "Loja aberta" / "Loja fechada" no canto de cima, à direita, sem tempo de entrega** (0.270, pedido do David; celular, tablet e notebook): `OpenBadge` em `HomeScreen.tsx` (`.hm-open`, pílula de 32px no celular e 36px no resto, à esquerda do sino e da conta), verde com o pontinho e uma onda lenta (`hm-open-wave`, parada com movimento reduzido) quando aberta, cinza e parado quando fechada; vem de `menu.store.isOpen`, que o servidor já calcula com o horário e a pausa. Nunca volte a pôr o tempo ("35–50 min") no topo, nem a faixa larga `.hm-status` (saiu na 0.270): loja fechada também avisa na linha de baixo do cartão da loja (`.hm-store__closed`, lua + "Fechada. Abre…", em âmbar, no lugar do endereço), em todos os tamanhos; na mesa pausada, "Mesa X · chame o garçom". O tempo de entrega fica nas informações da loja e na sacola. No tablet e no notebook o cartão da loja ocupa a linha inteira embaixo do "Olá". **Sem busca nem filtro no celular**: a `.searchbar[data-bare]` fica só para as categorias em texto que grudam no topo (`cchips`) e a tela usa sempre `NO_FILTERS`; o esqueleto do `index.html` esconde a busca no celular. **Exceção pedida ao "sem gradiente":** o cartão da loja (`.hm-store`) tem o contorno fino (1px, sem sombra) em `conic-gradient` na cor da loja que gira devagar (`@property --hm-spin`, parado com movimento reduzido). Não leve esse efeito para outros cartões. Na faixa sem busca, a pílula das categorias presas (`.cchips__pill`) desce junto com a folga de cima (`top: 12px`); mudou a folga, mude a pílula. As pontas da faixa somem num degradê (`mask-image`). As fotos dos grupos (`.ctiles__track`) têm 6px de folga em cima e embaixo para o anel da categoria marcada não ser cortado. A prévia da Loja online (`?previa=1`) põe `data-previa` no `<html>` (em `main.tsx`) e some com a barra de rolagem (`base.css`).

- **`/criar` no celular (0.356.1, pedido do David: "já abre com o modal aberto, quebra ao subir,
  não consigo clicar"):** nenhum campo da conversa ganha `autoFocus` em tela de toque
  (`autoFocus={!touchScreen()}`); o `viewport.ts` só prevê o teclado com toque/clique de verdade
  no último 1 s (`TOUCH_MS`), senão o foco sozinho encolhia a conversa e deixava um vão cinza. Rolar
  para o fim rola só a `.stc-thread` (`scrollTo`), nunca `scrollIntoView` (no iPhone ele rola a
  janela e a tela fixa sai do lugar do toque); a janela fica presa em 0 enquanto o teclado está
  fechado. Cartão da conversa no celular sem o recuo de 46px (`.stc .stc-card`, porque o
  `onboarding.css` carrega depois). O QR do WhatsApp fica na conversa logo depois do "Sim, quero
  conectar" (`waAfter`), não preso no fim. Conferir em 375×667 clicando em cada passo.
- **Tablet e notebook alinhados (0.356.2, pedido do David com prints do iPad):** o painel da mesa
  (`.tabm-panel`) é um contêiner (`tabmp`): o rodapé tem "+ Pedido" do tamanho do texto e o
  Fechar conta com o resto, sem quebrar linha; abaixo de 520px o "+ Pedido" fica curto e abaixo
  de 420px o valor sai do botão (`.tabm-pay__amt`). Nome da mesa no cartão termina em "…"
  (`.tbl3__n`). Rodapé da Nova venda em páginas (`.nsale[data-pages] .nsale__foot`): grade com o
  aviso na linha de cima (`msg`) e embaixo o total à esquerda ("Total · N itens" pequeno, valor de
  28px) e o botão de 56px à direita, metade cada. Cardápio do cliente fora do celular: a fileira
  `.pgrid--rail` mostra só cartões inteiros (`--rail-n`: 3 no tablet, 4 no desktop) e na entrada
  de visitante o contador do quadrado vai para o fim da linha. Conferir em 1180×820 e 1000×800.
- **Conversa de criar no site (`/criar`, 0.286):** a prévia ao lado é o cardápio real em 390px
  (encolhe com `transform: scale`, nunca muda a largura do iframe): mudou o cardápio do cliente,
  a prévia vem junto. Cartão direto na conversa (`.onb-thread`, grade de altura fixa no celular)
  nunca leva `overflow: hidden`/`clip` (vira linha de altura 0 e cobre o fim); quem recorta é o
  filho. A cena da loja (`BuildScene`) e o pino do mapa só com transform; o panda aqui é de
  propósito (quem fala é o Comandou). Topo do site (0.286): selo pequeno, título com o tipo de
  casa rolando (`RollWords.tsx`, só transform, o H1 de verdade fica em `sr-only`) e as vantagens
  numa linha com pontinhos (coluna sem pontos até 620px). **0.288.2 (pedido do David: "mais bonita
  e minimalista"):** pílula com bolinha da marca (sem ícone), título 650, uma frase só, barra de
  criar mais estreita (680px; maior de novo na 0.358.1, 860px) com halo e sombra mais fracos e sem a linha "Ex.:" embaixo, e as
  vantagens com visto cinza numa linha (quebra no celular). As duas palavras do `RollWords` andam
  juntas com a mesma curva (a de saída nunca pode começar devagar: ficavam embaralhadas).

- **Panda só de reserva** (pedido do David, 0.231.3): nas telas do restaurante e do cliente dele,
  onde ia o panda vai a logo do restaurante: `StoreMark` (`design-system/store-mark.tsx`, favicon da
  Loja online, senão a logo, senão o panda) e `EmptyState mascot` já usa ele. O panda segue de
  propósito só onde quem fala é o Comandou: Super Admin, site e preços, contrato, aba Suporte,
  assistente de IA da equipe, Primeiros passos em conversa e o crédito "Pedidos online por Comandou".
  `<Mascot>` novo em tela de restaurante é erro.

## App da equipe nos três aparelhos (redesenho de 30/11, aprovado pelo David)

Desenho em `docs/redesign/` (BRIEF.md, telas/INDICE.md). Vale **só para o app da equipe**
(`AppShell`/`AppFrame`); o cardápio do cliente, o acompanhamento do pedido, o site e os Primeiros
passos ficam como estão.

- **Aparelhos** (`design-system/devices.ts`, `useDevice`): celular até 640 px; tablet de 641 a
  1099 px **ou** tela de toque até 1400 px (o tablet deitado de 1180 px é tablet); notebook o resto.
  Os `@media` de `app-frame.css` e `staff-kit.css` usam as mesmas consultas: mudou uma, mude as duas.
- **Celular:** abas embaixo **Hoje, [aba], Vender, [aba], Menu** (`.cm-tabbar`, 66 px, raio 24).
  Vender é o botão laranja de 52 × 36 no meio (abre a Nova venda por cima de tudo, `sell` do
  `AppFrame`; quem não vende não tem). A aba ativa tem a pílula da marca a 12% só atrás do ícone
  (54 × 30), que corre com a mola rápida (280 ms). Pedidos mostra quantos estão em Análise e Salão
  uma bolinha quando mesa chama/pede conta/manda Pix (`features/shell/nav-counts.ts`). As duas abas do
  meio são da pessoa: **segurar** abre "Trocar aba" (`onTabHold`, guardado em `cm-tabs:<usuário>`).
  A tela `/mais` chama **Menu** (ícone de três traços).
- **Tablet:** trilho de 88 px (`TabletTrail`, `.cm-trail`): logo, Vender (60 × 48 laranja), as
  telas e Menu no pé; item 76 × 62 com o ícone num fundo de 52 × 30 tingido quando ativo. Hoje,
  Pedidos, Salão, Cozinha, Caixa e Cardápio sempre; com altura sobrando entram Entregas, Reservas,
  Estoque e Fiscal (`TRAIL` em ordem de preferência no `AppShell`, `trailFit` em `rail-fit.ts`:
  220 px de moldura + 64 por tela, sem rolar), mostradas na ordem do menu do notebook. O que não
  coube mora no Menu; o "Suas abas · Trocar" do Menu é só do celular (`tabsCard`). Detalhe abre num painel ao
  lado da lista (`SplitView` + `DetailPanel`, linha aberta com contorno laranja de 2 px), sem
  animação de troca; folha só para escolha rápida.
- **Notebook:** o menu lateral de sempre, **sem mudança** (só PDV, Nova venda e Salão mudam).
- **Peças** (`design-system/staff-kit.tsx`): `ListRow` (64 px, ícone em círculo de 40, título,
  apoio, valor `cm-money` que não quebra, botão do próximo passo **com nome**; tocar na linha abre,
  o botão age sem abrir), `RowChip`, `Dock` (até 3 botões presos acima das abas, primário por
  último), `NeedsYou` ("Precisa de você", um botão por linha, "Tudo em dia" vazio), `SplitView` e
  `DetailPanel`. `Sheet` ganhou `subtitle` e `size` (`sm` ~390 px, `lg` até ~720 px).
  **0.290:** `ListRow` ganhou `side` (texto à direita que faz parte da linha, ex.: "dura ~2 dias",
  valor + situação da nota) e `searchId`; `AreaNav` (pílulas das **subtelas de uma área** no
  celular e no tablet, a atual cheia em `--cm-text`, 44/48 px, corre de lado; no notebook as
  subtelas ficam no submenu do menu lateral, então só desenhe fora do notebook com `useDevice()`);
  `.cm-list` + `.cm-list__title` (linhas de uma seção num quadro só, título cinza semibold); e
  `.cm-psplit` (tablet deitado em tela de retaguarda: lista de 420 px e o detalhe num painel preso
  ao lado enquanto a página rola; usado no Estoque e no Fiscal com o detalhe de verdade em modo
  `embedded`). Tela de retaguarda nova no celular/tablet: pílulas da área, uma linha por registro
  (nunca a tabela virando cartões "rótulo: valor"), o que pede ação em `NeedsYou` e, no tablet
  deitado, `cm-psplit`. Abas que trocam o conteúdo sem mudar o endereço: `PillTabs` (0.291).
- **Liga/desliga** (`.switch` + `.switch__track`): mora em `design-system/components.css` desde a
  0.290. Antes ficava no `home.css` do PDV e toda tela aberta direto (Cardápio, Loja online,
  Cozinha, Clientes…) mostrava a caixinha crua. Estilo que mais de uma tela usa vai no design
  system, nunca no CSS de uma página.
- **Topo das telas de dentro no celular** (0.290): `‹ nome da tela` e poucas ações. As barrinhas
  da conexão e a impressora só aparecem com problema (`data-tone='good'`/`data-state='ok'` somem
  até 640 px); tela que não está no menu entra em `pages` de um `FrameItem` (ex.: Novidades em
  `ACCOUNT_PAGES`) para o topo ter o nome.
- **Aviso (toast) no celular:** pílula escura de 44 px, frase curta (até ~36 letras), sai sozinha
  em 2,6 s; entra e sai só com transform. **Faixa sem internet** no celular: 30 px, uma linha
  (`OfflineBanner`, frase curta); a lógica de `lib/offline.ts` não muda.
- **Cores de série dos gráficos:** `--cm-series-1..4` (Pix, Crédito, Débito, Dinheiro, nessa ordem),
  conferidas para daltonismo nos dois temas. Nunca use cor de status como série.

### Transições de app instalado (exceção ao "troca de tela não anima", só no app da equipe)

O David aprovou (30/11) animar a navegação do app da equipe como um app baixado. O cardápio do
cliente segue sem animação de tela porque lá o Safari do iPhone repetia a entrada e piscava
(0.230.1); no app da equipe a tela de trás é só uma foto e nada mexe em opacidade, então o defeito
não volta.

| O quê | Como | Tempo |
|---|---|---|
| Trocar de aba (celular, 0.369) | A tela nova entra do lado da aba tocada e a de antes sai pelo outro (`tabSlide` + `tabSlot` do `AppFrame`; telas abertas pelo Menu contam como a aba do Menu, a última); a pílula corre junto | 260 ms tela (`STACK_TAB_MS`), 280 ms pílula |
| Tela de dentro (Menu › Caixa) | Nova entra da direita (`translateX(100%) → 0`), a de trás recua a `-24%` | 280 ms ida, 200 ms volta, `--cm-spring-smooth` |
| Folha | Sobe de baixo (`translateY(104%) → 0`); só o véu muda a opacidade | 300 / 200 ms |
| Barra da sacola, toast | Entram com transform | 300 ms snappy, sai 200 ms smooth |
| Seletores | Fundo do escolhido desliza (`Segmented`/`useGlider`) | 260 ms snappy |

- Pilha: `design-system/screen-stack.ts` (`useScreenStack`, ligado no `AppFrame` só no celular).
  A URL manda: a tela de trás é uma cópia do DOM tirada em `onBeforeScreenChange`
  (`transition.ts`), um instante antes de o React trocar. Cada tela guarda a rolagem (voltar põe
  onde estava, em todos os tamanhos). Voltar: ‹ no topo, o voltar do Android ou **puxar da borda
  esquerda** (celular; `touch-action: pan-y` no painel da tela de dentro).
- **Só transform, nunca opacity** na tela ou no que cobre a tela; nada passa de 300 ms;
  `will-change` só durante a animação; "reduzir movimento" e navegador de teste trocam na hora. O
  teste `design-system/screen-stack.test.ts` falha se a pilha, o trilho, as abas ou a folha do
  celular usarem opacidade.

## App do entregador (celular)

`driver/DriverShell.tsx` + `features/delivery/DriverPanel.tsx` + `features/delivery/DriverTabs.tsx`, estilos em
`features/delivery/driver-panel.css` (refeito na 0.222, pedido do David). Topo: ícone da loja (favicon,
senão o logo, senão a inicial na cor da marca; nunca o panda), "Olá, nome" + loja e só som e
chat numa pílula (`courier-page__tools`); tema e **Sair da conta** ficam na aba Perfil (Este
aparelho); o Sair só aparece no topo antes do painel abrir (`useDriverPanelMounted`). Abas
embaixo numa barra solta (`dnav__bar`, raio 22, sombra de camada) com a ativa numa pílula
`color-mix` 14% da marca atrás do ícone. Início é painel: ganho de hoje grande, colunas dos 7
dias (`last7` do `my-earnings`, hoje em laranja, resto cinza), Semana/Mês/A receber com linha
fina, entrega em andamento ou "Prontos para pegar", números `dkpis` (um quadro 2 × 2). Corrida
aceita (`run--live`): passos em três barrinhas, relógio, cliente com Ligar/WhatsApp redondos,
endereço que abre a rota, quadro `run__money` (cobrar em âmbar suave, ganho em verde), rota
principal na largura toda e Não consegui (ghost) + Entreguei. Corrida encerrada é sempre a linha
`RideRow` (bolinha, pedido, cliente, hora, valor) dentro de `dlist`; Histórico agrupa por dia
(`dday`). Perfil: avatar `--cm-brand-100`, score no anel `dring`.

## Entregas › Entregadores

`CouriersCard`/`CourierCard` em `pages/deliveries/DeliveriesPage.tsx` (classes `dl-cour*` em
`deliveries.css`; 0.223, refeito na 0.227 a pedido do David): um cartão por entregador em grade
(`minmax(300px)`), avatar cheio na cor do entregador (`--rider`, letra branca), nome inteiro e
celular; linha da situação (pílula com bolinha, `data-state`: na rua laranja, disponível verde,
offline cinza, sem acesso âmbar, desativado cinza com o cartão apagado) + o que está fazendo;
quadro Hoje/Link/Acesso/Cor com linha fina (Cor = bolinhas `COURIER_COLORS`, a escolhida com anel)
e um rodapé cinza com **só três ações** iguais: Copiar link, WhatsApp e Desativar (vermelho). Não
volte com Novo link/Desligar link (pedido do David). Alterar senha (PIN) é um `link-btn` na linha
Acesso, só para quem entra com login. A situação sai de `features/delivery/courier-status.ts`
(`courierState`, testado): disponível = app ou link aberto há até 2 min (`couriers.link_seen_at`/
`app_seen_at`, migração 0109). A cor escolhida (`couriers.color`, 0110) vale em todo `colorOf`
(mapa, Ao vivo e calendário do Acerto).

## Equipe (cartões, computador e celular)

`MemberCard` em `pages/team/TeamPage.tsx` (classes `team-mc*` em `team.css`; celular na 0.228.3 e, a
pedido do David, também no computador desde a 0.234: nada de tabela por linhas). Grade
`minmax(320px)`, mesmo desenho dos cartões de Entregadores: **bolinha cheia na cor da função com
o ícone do serviço em branco** (`RoleAvatar`, `ROLE_ICON`/`ROLE_COLOR` em `features/staff/staff-pay.tsx`,
paleta dos entregadores: garçom laranja `HandPlatter`, cozinha vermelho `ChefHat`, caixa verde
`Wallet`, balcão azul `Store`, entregador azul-petróleo `Bike`, gerente roxo `BriefcaseBusiness`,
administrador âmbar `Crown`), nome e e-mail (ou "Entra só com o PIN"), a linha "**Papel** · o que
faz" (`ROLE_HINTS`), o quadro Papel/Acesso/Visto/Ganhos com linha fina (Novo PIN/Nova senha e
Pagar/Definir ganho em `link-btn` à direita) e o rodapé cinza com **Abrir, Link e Desativar**
(vermelho). Desativado: cartão apagado e só Reativar. Em cima da grade, uma linha discreta com
pessoas ativas, a pagar agora e pago no mês.

**Pagamentos** (`StaffPayPanel`, `SidePanel` xl, `staff-pay.css`): mês com setas, quatro números
numa faixa com linha fina (a pagar agora em laranja de texto), uma linha por pessoa com colunas
fixas (quem, A receber/No mês/Já recebeu, ações de 280px) para os números alinharem; Pagar é
`secondary` (o primário é o da janela de pagar). Entregador: só "Abrir Acerto".

App do garçom (0.340, pedido do David: "tudo bem visível e grande"): **três abas** embaixo no celular e
no tablet em pé (`.wt-tabs`, 76px, ícone 28px, rótulo 15px): **Atender, Pedidos, Perfil**; no tablet
deitado (≥1024px) o menu lateral tem as mesmas três com as subáreas embaixo (Mesas, Comandas, Delivery;
Chat da equipe, Meus ganhos). **Atender** (`waiter/WaiterHome.tsx`) abre com três cartões grandes
(`.wt-hub__card`: um por linha no celular, três altos de 200px com o ícone em cima a partir de 700px)
para Mesas, Comandas e Delivery, cada um com o resumo em bolinhas de estado, e os "Prontos para levar"
embaixo (`ServeList` de `waiter/floor.tsx`; o `ToServeProvider` toca o som em qualquer aba). As
subáreas têm voltar para `/garcom/atender`. **Pedidos** (`WaiterOrders.tsx`) usa a barra do sistema
(`ListToolbar` com `tabsScroll`, dentro de `.wt-lv`, que aumenta abas, campo e pílulas para o dedo),
cartões `.wt-ocard` (`waiter/order-card.tsx`) e o detalhe em folha `WaiterOrderSheet` com a situação
de cada item na cozinha; sem quadros de números (o total vai no resumo da barra). **Perfil**
(`WaiterProfile`) junta quem é, cartões para Chat da equipe (com o número de não lidas; o balão
flutuante do chat não aparece no app do garçom), Meus ganhos (`WaiterEarnings`, `/garcom/perfil/ganhos`:
"Vou receber" grande em `--cm-brand-700`, `PayBreakdown`, números do mês 2×2/4 no tablet) e Desafios, e
a conta em linhas (Tema, Trocar senha, Sair em vermelho). Tamanhos mínimos: cartão de mesa 112px com
nome 19px, linha de comanda 80px, busca 54px/17px, botões de ação 56–60px. Conferir sempre em
iPhone SE (320px, sem rolar de lado), celular, iPad em pé e deitado.

## Nova venda (PDV, F2)

**0.285 (pedido do David):** entre a grade de produtos e os Itens do pedido há uma alça
(`features/orders/sale-split.tsx`, `.nsale__split`): arrastar muda a divisão (variáveis
`--nsale-grid-fr`/`--nsale-items-fr` na `.nsale__main`), os atalhos **Mais produtos** / **Mais itens**
levam ao mínimo/máximo (tocar de novo volta a 1/3) e o tamanho fica no aparelho (`cm-nsale-split`).
Some no celular (≤860px). O 2/3 e 1/3 abaixo é o ponto de partida.

**Cartão do produto desde a 0.383 (pedido do David, print do PedidoJá só como ideia; vale sobre o
texto antigo abaixo que fala da foto em cima e do nome/preço embaixo):** a foto ocupa o cartão
inteiro (`.nsale__photo`, caixa por `padding-top` em `--nsale-tile-ratio`: 80% no notebook, 72% no
notebook baixo, quadrado no tablet e no celular); o preço numa pílula escura no canto de cima à
esquerda (`.nsale__price` em `--cm-photo-pill` + `--cm-on-photo`), os pontos numa pílula clara
embaixo dele (`.nsale__corner`), o número na sacola no canto de cima à direita (`.nsale__count`,
todos os aparelhos, com o contorno da marca no cartão) e o nome **inteiro** numa faixa escura
translúcida embaixo (`.nsale__name` em `--cm-photo-scrim`, cresce para cima). Sem foto: iniciais
grandes no meio (`--nsale-initials`) e o nome sem a faixa, na cor do texto. Sem o `+` do celular.
Não volte com nome e preço embaixo da foto. **Venda pela conversa do WhatsApp:** `Minimizar`
(`.nsale__min`) só aparece com `onMinimize`; a caixinha minimizada é a `SaleMini`
(`sale-mini.css`, camada solta com sombra, z-index acima da conversa em tela cheia, arrasta só com
`transform`). No notebook o Novo pedido e o Fechar conta ficam na linha das abas do WhatsApp
(`.wa-bar`, pedido do David); no tablet e no celular, no topo da conversa (`.wab__deal`).
Desde a 0.383.1 os dois são coloridos e maiores (pedido do David): Novo pedido verde (`--cm-go`/`--cm-on-go`, tokens novos) e Fechar conta `primary` (cor do restaurante). A caixinha vale no app inteiro (`ChatSaleProvider`). Tela do WhatsApp: nada de esqueleto de outro formato nem deslize da conversa no notebook (`wa-cache.ts` + `WaInboxSkeleton`).

`features/orders/NewSaleModal.tsx` + `features/orders/sale-extras.css` (prefixo `nsale`; 0.254.1, pedido do
David): a janela ocupa quase a tela toda (`calc(100vw - 24px)`, só uma margem fina). Na coluna da
esquerda a **grade de produtos fica com 2/3 da altura que sobra e os itens do pedido com 1/3**
(`minmax(0, 2fr) minmax(150px, 1fr)`): as fotos são sempre maiores que a lista de itens. Produto é
um cartão com a foto 4:3 em cima (`.nsale__photo`, 16:10 em notebook baixo) e, embaixo, o nome
**inteiro, sem corte** (15px, semibold, mínimo de duas linhas; quebra quantas precisar e o cartão
cresce, 0.257) e o pé `nsale__meta` com o preço em 17px negrito tabular (sem quebra) e, à direita,
a pílula de pontos `nsale__pts` ("+44 pts", presente, marca a 10%/26%), que desce para baixo do
preço quando não cabe. O pé tem `margin-top: auto`: preços alinhados na fileira. Os pontos vêm do
`/menu` (`points`, `MENU_POINTS` em `catalog/menu-sql.ts`); esgotado em cinza e sem pontos. Nada escrito por cima da foto (nem selo de preço).
A caixa da foto é feita com `height: 0` + `padding-top` em % (75% = 4:3), **nunca `aspect-ratio`**
dentro do cartão flex: no Safari do iPhone/Mac a largura esticada não entrava na conta e a foto
ficava com altura 0 (0.254.2). **Tela baixa** (`min-width: 861px` e `max-height: 820px`, que é o
notebook e também o zoom do navegador, já que tudo é medido em px de CSS): cabeçalho numa linha
sem a frase, busca e categorias lado a lado (áreas `'search cats'`), foto 16:10 e cartões de
160px; o painel da direita é `clamp(300px, 26vw, 400px)`; com zoom alto (≤ 860px de largura) vale
o jeito do celular. Os mínimos das fileiras deixam uma fileira de fotos e a lista visíveis; a
coluna só rola em zoom extremo.
**Itens do pedido (0.254.3, pedido do David: "mais bonito, idente melhor", notebook e tablet):**
cabeçalho `nsale__items-head` (título, "N itens" e subtotal à direita); título, colunas e linhas no
mesmo recuo (`--nsale-pad`, 16px); colunas Qtd | Produto | Unitário | Total | lixeira, com os
valores alinhados à direita. Quantidade é um controle só (`nsale__step`: − número +). Complementos
(`nsale__opts`, separados por " · ") e observação (`nsale__note`, lápis + campo sem borda que ganha
contorno no foco) ficam embaixo do nome: **não volte com a coluna Complementos**. As colunas
seguem a largura da própria lista (`container: nsale-items`), não a da tela: até 700px some o
Unitário e o "2 × R$ X" vai embaixo do total (`nsale__each`, só com quantidade ≠ 1 ou peso); até
480px cada item vira um bloco (nome e lixeira em cima, quantidade e total embaixo, botões de 40px).
Cada célula tem a classe da coluna (`nsale__c-*`): nunca posicione por `nth-child`.

**Sacola do celular com o teclado (0.346.2, pedido do David: "não tem espaço para ver o que está
sendo digitado"):** com `html.cm-kb-open` a `.nsale__bag-sheet` tem a altura da parte visível
(`--cm-vvh`), o topo fica compacto (sem a alça, título menor), o rodapé Total/Lançar
(`.nsale__bag-body .nsale__foot`) some até o teclado fechar e o corpo ganha folga embaixo para o
campo poder subir. Um efeito no `NewSaleModal` (`bagRef`) rola o campo tocado (cliente, telefone,
endereço, observação) até o topo do `.nsale__bag-body` no `focusin` e quando o teclado muda de
tamanho. A lista do `CustomerPicker` dentro da sacola (`.cpick__pop`) fica no fluxo, logo abaixo do
campo (`position: static`), nunca flutuando atrás do teclado. Campo novo na sacola não precisa de
nada: o efeito vale para todo `input`/`textarea` dentro do corpo e sobe junto o `.cm-field` (o nome
do campo fica à vista). O corpo tem `scroll-padding-bottom` para o campo do fim parar acima do
Total/Lançar preso. **0.346.3:** o `dialog.nsale` tem `data-fixed-inside`, e o `repaintDialogs` do
`viewport.ts` redesenha essas janelas com `will-change: opacity`. Com `transform`, a janela virava a
referência da Sacola (position: fixed) no quadro do redesenho, a Sacola subia para fora da tela e o
iPhone guardava esse quadro (sacola cortada, espaço em branco embaixo do Cliente). Janela nova com
peça `position: fixed` dentro leva `data-fixed-inside`. Para conferir, o e2e troca o
`visualViewport.height` por `innerHeight - 300` com o campo focado (o `viewport.ts` lê dali).

## Quadro de pedidos do PDV: modo Completo

`FullOrderCard` em `pages/pdv/PdvPage.tsx` (classes `ocard*` em `app/home.css`; 0.254.6, pedido do
David: "mais bonito e com mais informações, bem identadas"). O Compacto continua o `hcard` (não
mexa nele junto). O Completo é um cartão com partes separadas por linha fina: topo (ícone do tipo,
número + etiquetas, "Delivery · 10:41" ou "Mesa 12 · 10:41", pílula do tempo, vermelha depois de
30 min), quem é (nome + telefone) e endereço com ícone solto numa coluna de 34px (o texto alinha
com o número), itens em grade quantidade | nome (complementos e observação âmbar embaixo) | valor,
até 6 e "+ N itens", observação do pedido num quadro âmbar suave e o rodapé em grade: total e
próximo passo na primeira linha, pagamento (bolinha + "A pagar · Pix") e entrega/troco embaixo. O
botão `ocard__open` cobre o cartão; o que se toca por cima leva `z-index: 1`. Mede a largura da
coluna (`.board__col` é contêiner): até 270px sai o ícone do tipo e o valor de cada item. A
escolha Compacto/Completo fica em `cm.pdv.density`.

## Rodapé do pedido com a conta à vista

`OrderDetailModal` com `inlinePay` (classes `od-foot*` em `app/ops.css`): a partir de 900px de
moldura, os passos do pedido ao lado da barra de ícones (**Entregue na mesa**, Pronto, Despachar…)
ficam **embaixo, em fila e com 48px**, na mesma linha do Fechar e imprimir / Fechar conta (0.347,
pedido do David). Não volte a empilhá-los em pé no meio da faixa.

## Edição do item no garçom

`waiter/ItemEditor.tsx` (regras puras em `waiter/item-editor.ts`, testadas; classes `wt-ie*` em
`waiter.css`; 0.229, pedido do David com prints de outro sistema como ideia). Tocar no produto
abre a janela `Modal` (`className="wt-ie-modal"`, folha alta no celular) com o miolo próprio:
nome e preço (+ descrição) no título, **trilho de atalhos** à esquerda (`wt-ie__jump`: ícone e
nome em até 2 linhas, ativo com contorno laranja, visto verde quando feito, ponto laranja no
obrigatório que falta), seções que rolam com o cabeçalho preso (título semibold, frase cinza,
"Obrigatório" em pílula laranja suave que vira visto verde, contador 2/4) e o rodapé fixo com a
quantidade e o botão principal com o total. Jeito de cada grupo (`groupMode`): escolha única =
bolinha; adicional = + num círculo cinza que vira visto laranja; várias (sabores) = quadradinho;
retirar = "Retirar" em vermelho que vira a pílula "× Retirado" e a linha em vermelho suave.
Faltando escolha obrigatória, o botão diz qual ("Escolha ponto da carne") e leva até ela, sem
ficar cinza. Primeira escolha de um grupo obrigatório de uma opção segue sozinha para a próxima
seção. Item do pedido tocado reabre a mesma tela ("Salvar"); o + do contador do produto repete
direto só quando não há opções.

## Avisos das mesas (0.235)

Mesa chamando o garçom ou mandando o Pix da conta: `TableServiceAlerts` (`features/salon/TableCalls.tsx`,
`table-calls.css`) é uma **faixa no topo** do conteúdo (banners do `AppShell` e do app do garçom),
nunca um aviso flutuante por cima dos botões. Uma linha por aviso: bolinha com o ícone (sino
balançando para o chamado), "Mesa X está chamando o garçom · há N min" e um botão `secondary`
(Atender / Conferir). Chamado em âmbar suave, Pix em verde suave. Conferir abre a janela com o
comprovante grande à esquerda e, à direita, o que ele cobre, o saldo de agora, o caixa e
Aprovar (primário) / Recusar com motivo. No cardápio da mesa, a aba Garçom tem dois cartões
grandes (bolinha da cor da loja com o ícone, título e uma linha), no jeito do resto do cardápio.
A aba **Minha mesa** não tem parágrafo de explicação (pedido do David, 0.243.1): embaixo dos
pedidos vêm os atalhos `tw-go` (Fechar a conta e, sem conta aberta, Entrar na conta; bolinha com o
ícone, título e uma linha curta, seta), com movimento só de `transform` (a conta sobe da bolinha,
o boneco acena).

Comprovante esperando (0.238) também marca a própria mesa: no Salão a mesa fica verde com o selo **Pix** no lugar do tempo; no PDV o cartão ganha contorno verde, bolinha verde e a linha "Pix para conferir". Dentro da mesa, o quadro verde suave `.tpix` fica no alto (antes dos pedidos) com a miniatura do comprovante, Recusar (ghost) e Conferir e aprovar (secondary); o primário é o Conferir Pix do rodapé.

## QR Code das mesas (0.237)

Cartão impresso para o cliente (`features/table-qr/`, pedido do David: "mais bonito, com algum
desenho"). É **exceção** à regra "sem enfeites": vai para a mesa, não para a tela de trabalho.
Desenho do código puro em `qr-art.ts` (bolinhas, olhos arredondados, logo no meio com correção
H, buraco ≤ 6% da área e margem de 4 módulos; o teste `qr-art.test.ts` lê a grade com o jsQR).
Cartão em `em` (`table-qr-css.ts`, o mesmo CSS na prévia e na folha do `printDocument`), cores
de `cardColors` (código no `--cm-brand-700` da marca, sempre ≥ 4,5:1 sobre o branco). Estilos
Moderno (desenhos de comida lucide a 16%), Colorido (cartão na cor da casa, código num quadro
branco) e Clássico (preto, quadrado, sem desenho). Mudou o cartão? Confira que ainda lê
(desenho de fundo nunca entra no quadro branco do código).

## Modais e formulários

- **Uma rolagem só (0.285):** a janela é uma coluna (cabeçalho e rodapé fixos, `.cm-modal__body` com
  `flex: 1; min-height: 0`), então o rodapé nunca é cortado com zoom ou tela baixa. Nada dentro do
  corpo tem caixa própria rolando (a lista de mesas da Nova reserva perdeu o `max-height`); o que
  ainda rolar por dentro passa a rolagem para a janela no fim (`overscroll-behavior: auto`).
- **Menu lateral que cabe (0.285):** com um grupo aberto, `rail-fit.ts` aperta as linhas
  (`data-fit="1"|"2"` na `.cm-rail`) só quando os tópicos não cabem na altura.

- Janela abre **perto de quem abriu** (`liquid.ts`): no computador e no tablet sai de dentro do botão e fica ao lado dele (botão à direita, janela à direita; embaixo se couber) e volta para ele ao fechar; no celular a folha cresce do botão. Use sempre `Modal`/`Sheet`/`useLiquidDialog`: não posicione janela na mão nem com `margin: auto` fixo.
- Campos soltos no corpo do `Modal` ou dentro de `<div className="cm-form">` seguem o padrão sozinhos: **rótulo em cima do campo**; no notebook (≥901px, mouse) o modal abre **mais largo** e os campos se distribuem em até **3 colunas**. Em notebook largo (≥1100px, mouse) as janelas `lg`/`xl` abrem bem mais largas (1120/1360px) e os formulários vão a **4 colunas**: o David quer janela **deitada**, sem rolar a não ser que precise. Blocos que cabem lado a lado (ex.: PIS/COFINS e Outros no padrão fiscal, `.fi-pair`) ficam lado a lado.
- Agrupe por assunto com `<h3 className="cm-form__section">`. Campo longo (observação, endereço) ocupa a linha toda com `wrapClass="cm-form__wide"` ou `<textarea>`.
- **Campo de valor** (dinheiro): `inputMode="decimal"` e valor no formato `0,00`. Não precisa de máscara: `installDecimalEntry` (`design-system/decimal-entry.ts`, ligado no `main.tsx`) põe o cursor antes da vírgula ao entrar (digitar 3 em 0,00 dá 3,00) e a vírgula pula para os centavos. Campo que não é dinheiro nem número com vírgula não usa `inputMode="decimal"`.
- **Formulário de tela** (fora de janela, ex.: Loja online › Funcionamento): um cartão por
  assunto, campos compactos em `cm-form` e, em cartão largo, grade de 6 colunas por container
  query (`os-form6` + `os-span2/3` em `online-store.css`); liga/desliga com `os-toggle`, nunca caixinha solta;
  na Funcionamento (0.236.1, pedido do David) o liga/desliga vem **antes** do nome
  (`os-toggles--lead` ou `os-toggle--lead`), com uma frase curta embaixo, agrupado por assunto em
  `os-flags` > `os-flags__grid` (`os-flags__group` + `os-flags__title`; dois grupos lado a lado
  quando o cartão passa de 640px). `.cm-field` já alinha no topo: o vizinho
  com dica longa não estica o campo. Linha de "adicionar" (`inline-add`): campo de texto até
  320px e número com `inline-add__num` (120px).
- Liga/desliga e linhas de texto + controle: `cm-form__row`. Bloco solto que deve ocupar a linha toda: `cm-form__block`.
- Use `TextField`, `SelectField`, `CheckField`; não monte `<label>` na mão.
- **Sem aviso flutuante (toast) quando a janela continua aberta** e já mostra o resultado: o
  aviso sai no canto de baixo à direita, bem em cima dos botões do rodapé da `SidePanel`/`Modal`
  (no notebook cobria Imprimir e Concluir do Fechar conta, pedido do David, 0.233.2). Mostre o
  resultado dentro da própria janela (`Alert` no corpo, linha de situação no rodapé). Toast só
  quando a janela fecha ou a ação é de tela.
- **Campo de data:** sempre `TextField type="date"` (ou `DateInput`); data e hora,
  `type="datetime-local"` (vira `DateTimeInput`: calendário + hora). Nunca `<input type="date">`
  solto: o teste `date-picker.test.tsx` acusa. O calendário (`design-system/date-picker.tsx`) abre
  embaixo do campo no computador (camada `popover`, mora dentro da janela aberta) e numa folha no
  celular: 6 semanas a partir do domingo, título do mês clicável (escolhe mês/ano), hoje com
  pontinho, Hoje e Limpar no rodapé. Período De/Até: passe `rangeWith` com a outra ponta.
- **Cadastro longo vira tela própria com passos**, não janela (janela fecha num clique fora e
  perde tudo). Modelo: Super Admin › Restaurantes › Novo (`NewTenantPage`, classes
  `adm-wizard*`): passos à esquerda no computador (em cima, só números, no celular), um passo
  por vez com Voltar/Continuar, último passo "Conferir e criar" com Alterar em cada linha,
  rascunho em `sessionStorage` (nunca a senha) e uma tela final dizendo o que aconteceu.
- Troca de tema: fade de cores (`switchTheme`), nunca captura de tela nem onda em tela cheia.
- **Tela que salva sozinha** (modelo: editor de cardápio, `pages/menu/MenuEditor.tsx`): sem
  botão Salvar; grava ~0,8 s depois da última mudança e na hora ao sair do campo (`onBlur`), uma
  gravação por vez (mudança no meio entra na seguinte), grava o que falta ao sair da tela e avisa
  no `beforeunload`. O retorno é o `SaveNote` (`design-system/save-note.tsx`), cartão pequeno
  embaixo no meio (acima das abas do celular): "Salvando…", "Salvo" + o que mudou em frases curtas
  (muitos itens viram contagem; `pages/menu/menu-changes.ts`), "Não salvo: corrija" com o campo e
  "Não foi salvo" com Tentar de novo. Campo inválido não grava. Cadastro novo (criar) continua
  com botão.
- **Cadastro longo com Salvar no topo** (modelo: item do cardápio, `pages/menu/ItemEditor.tsx`,
  0.347, pedido do David: "o Salvar fica lá no topo sem conseguirmos ver"): mexeu em algo, aparece a
  barra `mn-savebar` presa embaixo à direita ("Alterações não salvas", "Confira os campos em vermelho" quando há erro, nunca o texto do erro de novo: duplicava o aviso do campo e quebrou o e2e na 0.347, e o Salvar),
  que some ao salvar. "Mudou" = retrato do formulário diferente do carregado/salvo (`base` ×
  `snapshot`); item novo sempre mostra. No celular (≤640px) ela não aparece: lá a trilha com o
  Salvar já gruda no topo.

## Telas de entrada (AuthShell)

**0.347 (pedido do David, com o print de outro sistema só como ideia de layout; nada de marca, cor
ou texto de lá):** no computador (`min-width: 1100px`, `pointer: fine`) a tela divide em duas.
- **Esquerda (0.374.1, David: "do lado esquerdo fique apenas o campo de login e senha"):** no
  computador só os campos, no meio da coluna. Entrada com `fieldsOnly` no `AuthShell` (login do
  restaurante, apps de PIN, Super Admin) esconde o título (fica para o leitor de tela); a logo e o
  nome vão para o painel. Telas com passos (Esqueci a senha) seguem com o título visível. Campos
  **em linha com ícone**: `EmailLine`, `PasswordLine` e `LineField` de `AuthShell.tsx`, sem caixa,
  só a linha embaixo, com o rótulo de verdade escondido para o leitor de tela (o e2e acha por
  `getByLabel('E-mail')`/`'Senha'`). "Esqueci minha senha" fica no meio, na cor da loja, e o botão
  principal ocupa a largura. No tablet e no celular a logo e o nome continuam em cima dos campos.
- **Sem rolagem no computador (0.374.1):** `.login` e cada metade têm a altura da janela
  (`100dvh`, `overflow: hidden`); se a esquerda não couber, só ela rola por dentro. A cena dos
  cozinheiros é `flex: 1` embaixo da marca e encolhe com a janela. O `scrollbar-gutter` do
  `base.css` sai nessa tela (`html:has(.login__aside)`), senão sobra uma faixa branca à direita.
  Peça nova no painel não pode passar da janela (confira em 1280x600, 1366x768 e 1536x703).
- **Direita (0.355, pedido do David: "deixe mais animado... pessoas de desenho animado"):** o
  painel `login__aside` é a parede de uma cozinha na cor da loja (`--k-wall` = `--cm-brand-600`; no
  escuro, misturada com `#1b2230`). No alto, **a logo e o nome do restaurante** (`.login-wallbrand`,
  0.374.1: a frase "Seu restaurante num lugar só" e o "Instalar o app" saíram a pedido do David):
  logo de 76 px com aro branco e o nome em branco ao lado, em até duas linhas, letra pelo tamanho
  do nome (`nameSize`: 40, 32 ou 26 px); nos apps de PIN, a área numa pílula embaixo (`sub`, ex.
  "Salão"); no Super Admin o logo do Comandou em branco. Embaixo, `LoginChefs.tsx` (+ `login-chefs.css`, prefixo `ck-`/`chef`): três
  cozinheiros em SVG espiando por cima do balcão, **Bia** (cachos, sardas, presilha), **Léo** (no
  meio, apoia o rosto na mão e dá uma piscadinha) e **Seu Zé** (touca alta, bigode e sobrancelhas
  grisalhas), com azulejos, duas luminárias que balançam, placa de neon de touca, planta, caneca e
  o sino do balcão. Lenço, punho, caneca, bolso e neon saem de `--k-brand` (`--cm-brand-500`), nunca
  de cor fixa; pele, cabelo e o branco do dólmã são fixos. **Desenho animado de verdade (0.356,
  pedido do David: "não que você construa os componentes ou jogue as coisas por cima"):** cada
  cozinheiro é um boneco com esqueleto, movido por física e não por CSS. Três arquivos:
  `chef-rig.ts` (puro, testado: `Spring` com sobra, braço de dois ossos `reach` do ombro ao punho
  com o cotovelo dobrando para o lado pedido, formas que mudam `mouthShape`/`lidPath`/`browPath`,
  poses `poseFor` e o `ChefSim`, que anda o tempo de um cozinheiro), `chef-engine.ts` (eventos da
  tela → `ChefSim` → atributos do SVG a cada `requestAnimationFrame`, escrevendo só o que mudou e a
  30 quadros com tudo calmo) e `LoginChefs.tsx` (só o desenho, cada peça com `data-part`). Contorno
  de desenho em tudo (`.ck-o`, `--ck-ink`, tinta escura puxada para a cor da loja); braço = traço
  escuro largo + manga branca por cima (`ck-arm-ink`/`ck-arm`), punho na cor da loja, mão com o
  punho em (0, 0) e quatro dedos que abrem (`data-f`, `FINGERS`). **Princípios usados (não tire):**
  preparo antes do gesto (as mãos descem antes de subir para os olhos), sobra de movimento (molas
  com pouco amortecimento), estica e amassa na cabeça em volta do pescoço (`headTransform`),
  movimento secundário (chapéu, cachos e bigode atrasam pela velocidade da cabeça), ação
  sobreposta (`delay` de cada um: Léo, Bia, Seu Zé) e a virada desenhada (olhos, nariz e boca
  deslizam 9, cabelo 5, chapéu 5 junto com o cabelo, orelhas ao contrário; 0.374.1: com o chapéu
  andando menos, a borda da cabeça aparecia embaixo da faixa, por isso há também o `Scalp`, um topo
  de cabeça na cor do cabelo que anda com ele). **Poses** (`moodOf`, também no
  `data-mood` do `<svg>`): `watch` (campo de texto: pupilas e rosto seguem o cursor do campo,
  "opa!" com estica e piscada ao entrar, e a cada tecla acenam e mexem a boca), `hide` (senha ou
  PIN: tampam os olhos como o macaquinho, cotovelos para fora, risadinha e mãos tremendo a cada
  tecla), `peek` (senha à mostra: Léo e Bia abrem os dedos e espiam com um olho, Seu Zé abaixa uma
  mão), `oops` (susto com pulo, olhos arregalados, cabeça que balança "não", gota de suor e depois
  tristes olhando para baixo) e `idle` (respiram, piscam, olham em volta e um para o outro, seguem
  o mouse; Léo apoia o rosto na mão, Bia inclina a cabeça, Seu Zé mexe o bigode). Entrar toca o
  sino (`data-ring`) e eles dão um pulinho sorrindo. Tudo vem de eventos da tela inteira (foco,
  digitação, clique, envio e um `MutationObserver`): tela de entrada nova não avisa nada. Ordem
  das camadas: cada cozinheiro (corpo, cabeça, braços) e depois o balcão por cima de todos (as mãos
  "apoiam" atrás do tampo; o Léo é desenhado por último, na frente). O cenário (luminárias, neon,
  vapor, planta, sino) segue em CSS, só `transform` e `opacity` (o teste lê os `@keyframes`), com o
  `transform` do atributo num `<g>` de fora e a classe animada num `<g>` de dentro. **Movimento
  reduzido:** sem laço nenhum (nem respirar nem piscar); cada evento desenha a pose nova de uma vez.
  Testes em `LoginChefs.test.tsx` (mola, braço, boca, mãos que sobem com preparo e voltam,
  movimento reduzido e a tela).
- **Mais detalhes (0.373.1, pedido do David: "coloque mais detalhes neles e também no cenário"):**
  íris colorida (`--iris` por cozinheiro) com a pupila menor, traço mais grosso em cima do olho,
  brilho e sombra da touca no rosto (recorte `ck-face`), touca com dobras, costura e vivo na cor da
  loja, botões com brilho, vivo na aba do dólmã, lenço com dobras, óculos no Seu Zé, canetas no
  bolso. Cenário: azulejo com rejunte e brilho (`ck-tile`), faixas decoradas (`ck-border`), sombra
  suave de cada um na parede, luz das luminárias na parede, quadro do dia de giz (`Board`),
  prateleira com potes (`Shelf`), espeto de comandas (`Spike`), saleiros (`Shakers`) e balcão de
  pedra (`ck-marble`) com portas. Peça nova estática não leva `data-part` (o motor pega o primeiro
  que achar com o nome).
- **Escuro = só a parede muda (0.373.1, David):** o painel usa `--k-brand: var(--cm-brand-pure)`,
  a cor da loja sem o ajuste do tema escuro (`tokens.css` e `brandTokens`, só no claro); no escuro
  muda só `--k-wall`. Não ponha regra de tema escuro nas peças dos cozinheiros nem no balcão.
- **Campos maiores e com efeito (0.373.1; 0.374.1 com o efeito que o David mandou):** `login-line`
  com `--line-h` (58 px, 64 no computador), letra de 17/18 px, ícone de 22 px. O nome do campo
  fica dentro dele (`LineField float` → `.login-float`, uma letra por `<span>` com
  `transitionDelay` de até 50 ms cada) e, no foco ou com algo escrito, **sobe letra por letra em
  onda** (`cubic-bezier(0.68, -0.55, 0.265, 1.55)`, 300 ms; passa um pouco do ponto e volta), na
  cor da loja enquanto tem o foco. O campo precisa de `placeholder=" "` (o CSS lê
  `:placeholder-shown`). A linha abre do meio na cor da loja e o ícone dá um pulinho. Parado com
  movimento reduzido. Esse é o único lugar com essa mola que passa do ponto (pedido do David).
- **Tema escuro do login (0.355):** o preenchimento automático do navegador não pinta mais o campo
  de azul (`:-webkit-autofill` com a sombra interna na cor da tela e o texto do app) e o Entrar
  desligado fica cinza (`--cm-surface-sunken`), nunca o laranja apagado (virava marrom).
- **Tablet e celular:** só a coluna dos campos (o painel some). No celular baixo (≤700px de altura)
  a logo vai ao lado do nome e o título encosta, para o teclado do PIN caber sem rolar (o e2e
  `staff-pin.spec.ts` confere no iPhone SE). Os tamanhos do PIN no tablet seguem como estão.

Os pontinhos do painel (`LoginBackdrop` e `Particles`) saíram na 0.355, com o celular desenhado.

## Site público (comandou.com) e páginas do site

O site (`apps/web/src/site`) vende o sistema, então tem mais movimento que as telas de trabalho. As
regras acima continuam valendo (tokens, laranja só no principal, nada passa de 300 ms) com estas
exceções, só no site:

- **Sempre claro.** Sem botão de tema: `applyTheme('light')` roda ao carregar `SiteApp.tsx` (sem
  gravar escolha, para não mudar o app do restaurante). Página nova do site faz o mesmo.
- **Landing da 0.367 (manda sobre os itens abaixo onde eles diferem).** Pedido do David
  ("redesenhe ela deixando bem mais bonita… elementos diferentes e bonitos", depois "um componente
  do React Bits ou do Uiverse por parte"), aprovada num mockup no canvas antes do código. Peças em
  `site/LandingParts.tsx`, estilos no bloco "landing 0.367" de `landing.css`, um efeito por seção,
  todos em CSS, sem biblioteca. Exceções aprovadas, só na landing: destaque dos títulos em
  **Instrument Serif itálico** (`Accent`/`.st-accent`, cinza `--cm-gray-500` ou laranja
  `--cm-brand-600`; fonte `@fontsource/instrument-serif`, só latim itálico; o resto é Inter);
  sem vitrine embaixo da barra desde a 0.378.1 (pedido do David: saíram o notebook com os avisos
  flutuando e os três vistos "Teste grátis, sem cartão"… ; não traga de volta sem pedido); o "Testar grátis" do menu com um **brilho que passa** (`st-sweep`,
  só transform); **faixa de logos que passa sozinha** (`st-loop`: logos de 52 px sempre coloridos, nunca para, nem com o mouse nem com "reduzir movimento", pedido do David na 0.379.0); título dos Recursos centralizado em duas linhas (`Head center stack`), sem a frase de apoio;
  **quadrados de cor clarinha** nos Recursos (0.374, pedido do David: "cards com um quadrado de
  cores bem clarinhas de fundo… cada um falando uma coisa"; `Squares`, `.st-sq`, tons pelo
  `data-tone` com `color-mix` dos tokens no branco, ícone solto na cor forte, sem foto, sem sombra
  e sem subir no hover; os números 1 login, 6 apps, 3 telas e Offline entram na diagonal).
  **Mosaico desde a 0.384** (pedido do David: "ícones maiores, não todos do mesmo tamanho, efeitos
  mais elaborados"): `SQUARE_SIZE` (PDV `big` 2 × 2, cardápio `tall` 1 × 2, login/apps/IA `wide`
  2 × 1) com `grid-auto-flow: dense`; o "E mais" fecha a linha pela soma das casas (`AREA4`/`AREA3`).
  Tablet: o PDV vira largo; celular: grande, largos e o cardápio na linha toda, pequenos em pares
  (`data-solo` no que sobrar). Ícone de 46–60 px (80 no grande) que gira no hover; desenho vivo
  por quadrado maior em `squareArt` (cupom, QR lido, logos boiando, conversa digitando, equipe do
  login), laços só com a grade na tela (`data-play`) e na lista do "reduzir movimento";
  sem o painel final laranja desde a 0.378.1 (pedido do David); pontinhos atrás do título (`radial-gradient` bem
  leve com máscara). Em laço, só transform (e `border-color`): o teste
  `LandingParts.test.tsx` confere os `@keyframes`. Seletor das Telas, sanfona e botões seguem até
  300 ms; só as vitrines (odômetro, entrada dos quadrados, troca dos posts, fila) passam disso. **Sem preço na landing**
  (pedido do David): fica só na `/precos`. Abaixo de 1280px o "Ver o sistema" sai do menu de cima
  (fica na folha e no rodapé). Fora da landing desde a 0.374 (pedido do David): selo da IA no
  topo, frase de apoio embaixo do título e a seção das telas de cada aparelho. No celular, o `MobileCta` preso embaixo aparece quando a barra de
  criar sai da tela e o "Testar grátis" do menu some enquanto isso (`:has`). Não use a classe
  `st-phone` (o e2e confere que não existe; a vitrine não tem mais celular).
- **Menu solto.** `.st-nav` é uma pílula flutuante (sticky, afastada do topo e das laterais),
  compacta e com sombra depois de rolar (`is-scrolled`); abaixo de 1080 px vira o botão de menu com
  a folha `.st-nav__sheet`. É o único lugar do site com fundo translúcido.
- **Minimalista e com 3D (0.245, pedido do dono: "muito mais profissional, minimalista, com
  elementos 3D")**: muito espaço, linha fina no lugar de cartão (módulos numa grade de linhas
  `st-mods`, perguntas com linha fina), título
  grande e escuro com a segunda parte em cinza (`.st-h1__soft`, `--cm-gray-400`) e laranja só no
  botão principal e no passo 1. O 3D tem um lugar só: a **moldura das telas do sistema**, que
  chega deitada (`rotateX` pelo `--p`); o palco do topo com o celular saiu na 0.285.2.
  **A moldura com o sistema de exemplo (Tour, `/experimente` num iframe) saiu na 0.357** (pedido do
  David: "o cliente vai entrar literalmente no Fumaça"): o botão **Ver o sistema** do menu
  (`.st-nav__see`, secundário com o ícone `Monitor`, também na folha do celular e no rodapé) leva a
  `demoSystemUrl` (`<fumaca>/visitar`), que entra na Fumaça de verdade como visitante. Dentro do
  app, a faixa `.visitor-banner` (fundo `--cm-brand-50`, link "Criar o meu restaurante grátis")
  avisa que é o sistema de exemplo. Não volte com prévia em iframe nem "Demonstração" no menu.
  O **Prato em 3D** saiu na 0.272 junto com o 3D dos itens do cardápio. Nada de three.js
  nem biblioteca nova para 3D.
- **Topo no meio, barra de criar no centro (0.285.2, pedido do dono: "tirar completamente o
  celular... deixar no centro a barra de envio... efeitos bem bonitos, ela será o centro do início
  do site")**: título, frase, a barra (`Builder.tsx`) e os três vistos, tudo centralizado; nada ao
  lado da barra (a vitrine da 0.367 fica embaixo dela, não ao lado). **Exceção pedida ao "sem gradiente e
  sem brilho", só nessa barra** (não leve para outro cartão). **Aurora (0.358.1, pedido do David:
  "melhor e maior junto com o texto, um efeito diferente, e não esqueça do mobile"):** a barra tem
  860px (largura toda no celular), campo de 19–23px (18px no celular, nunca abaixo de 16px por
  causa do zoom do iPhone; mínimo 112px de altura, 124px no celular), botão de 56px e clipe de
  52px. O contorno de 2px é a moldura (`.st-build__frame`, `overflow: hidden`) recortando um
  quadrado com `conic-gradient` nos tons `--cm-brand-100..600` que gira (`.st-build__beam::before`,
  keyframes `st-aurora`, só `transform: rotate`; o navegador gira a imagem pronta, nada de ângulo
  registrado redesenhando a cada quadro). **Sem brilho desfocado em volta** desde a 0.364 (pedido do
  David: "retire o efeito em volta da barra"; o `.st-build__halo` e o pulso por tecla saíram, o teste
  confere): não volte a pôr luz desfocada em volta. Arquivo arrastado para a aba pode ser solto em
  qualquer lugar (`usePageDrop` do `Builder.tsx`, aviso `.st-page-drop` na tela toda em portal no
  `body`; entra na barra e o foco volta ao campo). No computador (mouse), uma luz segue o ponteiro pelo contorno
  (`.st-build__spot`) e um clarão de 7% por dentro (`.st-build__in::before`), acesos com o mouse a
  até 120px da barra (`data-near` e `--mx`/`--my` do `useLightFollow`, uma vez por quadro). O panda
  (`LivePanda`) espia por trás, com a moldura cobrindo o resto dele (`.st-build__peek`; dorme com o
  cadastro fechado, fica feliz com anexo). Com foco, com algo para mandar (`data-ready`) ou
  arrastando arquivo (`data-drag`): o contorno inteiro esquenta (`--st-ring`, cor registrada com
  transição), a aurora e o brilho acendem, o panda sobe um pouco e um brilho passa pelo botão de
  tempos em tempos (`.st-build__go::after`, a estrelinha pisca). Fora da tela tudo pausa
  (`data-off`, posto por `IntersectionObserver`); com "reduzir movimento", parado e sem pulso.
  Nada em laço mexe em opacidade (o teste `site/Builder.test.tsx` confere os `@keyframes`, o
  "reduzir movimento", a pausa, o tamanho e o pulso só de transform).
- **Efeitos que entraram na 0.253** (pedido do dono: "veja os efeitos do React Bits e do Uiverse,
  minimalista e mais legal"), cada um num lugar só: **Shuffle** do React Bits nos títulos
  (`Shuffle.tsx`, sem GSAP; toca ao chegar e de novo com o mouse em cima; o título do topo troca a
  primeira linha com `ShuffleWords`; o texto de verdade fica num `cm-sr-only` e o desenho é
  `aria-hidden`; use sempre dentro do título: `<h2><Shuffle text="…" /></h2>`), **número que rola**
  (vendas do dia e preço, `RollingValue`/`RollIn` de `fx.tsx`), **luz nas linhas da grade** dos
  módulos (só as linhas acendem, nunca o cartão), **leque de fotos** no convite da lanchonete,
  **exemplos que se escrevem** no campo do site vazio e a **pílula que desliza** em Site/Maps/
  Descrever. Continuam fora: faíscas no clique, botão que segue o mouse, holofote no cartão
  inteiro, borda com luz (exceções: a barra de criar do topo, 0.285.2, e só o contorno dos
  quadros do bento, 0.367), frase que acende palavra por palavra. A faixa que passa sozinha voltou
  na 0.367, só para os logos dos aplicativos. Desde a 0.367 o Shuffle só fica na `/precos`.
- **Efeitos da 0.348** (pedido do dono, React Bits, cada um num lugar só): **frase do topo grande e firme** (0.348.2, pedido do dono: "maior… muito apagado… criativo e minimalista"; o GradientText com brilho da 0.348.0 e a cor andando da 0.348.1 saíram: `HeroTitle` de `fx.tsx`, em duas linhas, `clamp(2.6rem, 10.5vw, 6.5rem)`, peso 700, `--cm-gray-900`; cada letra sobe de dentro de uma máscara (`st-ht-rise`, só transform, uma vez), "minutos." na cor da marca com um traço à mão que se desenha embaixo (`pathLength={1}` + `stroke-dashoffset`; **nunca** junte com `vector-effect: non-scaling-stroke`, o traço para no meio) e um pontinho "ao vivo" depois de "no ar" com o anel que cresce e some por `border-color`; texto para o leitor de tela em `.cm-sr-only`, o desenho `aria-hidden`; com "reduzir movimento", tudo parado já no fim), **JellyRadio** nos botões do menu de cima (`JellyRadio.tsx`, sem a biblioteca
  `motion`: molas próprias com a mesma conta, só transform; Início, Recursos, Aplicativos, Preço e
  Perguntas; o escolhido acompanha a seção na tela e fica parado enquanto a rolagem do toque passa
  pelas outras; **Preço abre a página `/precos`** desde a 0.357, sem seção de preço na landing) e
  **PixelCard** (`PixelCard.tsx`, pixels laranja num canvas, `fade` para o preço ficar legível),
  que desde a 0.357 mora no cartão da página `/precos`. Na 0.348 o topo ficou só com a frase e a barra; na 0.367 voltaram o selo, a frase
  de apoio, os três vistos e a vitrine embaixo (os vistos e a vitrine saíram de novo na 0.378.1); o `h1` continua com "Seu restaurante no ar…" (o e2e
  lê). Cores do canvas aceitam `var(--cm-*)` (lidas na hora); nunca escreva hex nesses usos.
- **Sem fundo escuro no site**: o estúdio escuro do Prato em 3D saiu na 0.272; o site segue
  claro, sem tema escuro.
- **Criar o restaurante** (0.282): página `/criar` em conversa (`site/create/`, prefixo `stc-`,
  com os balões e botões de `onboarding.css`), cardápio de verdade ao lado num celular (no celular,
  botão "Ver minha loja" em tela cheia). O e2e `site.spec.ts` lê "Nome do restaurante", "Preço de
  <item>", "Está certo, continuar", "Depois", "Seu nome", "E-mail", "CNPJ ou CPF", "Criar meu
  restaurante", "está no ar!", `.st-phone`, `.st-build__go`, `.stc-menu`, `.stc-phone__screen`,
  `.st-cred` e `.st-cred__pass`: não troque sem mudar o teste.
  **Celular (0.283, pedido do David):** até 960px a página é um aplicativo preso à tela
  (`.stc` fixo, só `.stc-thread` rola, `.stc-reply` colado embaixo; `html.stc-open` trava a página
  de trás) e com o teclado aberto ela ocupa só a parte visível (`--cm-vvh`/`--cm-vvtop`; `.stc`
  está no `CHAT` de `viewport.ts`). Campo com letra menor que 16px no toque faz o iPhone dar zoom
  e a caixa sair pelos lados: em `.stc` todo campo é 16px no `pointer: coarse`. O campo da
  conversa não abre o teclado sozinho no toque (cobria as primeiras mensagens).
- **Prévia de anexo (0.350.2):** arquivo anexado aparece como miniatura (`AttachmentThumb`, `.fpv-att`: quadradinho de 38px com a foto, a 1ª página do PDF ou o ícone cinza do documento, nome e "Tipo · EXT" embaixo, X redondo para tirar); tocar abre o `FilePreviewModal` (`Modal size="lg"`: foto inteira até 70vh, páginas do PDF até 560px no meio, texto do documento num bloco `pre` com fundo `--cm-surface-sunken`). Nunca volte à pílula só com o nome. Anexo novo em outra tela usa as mesmas peças.
- **Cancelar na criação (0.349):** botão `ghost` pequeno no topo da conversa (`.stc-cancel`), só depois de começar; a janela de confirmar tem "Continuar criando" (secundário) e "Apagar tudo"/"Excluir tudo" (`danger`). O QR do WhatsApp entra como cartão na própria conversa (`.stc-wacard`), não no fim.
- **Lanchonete de demonstração** (`/demo`, `DemoStore.tsx`, `demo.css` com prefixo `dm-`): o
  cardápio no jeito do cardápio de verdade e, ao lado (no celular, aba Cozinha), o painel da
  cozinha. Pedido da pessoa com contorno laranja e anel que pisca só a opacidade; nada de escala
  infinita em botão que se aperta.
- **Rolagem** (`site/motion.ts` + `site/landing.css`): Lenis no computador (no toque, a rolagem
  do aparelho) e um laço por quadro que escreve `--p` nos elementos; o CSS só usa transform e
  opacity e, sem a variável, cai no estado final parado. Cena nova: `useScrollProgress(modo)` e
  uma regra em `landing.css`. Título de seção com `SectionHead` (título + uma frase opcional,
  `center` para centralizar), **sem número nem rótulo em cima** (eyebrow que a skill
  `impeccable` proíbe).
- **Landing enxuta (0.357, pedido do David: "bem animado mas ao mesmo tempo minimalista")**: topo,
  faixa dos aplicativos, Recursos (`#modulos`), Aplicativos (`#aplicativos`), Perguntas e rodapé.
  **Saíram** (não volte): a prévia do sistema (Tour), "No ar em três passos", a seção de preço e o
  painel final "Vamos colocar o seu no ar". **Testar grátis** (menu, folha) não abre janela: rola
  ao topo e chama a barra (`askCompose()` → `data-call` no `.st-build`: a moldura dá um
  chacoalhão `st-call`, o contorno acende e o cursor vai para o campo). De fora do site
  (página `/precos`) o link é `/#comecar` (`COMPOSE_HASH` de `site/host.ts`), que faz o mesmo ao
  abrir. Barra vazia: Enter não manda nada e o botão fica `aria-disabled` (clicar só chama a
  atenção).
- **Recursos (`.st-mods`, 0.357):** quadros de linha fina em 3 colunas (2 até 1079px, 1 até
  620px) com o ícone num círculo de 52px; **cada ícone tem o seu movimento** (`MOVES` do
  `SiteApp.tsx` → `data-move`, keyframes `st-m-*` em `landing.css`: o PDV toca, a cozinha mexe a
  panela, o caixa solta moedas, a impressora imprime, o entregador anda, o gráfico cresce…), que
  roda no hover e, enquanto a grade está na tela, num quadro sorteado a cada 1,1 s (`data-play`,
  `useWhileVisible`). Ícone novo ganha um movimento próprio (só transform), nunca o mesmo pulo
  para todos.
- **Aplicativos (0.357):** a faixa "Recebe os pedidos de" logo abaixo do topo continua com os
  nomes em texto; na seção `#aplicativos` entram os **logos oficiais** (`AppLogo` de
  `features/channels`, exceção só aqui) flutuando (`st-float`; 3×2 no celular) e o painel
  "Pedidos" com a fila ao vivo: um pedido de exemplo (`APP_ORDERS` de `site-data.ts`, com o logo
  do aplicativo) chega a cada 2,6 s no topo (`st-ticket-in`), os outros descem uma vaga (5 vagas
  fixas movidas por `--j` + translateY) passando por Aceitar → Preparando → Pronto → Saiu, o logo
  de quem mandou pula (`data-send`) e o sino balança. Embaixo, `APP_FEATURES` em 5 colunas de
  linha fina.
- **Rodapé**: o rodapé de verdade (marca, colunas Produto com Recursos, Aplicativos, Ver o
  sistema e Preço (`/precos`) e Ajuda, linha com o ano).
- **Página `/precos` (0.357, "deixe bem bonita essa aba"):** vitrine escura (`pricing.css`,
  prefixo `pr-`), a única página escura do site. Menu em pílula como o do site (Recursos e
  Aplicativos voltam para a landing, Preço aceso em branco, Ver o sistema, Testar grátis branco),
  brilho laranja que respira atrás do título (`.pr-glow`, só transform), "Um preço só." com o
  Shuffle e "Tudo dentro." na cor da marca, o cartão do PixelCard com o preço que rola (`RollIn`)
  e a lista em duas colunas que entra item a item (`data-in` pelo `useSeen`, o visto pula com
  mola), três "sem surpresa" com movimento próprio no ícone (infinito vira, carteira balança, visto
  carimba) e as perguntas em linhas finas com o + que gira. Shuffle e número que rola têm o CSS em
  `site/fx.css` para servir às duas páginas. Com "reduzir movimento", tudo parado.
- **Impeccable** (`.claude/skills/impeccable`, Apache 2.0, de pbakaus/impeccable): no site vale o
  modo *Persuade* e o `reference/craft-floor.md` (contraste, espaçamento, nada de eyebrow, nada de
  cartões iguais como estrutura da página), sempre abaixo destas regras.
- Nada disso entra nas telas de trabalho (PDV, salão, cozinha, painel): lá continua sóbrio.

## Listas (barra de filtros)

`features/list-view/ListToolbar.tsx` serve todas as listas (abas, busca, chips). O **"+ Filtro"**
abre o seletor de campo no jeito do MAX que o David mostrou (0.169): busca "Procurar o campo pelo
título", grupo **Mais usados** (borda e contador laranja) e **Demais campos**, em grade de 2–3
colunas (uma no celular, em folha), cada campo com o tipo (`fieldKind`: data/opções) e o alfinete
que fixa ou tira **da barra**. Desde a 0.170 (pedido do David: "o campo escolhido tem que ficar na
tela") a barra é dinâmica e salva por lista no navegador (`cm-lv-campos:<lista>`, estado em
`useListView`: `prefs`, `addField`, `removeField`, `pinField`): escolher no "+ Filtro" põe o campo
na barra e ele fica lá ao trocar de aba, limpar os filtros e recarregar; sai pelo alfinete ou pelo
"Tirar da barra" no rodapé da caixa do filtro. Ordem (`barKeys`): fixos da tela (`pinned`, que a
pessoa também pode tirar), os escolhidos na ordem da escolha e, no fim, campo fora da barra com
filtro vindo de uma aba; todos antes do traço e do "+ Filtro". Mais usados = os da barra e os
usados 3 vezes (menos os que a pessoa tirou).
**Sem "Ordenar por" na barra, em nenhum aparelho** (0.339.3, pedido do David: "em todas as
partes só a barra com os filtros"): nada de botão de maior/menor nem de escolher Data/Número/
Categoria ao lado da busca. A `ListToolbar` é só abas, Pesquisar e filtros; a lista fica na
`defaultSort` (ou no primeiro de `sorts`), então ponha primeiro a ordem que a tela deve ter.
Ordenar pelo cabeçalho da tabela (Pedidos no computador) continua. Não volte com o seletor.

## Detalhe do pedido (gaveta da direita)

Exceção pedida pelo David na 0.170: a gaveta do pedido (`OrderDetailModal.tsx`, estilos em
`app/ops.css`) tem **cores suaves** para achar tudo de relance. Tons de apoio `--cm-tint-*`
(azul, violeta, verde-água, verde, âmbar, rosa, ardósia; claro e escuro em `tokens.css`) ligados
por `data-hue` → `--hue`, sempre fracos: ícone ou texto pequeno na cor, fundo `color-mix` de 7–13%
e contorno de 24–30%; texto principal na cor normal. Topo: ícone e etiqueta do tipo do pedido no
tom do canal (`CHANNEL_HUE`). Dados: cada ícone redondo num tom (status e pagamento seguem os
selos). Item: situação pendente/em preparo/pronto com cor. Observação escrita em âmbar. Rodapé:
desconto e pago em verde, falta pagar em vermelho; Cancelar/Recusar em vermelho suave.
**Botões (0.210.2, pedido do David, no jeito da referência dele):** tudo no rodapé. As ações
de apoio e o Cancelar ficam numa barra arredondada (`od-tools`, fundo `--cm-surface-muted`) de
botões `od-tool`: ícone num círculo no tom do `data-hue` e o nome curto embaixo, em grupos
(`od-tools__group`) separados por traço vertical: Impressão (pedido, via de entrega, cozinha),
Cobrança (desconto, fiado, a receber) e Cancelar (vermelho, `danger`). A barra corre de lado se
não couber (no celular com a ponta esmaecida). O `od-bar` embaixo só tem Recusar, os passos e o
**Fechar conta** grande e verde (`od-bar__close`, 46px, seta no fim; no escuro o verde escurece).
Todo botão do rodapé tem ícone (passos em `STEP_ICON`). No notebook são duas linhas: a barra de
ícones e, embaixo, os passos e o Fechar conta numa fileira só, dividindo a largura (0.211.1). Sem
botões que decidem (pedido fechado), a barra vira `od-tools--solo`: cartões grandes com ícone ao
lado do nome, dividindo a largura. Nada de ações no topo do pedido.
**Troco (0.244):** pedido do cardápio em dinheiro com "troco para" mostra, no fato "Vai pagar com", a linha âmbar "Levar **R$ X** de troco" (`.od-change`), e o cartão do PDV ganha a pílula âmbar "Troco R$ X" (`.hcard__pill--change`); a conta é `changeToBring(changeFor, balance)` de `lib/money.ts` (troco para − o que falta pagar), a mesma do aviso de pedido de aplicativo, do app do entregador e da mensagem enviada a ele.
**Fechar conta na própria janela (0.300, pedido do David: "não dá pra ser tudo na mesma aba?"):**
o `CloseOrderPanel` (segundo painel por cima) saiu. `useCloseBill` (`features/payments/CloseBill.tsx`)
devolve `form` (corpo) e `actions` (rodapé). Pedido com saldo e quem recebe: a coluna do
dinheiro (`od-side`) mostra o cartão **Conta** em extrato (0.300.2, pedido do David: "bem encaixado
e identado"): `cb-ledger` com subgrade de 3 colunas — nome | campo | valor —, taxa de serviço %,
frete e desconto R$|% com os campos alinhados à direita da coluna do meio e todos os valores na
coluna da direita; total embaixo da linha fina em `--cb-total`) e o cartão **Pagamento** (Dividir − N + no canto, Receber agora | Deixar a
receber, as 6 formas em botões, numa fileira com o ícone em cima quando o cartão passa de 400 px,
"Valor recebido" grande na mesma linha do rótulo, notas do cliente no dinheiro — Exato, R$ 55,
R$ 60, R$ 100 por `cashSuggestions`, que pula passo menor que 2,5% do saldo e maior que o dobro
(R$ 801,60 → 850/900/1.000) —, "+ Outra forma" e "+ CPF na nota" tracejados). Dividido ou
com mais de uma forma, uma linha por parte ("Pessoa 1" na mesma linha com largura). O rodapé
(`od-foot[data-pay]`) repete as colunas: embaixo do pedido a barra de ícones **sempre compacta**
(nunca `od-tools--solo` com a conta à vista: os cartões grandes quebravam o Cancelar para outra
linha) e, ao lado, os passos em pé (`od-foot__order`); embaixo da conta a situação (Valor certo verde, Falta/Passou vermelho,
Troco âmbar) e **um** botão verde "Fechar conta | R$ X" + "Fechar e imprimir" (só o ícone no
celular). Sem repetir: com a conta à vista saem o `od-sum`, o fato Pagamento, a observação vazia,
"Desconto/Acréscimo" e "Receber agora"; pagamentos anteriores, histórico e impressões descem para
baixo do pedido fechados (`od-extra`) e a nota fiscal só volta depois de pago. Pedido em análise e
entrega que acerta na rua abrem a conta pelo botão (`payOpen`, com "Agora não"). Depois de fechar,
o resultado (troco, comprovante) aparece no topo da coluna (`od-closed`), sem toast. A gaveta abre
com `clamp(600px, 84vw, 1140px)` quando tem a conta e segue larga depois de fechar
(`data-closed`), sem encolher de repente; fiado não oferece "Deixar a receber"; duas colunas a partir de 820 px de moldura
(notebook e tablet deitado), uma no tablet em pé e no celular (no celular a barra de ícones desce
para o fim do corpo). Conta aberta por cima de outra janela continua sendo esta, nunca um painel.

**Conta parada (0.300.2, pedido do David: "não quero rolar, quero que fique fixo e se adapte à
tela", notebooks e tablets):** a partir de 760 px de largura a gaveta com a conta não rola inteira
(`side-panel__body` em coluna com `overflow: hidden`); `od-col` (o pedido) e `od-side` (a conta)
ocupam a altura que sobra e rolam cada uma sozinha — o pedido quando tem muitos itens, a conta só
se nem apertada couber. As medidas da conta são variáveis `--cb-*` que encolhem por faixa de
altura (≤900 e ≤760 px; toque nunca abaixo de 40 px; ≤680 px a Conta perde o título). Campos
preenchidos (`--cm-field-*`), formas em botões leves sem contorno até escolher, notas do cliente
alinhadas embaixo do campo e "Outra forma"/"CPF na nota" como links sem caixa. Duas colunas a
partir de 720 px de moldura: no tablet em pé a gaveta vai a 100vw, as colunas dividem ao meio, os
dados do topo usam quantas colunas couberem e o rodapé empilha (ações do pedido em cima, fechar
embaixo); a partir de 900 px a conta tem 340 px ou mais e o rodapé repete as colunas.

**Mesma tela de fechar para todos (0.302, pedido do David):** a mesa/comanda fecha na própria
janela da mesa com `useCloseTab` (`features/payments/CloseTab.tsx`, mesmas classes `cb-*`):
Consumo, Taxa de serviço com Tirar/Cobrar (na hora, `/tabs/:id/service-fee`), Já pago, Falta
receber e o mesmo Pagamento; sem frete, sem desconto (é de cada pedido) e sem "deixar a receber".
O botão recebe cada linha em `/tabs/:id/payments` e fecha em `/tabs/:id/close` (a janela
"Receber — comanda" e a confirmação separada saíram do `TabModal`). Entrega usa o mesmo Fechar
conta pelo botão (`payOpen`), sem "deixar a receber" e com o aviso do acerto do entregador.
**Pontos e cupons no fechamento:** com `order.customerId`, o link "Pontos e cupons do cliente"
abaixo do Desconto abre o `SalePerks` numa janela; o escolhido vira a linha `cb-ledger__row--perk`
(com Tirar) e vai no `PATCH /orders/:id/adjustments` como `rewardId`/`couponCode`: o servidor
confere de novo (mesmas regras da criação), grava o resgate e não conta essa parte no limite de 10%
da equipe. O campo Desconto é só o da equipe; o pedido traz `perk` (já usado) e `customerId`. A
Nova venda não tem mais desconto nem escolha de recompensa (o `SalePerks` vem com `pick={false}`).

Formulário de ação (fiado, desconto, cancelar, despachar, a receber, estorno) abre no lugar das
colunas do pedido (`od-takeover`: Voltar ao pedido, título e o formulário centralizado até 720px),
nunca embaixo dos itens; editar itens e cancelar item seguem dentro da lista (0.211.4). **Cancelar o pedido** (fora dos aplicativos) é a exceção: painel pequeno que sobe no rodapé
(`CancelSheet`, `.od-cancel-sheet`, 0.359.6, pedido do David), por cima da faixa das ações do
pedido, sem `<dialog>` nem fundo escurecido; o resto do pedido não muda (as regras de layout olham
`layoutMode`, que ignora esse modo). Nunca abra janela (`Modal`) dentro da gaveta do pedido: a
0.359.1 fez isso e travava a tela. Peça solta (`position: absolute`) numa grade usa a linha do fim
(`grid-column: 1 / 2`), senão vai até a borda.
Editar itens fica só no botão Editar ao lado de "Itens do pedido" (não repita na fileira). Fora dessa gaveta, o resto do sistema
segue neutro; não copie os tons para outras telas sem pedido.

Largura (0.192.2; reduzida na 0.201.1, pedido do David): a partir de 1100 px a gaveta ocupa ~66%
da tela (até 1040 px)
e, com o corpo em contêiner (`container: od`) de 820 px ou mais, vira duas colunas: `.od-main`
(dados, itens, formulários das ações) à esquerda e `.od-side` (pagamentos, nota, histórico já
aberto) à direita; o rodapé repete as colunas (botões embaixo do pedido, resumo embaixo do
dinheiro) e o item fica numa linha (nome | quantidade × preço e total). Abaixo disso, uma coluna.
Bloco novo do detalhe: decida se é do pedido (main) ou do dinheiro (side).
As duas colunas medem a **própria moldura** do pedido (`container: od` no corpo e no rodapé da
gaveta ou da janela que tem o pedido como filho direto). Nunca use `.side-panel:has(.order-detail)`
solto: aberto por cima do chat ou da ficha do cliente, o pedido mora dentro da gaveta de fora e
ela era alargada e medida no lugar dele (0.202.1, pedido espremido no chat). Aberto pelo chat
(`variant="modal"`) o pedido vem numa janela `lg`, com as mesmas duas colunas no notebook.

## Janela da mesa (Salão e PDV)

`features/salon/TabModal.tsx` (classes `tabm*` em `pages/tables/salon.css`; 0.231.2, pedido do David:
"mais entendível e minimalista"). Título "Mesa X · comanda N · aberta às HH:MM" (no celular sem a
hora). Com o contêiner `tabm` ≥ 720px, duas partes: **Pedidos** à esquerda (lista com linha fina,
um pedido por bloco: número, hora e total na primeira linha, situação e pagamento com bolinha,
e um item por linha com a quantidade em cinza) e a **Conta** à direita, separada por linha fina:
"Falta receber" grande (vira "Conta paga" em verde), as linhas Consumo, Taxa de serviço (com a
porcentagem, a frase "Opcional…" e o Tirar taxa/Cobrar como `link-btn`), Total da conta e Já
pago, e **Mais opções** em blocos de linha fina com ícone solto, nome e o que faz (Pediu a conta,
em âmbar suave quando marcado; Transferir mesa, que troca o bloco pela escolha da mesa livre;
Comprovante). No celular uma coluna só: falta receber, a conta, os pedidos e Mais opções. O
rodapé tem só Adicionar pedido e Receber R$ X (ou Fechar conta): a divisão por pessoa fica na
tela de receber, nunca um segundo botão "Receber / dividir".

## Personalizar salão (editor de mesas)

`features/salon/TableEditor.tsx` (`table-editor.css`, prefixo `te-`; refeito na 0.211.5 porque o David
achou ruim a janela "Adicionar mesas" por cima do "Personalizar salão"). **Nunca janela em cima de
janela:** a partir de 901px o corpo vira duas colunas (`.te[data-split]`): o salão à esquerda
(números num quadro só `te-stats`, grupos por área com título cinza, cartões `te-card` com a
mesa escolhida em `aria-current`) e à direita o painel `te-panel` (fixo, rola sozinho) com
**Adicionar mesas** por padrão ou a mesa tocada (X volta para Adicionar). O botão do formulário
fica no rodapé da janela, à direita; Concluir à esquerda. No celular, um de cada vez: salão com
Concluir + Adicionar mesas no rodapé; formulário com Voltar + o botão dele. Excluir é um botão
vermelho suave no fim do formulário, com confirmação no próprio painel.

## Clientes (lista e ficha)

`pages/customers/CustomersPage.tsx` + `pages/customers/` (`customers.css`, prefixo `cl-`; pedido do David na
0.201). Topo e ficha usam o quadro de números `cl-kpis` (um quadro só, linha fina entre os números,
2 por linha no estreito). A lista tem a coluna **Mais pede** (`topItem` da API) e "há X dias" no
último pedido. A ficha abre na `SidePanel` larga (74% a partir de 1100px)
e, com o contêiner `cl` ≥ 820px, vira duas colunas: gráficos à esquerda (`cl-main`) e pedidos,
endereços, nota e observações à direita (`cl-side`, separada por linha fina). Contato um dado por
linha, com ícone solto. Gráficos em `CustomerInsights.tsx`, feitos à mão em HTML: ranking
`cl-rank` (trilho cinza, o 1º em laranja cheio), colunas `cl-cols` (cinza, a maior em laranja,
dica `cl-tip`) e fatias `cl-share` em degraus do laranja da loja e depois cinza (no máximo 5,
o resto vira Outros). Frases de leitura em `readings()` com bolinha laranja. Dados de
`insights` no `GET /customers/:id` (sem cancelados; mês, dia e hora no fuso do restaurante).

## Clientes › Aniversários

`pages/customers/BirthdayPanel.tsx` + `birthdays.css` (prefixo `bd-`; ficha em `CustomerBirthday.tsx`,
classes `cl-bday*`). `SidePanel` xl: ajustes à esquerda (liga/desliga `os-toggle`, horário, estilo
da arte em `Segmented`, frase, mensagem com os botões das variáveis, presente) e, a partir de
860px de contêiner, a prévia fixa à direita no jeito do WhatsApp (`--cm-chat-wall`, balão
`--cm-chat-other`, a arte de verdade vinda da API e a legenda com o negrito do WhatsApp); embaixo
Próximos 30 dias e Já enviados em linhas finas com bolinha de situação. Rodapé só com a linha de
situação e o Salvar (o fechar é o do topo); no celular o Salvar ocupa a largura. Resultado do salvar
e do teste fica dentro da janela (sem toast). Na lista, "Aniversário hoje/em N dias" embaixo do
nome (`cl-soon`, até 7 dias). O aniversário é dia e mês com ano opcional: dois `SelectField` e um
`TextField` (não é campo de data).

## Super Admin › Cobrança (calendário)

`platform/BillingCalendar.tsx` (classes `adm-cal*` e `adm-charge*` em `admin.css`), no jeito
do print do MAX que o David mandou, porém mais limpo: barra com mês, filtro de situação e "baixa
sozinha"; uma linha de totais com bolinhas (sem cartões de número); grade do mês num quadro só,
dia com o total curto e bolinhas, fundo `color-mix` de 9% na cor da situação (nada de faixa na
esquerda); cartões do dia ao lado (embaixo abaixo de 1100 px) e a janela "dados da cobrança" com
linhas rótulo/valor. O fim do "Pago até" da aba Assinatura entra como previsão com "Pago até
dd/mm ·" na linha do cartão (`periodEnd`, 0.267).

## Conta (restaurante)

Tocar no nome no pé do menu abre a **tela Conta** (`pages/account/AccountPage.tsx`, `account.css`, prefixo
`acc`), não um menuzinho (pedido do David na 0.175). Topo: cartão com avatar redondo
(a foto do perfil, `MyPhoto`; sem foto, as iniciais em `--cm-brand-100`; tocar abre Meus dados), nome, e-mail, papel · restaurante. Embaixo, grupos com título cinza semibold
(Seu restaurante, Ajuda e novidades, Este aparelho, Segurança) e **blocos grandes** `acc-card`:
ícone solto (sem quadradinho colorido), título, frase curta, seta; linha fina, afunda ao tocar,
nada sobe no hover. Situação (ex.: assinatura) é bolinha + texto (`acc-card__status`). Duas colunas
em tela média; tela larga (`@container acc` ≥ 960 px, largura máx. 1400 px) põe cada grupo numa
linha só (grupo de 3+ ocupa a linha, os de 2 ficam lado a lado) com o bloco em pé (ícone em cima, seta
no canto) e no celular (bloco em pé, ícone em cima, frase em até 3
linhas, sem seta). Sair é o botão largo vermelho de linha fina no fim. Bloco novo: entrada em
`sections` com a mesma checagem de permissão do menu. No celular, o cartão do topo da tela Mais
(`account.to`) abre a Conta e a Mais só guarda o Sair da conta.

**Uso de IA** (0.269, pedido do David): bloco `uso-ia` em Seu restaurante (situação = quanto do
limite do mês já foi, bolinha âmbar a partir de 80% e vermelha no fim) que abre a tela
`/conta/uso-ia` (`pages/ai/AiUsagePage.tsx`, `ai-usage.css`, prefixo `aiu`): voltar para Conta,
`Segmented` do período, cartão do limite com o número grande (`data-level` ok/warn/bad pelos tokens
`--cm-warning`/`--cm-danger`) e a `Progress`, e os gráficos do Financeiro (`KpiStrip`, `HBars` das
partes e das pessoas, `DayBars` com `format` de tokens; `charts.tsx` aceita `format`, o padrão segue
em reais). Nada de valor em dinheiro nessa tela: dinheiro da IA é do Comandou.

## Pagamento da assinatura

`pages/subscription/PayPage.tsx` (`pay.css`, prefixo `pay-`; pedido do David na 0.205, "bonita e
minimalista"): rota própria `/plano/pagar/:fatura`, nunca janela. À esquerda o resumo sem cartão
em volta (voltar, tipo · plano, valor grande tabular, descrição, bolinha do vencimento, linhas
rótulo/valor e a frase do Asaas com cadeado); à direita "Como você quer pagar" com Pix, Boleto e
Cartão em três blocos de rádio (escolhido com contorno laranja e fundo `color-mix` de 6%) e um
painel por forma, com um botão primário só. QR Code sempre em fundo branco (no escuro também);
no celular o Copia e Cola vem antes do QR e o resumo perde as linhas. Pago: visto verde em
círculo e "Voltar para a assinatura". O formulário do cartão é o `CardForm` (mesmo da janela de
forma de pagamento da Assinatura).

## Agenda pessoal (restaurante)

No menu se chama **Agenda pessoal** e fica no pé da barra, acima do nome; Novidades vai na tela
Conta (marca "novo" no bloco; o ponto laranja fica no avatar do perfil).

`pages/agenda/` (`agenda.css`, prefixo `ag-`), no jeito do Google Agenda: painel de 252 px com
Criar, o `Calendar` do Design System, as tags como filtros (quadradinho na cor da tag) e o cartão
"Lembretes no WhatsApp" com bolinha de situação; barra com Hoje, setas, título e `Segmented`
Dia/Semana/Mês/Lista. Cor do compromisso = cor da tag (dado do usuário, em `--ev`/`--tag`), sem
tag usa `--cm-brand-500`; fundo `color-mix` de 16–18% e texto misturado com a cor, **nunca faixa
na esquerda**. Hoje em círculo laranja e a linha da hora atual. Celular (≤860 px): mês com
bolinhas e a lista do dia tocado embaixo; semana com títulos que quebram; tags, busca e
lembretes num `Modal` aberto pelo título ou pelo botão de tags.

**Fiado**: na Nova venda é a quinta opção de `nsale__types` (ícone `HandCoins`, só para quem
pode dar fiado; a grade se ajusta a 4 ou 5 colunas) e abre os campos em `nsale__fiado`. No pedido
já lançado, `FiadoForm` (`inline-form`) e a nota `od-note[data-tone='warning']`. Não há faixa de
fiado no PDV (o dono pediu para tirar). Tag Fiado laranja `#E8710A`.

## Reservas

`pages/reservations/ReservationsPage.tsx` (`reservations.css`, prefixo `rv-`), no jeito da Agenda pessoal, mas
**sem painel do lado** (0.264.3, pedido do David: "retire esse calendário pequeno de canto"; antes
era só Nova reserva + minicalendário). A agenda ocupa a largura toda e o topo é a grade `rv-head`:
linha 1 = Hoje (`ghost`), setas e o período à esquerda; à direita a busca (lupa que abre o campo
"Pesquisar" no lugar), a pílula `rv-store-group` (Reservas pelo cardápio com bolinha + Copiar link
dentro), o `Segmented` Dia/Semana/Mês/Lista e **Nova reserva** (o único primário). Linha 2 = as
situações (`rv-tag`: sem contorno, bolinha + nome + contagem, escolhida com fundo `color-mix` de 15%
da cor, vazia mais apagada). A barra mede a si mesma (`container: rvmain`): até 1240px o "Pelo
cardápio" vira ícone, até 900px a Nova reserva vira só o +, o título fica curto (`narrow`) e as
tags apertam para caber numa linha; buscando até 1100px, o campo usa o lugar do título. O Dia
mostra os cartões ao lado da grade com a agenda ≥ 881px (`container: rvbody`), não pela tela.
Cartão que mudou por tempo real ganha o contorno `is-fresh` (pseudo-elemento, só opacity). Não
volte a pôr painel, minicalendário, resumo ou atalhos ao lado da agenda. No celular segue o topo da
Agenda (título que abre a folha com busca, calendário e resumo).

## Super Admin › E-mail

`apps/web/src/platform/mail/` (`mail.css` só com tokens): três abas, **Resend** (formulário
`cm-form` com a chave, o remetente e o e-mail de teste), **Modelos** (`Templates.tsx`: lista
`mail-tpl__list` à esquerda e a prévia num `iframe` com Computador/Celular; no celular a lista
vira fileira rolável) e **Envios** (tabela `cm-table` com reenviar e cancelar; sem os três
números de Enviados em 24 h / Na fila / Falharam desde a 0.354, pedido do David).

## Esqueci minha senha (telas de entrada)

`pages/auth/ForgotPassword.tsx` dentro do `AuthShell`: três tracinhos de passo (`forgot__steps`),
título visível curto (`forgot__head`), o código em 6 caixas (`otp`, colar e o preenchimento do
celular espalham os números; erro treme e fica vermelho) e a força da senha (`forgot__meter`).
O link "Esqueci minha senha" fica à direita, logo abaixo do campo da senha (`ForgotLink`).

## E-mails

Não seguem os tokens do app (e-mail não lê CSS variável): cores fixas em `mail/templates/kit.ts`
(`C`). **Minimalista desde a 0.267** (pedido do David: "muito feio, deixe mais minimalista e
bonito"): fundo `#F4F4F2`, a marca pequena solta em cima do cartão (ícone de 24 px + "comandou",
ou o nome da loja no e-mail do cliente), cartão branco com linha fina `#ECEAE7`, raio 16, até
540 px; dentro, o assunto curto (`topic`) em cinza claro, título de 24 px, texto à esquerda, um
botão laranja (raio 10), dados em linhas finas (`rows`), aviso em caixa cinza sem borda com
bolinha de cor (sem emoji) e "Equipe Comandou" numa linha só no fim do cartão; rodapé
"Comandou · Sistema para restaurantes · comandou.com". **Sem capa escura e sem panda** (saíram
na 0.267; não volte com a `email/hero-*.jpg`). Código de senha antes do texto, **sem botão de
copiar** e sem página `/codigo` (pedido do David, 0.265.2: copiar no próprio e-mail; e-mail não
roda script): o código fica numa caixa só com `user-select: all` e vai no começo do assunto e
da prévia. Modo escuro pelas classes `em-*`, no azul-ardósia do app. Nada de imagem com texto
(cai no spam e some com imagens bloqueadas).

## Financeiro

`apps/web/src/pages/finance/` (`finance.css` só com tokens, prefixo `fin-`). Números do topo em
`KpiStrip` (`fin-kpi-strip`: um quadro só com os números separados por linha fina, variação
`Delta` e tendência `Sparkline` embaixo; 2 por linha abaixo de 900 px), nunca um cartão por número.
**Gráficos** (`charts.tsx`, desde a 0.159): SVG/HTML feitos à mão, sem biblioteca. Laranja
(`--cm-brand-500`) para o que entrou e para o destaque; cinza
(`color-mix` de `--cm-text-muted` com a superfície) para o que saiu; tracejado para previsão e mês
anterior; um eixo só (rótulos na calha da esquerda, com contorno da cor do fundo); dica
`fin-tip` ao passar o dedo/mouse; barras deitadas `HBars` com trilho cinza e só a maior/melhor em
laranja cheio. Comparação com mês correndo é sempre com os mesmos dias do mês anterior. A Visão
geral é a primeira aba: números, gráfico + Leituras do mês (`fin-insights`, bolinha de situação,
toque abre a aba do assunto; numa coluna, as leituras vêm antes do gráfico) e uma grade de dois. Fechamentos: lista
`fin-days` que abre o dia (cabeçalho em grade; no celular só data, situação e vendas).
Conciliação: extrato e "a receber" lado a lado (`fin-bank`, uma coluna abaixo de 900 px), linha
do extrato `fin-line` com a sugestão e Confirmar/Conciliar, escolha de recebíveis `fin-pick`.
Aplicativos (`AppsTab.tsx`, classes `fin-apps*`): `KpiStrip` do mês, cartão Repasses (linha da
loja com `fin-dot`, tabela `cm-table` com a situação em `Badge`) e pedidos por aplicativo.
DRE: indicadores `fin-ind` com bolinha de situação (`fin-dot`) e a tabela `fin-dre` (item
recuado, total/resultado em negrito; no celular vira lista compacta com % e mês anterior
embaixo do nome, sem as colunas). Corpo de janela sem campos soltos: envolva em `fin-modal`
(grade com espaço). Valor com sinal: `SignedBrl` (sobra verde, falta vermelha, "−" de verdade).

## Chamados (restaurante)

Chamado aberto **não é chat** desde a 0.158.1 (`features/tickets/ticket-chat.css`, prefixos
`tkv`/`tkh`; pedido do David: a conversa fica só no chat). Cartões `tkv__card` com linha fina:
situação no topo (`tkv__now`: bolinha na cor do estado, nome grande, frase curta, "Etapa N de 6" e
as barrinhas horizontais `tk-hsteps`), **O que você contou** (texto em `pre-wrap` e anexos em
miniaturas de 150 px) e **Histórico** em linha do tempo `tkh` (mais novo em cima, ícone em círculo
cinza, resposta da equipe num bloco cinza, "Ver o histórico todo" depois de 5). Coluna de 320 px
com o cartão **Falar no chat** (`tkv__talk`, botão primário largo, abre o Suporte com o chamado
anexado) e os detalhes `tk-facts`. Até 900 px vira uma coluna (`display: contents` + `order`):
situação, Falar no chat, o que contou, histórico, detalhes; até 600 px as etapas ficam só nas
barrinhas. O painel Super Admin segue com o `EventLine` de `TicketParts.tsx` na aba Notas.

## Super Admin › Tokens de IA (0.266.0)

`platform/AiPage.tsx` (classes `adm-ai-*` em `admin.css`), pedido do David: "tela mais simples".
Duas abas: **Uso dos restaurantes** (os quatro `Tile` do saldo e do gasto e a grade de cartões
`adm-ai-card`: monograma, nome, bolinha e "usou há…", custo do mês à direita, "X de Y tokens" com
a barra do limite e, embaixo, a faixa fina das partes `adm-ai-split` com "Mais usado: …") e
**Chaves e assistente** (as chaves e o formulário do modelo). Tocar no cartão abre a `SidePanel`
xl com período (Este mês / Mês passado / Desde sempre) e "Medir por" Tokens/Custo em `Segmented`,
os números num quadro só (`adm-ai-kpis`, linha fina entre eles), a **pizza** (`AiPie`, rosca em
SVG com 2px de fundo entre as fatias e o total no meio) ao lado da tabela das partes
(`adm-ai-parts`: quadradinho da cor, %, tokens, custo e usos; as fontes da parte embaixo, em
cinza), o limite do mês, os 30 dias e os modelos; no pé, o limite e os tokens extras. **Exceção à
regra "só tokens":** as cores das partes são cores de dado fixas por parte (na ordem de
`AI_PARTS`, nunca pelo tamanho), conferidas com o validador de paleta no claro e no escuro, com
valores próprios do escuro; a tabela sempre mostra nome e número (a cor nunca é a única pista).
Parte nova ganha cor nova nos dois blocos de `admin.css`. Sem extrato de chamadas na tela.

**No celular (0.269.1, print do David com a tela estourando):** a página fica dentro de
`.adm-ai-page` (`display: contents`, só gancho do CSS): até 640px o texto ao lado do título da
seção e embaixo dos números desce e quebra a linha, e no cartão da chave a situação desce para
baixo da explicação. Cuidados que valem para todo o Super Admin: `.adm-sub` é **uma linha só**
(`nowrap` + "…"), então explicação de várias linhas precisa de `white-space: normal` (dentro de
`.adm-check` já quebra); `fieldset` nasce com `min-inline-size: min-content` e cresce até a frase
mais larga (ponha `min-width: 0`); link ou texto com `nowrap` dentro de aviso empurra o cartão no
celular de 360px. Confira a tela em 360 e 430 px antes de entregar.

## Super Admin › Credenciais

`platform/credentials/` (`credentials.css`, prefixos `adm-cred`, `adm-cred-tile`, `adm-cred-detail`),
refeita na 0.267 a pedido do David ("credenciais por cards e quando clicar eles ampliam; na
prévia o status de cada card"). Em cima, os `Tile`s da situação e os avisos (falta, recusada);
depois **Como funciona e a ordem para subir o sistema** num `<details>` só (`adm-cred__guide`,
aberto quando falta algo; dentro, o texto e os 6 passos `adm-cred__order` com atalhos
`adm-cred__jump`), os filtros em pílula (`adm-chips`: Todas, Pedem atenção, Em uso, Sem uso, Fora
daqui, com o número) e um grupo por lugar (painel, instalador, servidor, GitHub) com "X de Y em
uso" à direita. **Cartão** (`CredTile`, grade `minmax(264px)`): ícone solto cinza (nunca em
quadradinho), a pílula da situação (bolinha + Em uso / Funcionando / Falta / Recusada / Cole de
novo / Falta o webhook / Sem uso / Fora daqui), nome grande e o que é embaixo ("Token Master ·
necessária"), para que serve em 2 linhas e um pé com linha fina: o que está em uso ("Produção ·
termina em 4f2a"), o motivo da recusa ou o secret em mono, e o ícone de ampliar. Precisa de você =
contorno inteiro vermelho suave (âmbar no aviso); opcional sem uso recua para o fundo da tela.
Necessárias primeiro, depois as cadastradas. **Clicar amplia**: a `Modal` (xl com formulário, lg
sem) nasce do tamanho e do lugar do cartão e cresce (`zoomIn`, só transform, 0,26 s; o Playwright,
o "reduzir movimento" e a folha do celular abrem como toda janela). Dentro: para que serve, a faixa
da situação (fundo leve na cor) e, lado a lado, **Cadastrar / Trocar ou testar** (o formulário de
`editors.tsx`, preso no topo enquanto o guia rola) e o passo a passo (Como conseguir, O que vai em
cada campo, Como saber que deu certo, links; nos do servidor, o "Para mudar um valor do servidor").
O endereço guarda o cartão aberto (`#cred-<id>`, com `replace`): link de outra tela abre direto
nele. Nas outras telas, só a linha `KeyInUse` (`.adm-keyuse` em `admin.css`): bolinha, "Chave em
uso:", o nome (link para o cartão), ambiente/conta e o final da chave; nada de explicação nem
campo.

## Super Admin › restaurante (0.267, enxugado na 0.342)

Pedido do David, uma lista de 8 ajustes (0.267) e a limpeza da 0.342 ("não utilizo"):
- **Celular (0.345.1, "títulos meio quebrados", "botões ruins"):** `PageHead page` (tela do menu)
  até 640px esconde o título só da vista (o topo da moldura já mostra; continua para o leitor de
  tela e o e2e), a explicação ocupa a largura toda e as ações vão numa linha embaixo, dividindo a
  largura com 44 px. O detalhe do restaurante usa `PageHead className="adm-head--tenant"`: Abrir
  sistema na largura toda e as outras ações (e o "…" do `MoreMenu`, que mostra "Mais" pelo
  `.adm-action__text`) em quadradinhos iguais, ícone em cima e nome embaixo. Ação nova no topo do
  restaurante entra como `.adm-action` (vira quadradinho sozinha); nada de botões soltos que
  quebram em linhas tortas.
- **Sem tela Status** (0.342): o painel abre em Restaurantes (`/` e endereço desconhecido
  redirecionam). `status-alerts.ts` e `SitesStatus.tsx` saíram; o `GET /platform/overview` da API
  ficou (os testes usam). Abas do restaurante: Visão geral, Assinatura, Cadastro, Contrato, Servidor
  e backups (antes Banco de dados; com o **Consumo** embaixo, `ConsumptionPanel`), Operação e Equipe; sem Consumo nem
  Histórico, e a Operação sem a atividade da equipe.
- **Lista de restaurantes como infraestrutura (0.350, prints do David de outro painel só como
  ideia):** `TenantsList.tsx` + classes `adm-infra*` e `adm-chip*` em `admin.css`. **Sem a faixa de
  quadros** (Sites, Bancos, Servidores, Backups, Versões saíram na 0.354, pedido do David: não
  volte com `Tile` em cima da lista), busca "Pesquisar restaurante" (as pílulas `.adm-chip` saíram na 0.358 para a atualização do
  sistema; ativa em `--a-accent`, nunca cartão colorido, onde ainda forem usadas). Tabela em grade (`.adm-infra__row`, `role="row"`):
  Situação (`Tag` + "200 · 85 ms" em mono), Restaurante (ícone, nome, endereço mono, plano),
  Ambiente (banco mono numa linha, "banco próprio · comandou X" na outra, "Versão nova
  disponível"), Servidor (nome + bolinha da conferência), Último backup (`Tag` + idade · tamanho +
  teste) e **Ações no fim**, encostadas à direita (Atualizar a versão e abrir). Colunas com teto
  (Situação até 116px, Ações 128px) para o notebook (1366px) não abrir buracos; texto de apoio
  quebra a linha, só o mono fica em "…". **Topo numa barra só (0.358.2, `.adm-tl-top`), sem
  `PageHead`:** busca à esquerda (até 360px) e, à direita, a pílula do `SystemUpdateBar` (botão
  Atualizar sistema em tom claro da marca: o único botão cheio é o Novo), Conferir e Novo; o
  andamento e os passos da atualização descem para a linha inteira de baixo (`.adm-sysup` vira
  `display: contents` ali, com `order`).
  **Linha inteira na cor do sinal (0.354, pedido do David):** `data-signal` vem de `signalOf`
  (`TenantsList.tsx`, testado em `TenantsList.test.ts`): `good` (no ar, site até `SLOW_SITE_MS`
  1500 ms e banco até `SLOW_DB_MS` 300 ms) = fundo `--a-ok` 10%, `fair` (lento ou `attention`) =
  `--a-warn` 12%, `down` (fora do ar) = `--a-bad` 12%, sempre `color-mix(in oklab, …)` com o hover
  um pouco mais forte; suspenso e em criação ficam sem cor. Fundo leve inteiro, nunca faixa na
  esquerda.
  Sem dado, a célula fica vazia ou com "—" sozinho; nada de traço solto embaixo de uma `Tag`.
  Até 1100px a linha vira cartão em duas colunas (site em cima, ações à direita); até 560px uma
  coluna. **Aba Servidor e backups** (`TenantInfra.tsx`, antes "Banco de dados"): `adm-panel` da
  Conferência do site (`dl.adm-infra__facts`, rótulo e valor; "Conferir agora") e dos Backups
  (tabela `cm-table adm-infra__table` com rolagem própria em `.adm-infra__tablewrap`), botões no
  cabeçalho em `.adm-infra__tools` (à direita, descem juntos no celular; o cabeçalho leva
  `adm-infra__panelhead`). Botão sem efeito (sem destino de backup) fica desligado; erro esconde o
  esqueleto. O `DatabasePanel` (mover, trocar de servidor) segue embaixo.
  Backups com o **motivo** escrito (`backupReason`: "antes de atualizar a versão", "antes de trocar
  de servidor", "backup final (ao excluir)"…) e um parágrafo curto de "Para que servem" (restaurar é
  com a equipe técnica). Infraestrutura › Backups sem a seção Bases excluídas (0.354); no Histórico,
  o backup de antes de atualizar ganha o `Badge` "antes de atualizar" no lugar de quem disparou.
- **Detalhe do restaurante** sem a aba Cozinha (`TenantKitchen.tsx` saiu; `?aba=cozinha` cai na
  Visão geral).
- **Visão geral** (`TenantOverview.tsx`, `adm-ov*`): uma faixa de números com linha fina
  (`adm-ov-kpis`: Assinatura com bolinha e texto, nunca `Tag`, Pedidos no mês, Equipe, IA no mês,
  Notas em 30 dias) e os cartões; o da Assinatura lista os serviços do plano com visto ou traço
  (`adm-ov-services`). Sem o cartão de Endereços ("eu já sei qual é") e sem "Uso do plano".
- **Operação** (`TenantInsights.tsx` + `platform/charts.tsx`, classes `adm-viz-*`): gráficos
  feitos à mão, sem biblioteca: `Columns` (faturamento por dia com linha da média, horários com o
  pico em destaque, dia da semana com o melhor), `Donut` (canais, total no meio, 2px de fundo entre
  as fatias; rosca de 176px com anel de 18 e o total **sem centavos**, que o `useFitText` de
  `charts.tsx` encolhe até caber no furo com 12px de folga do anel: em 15px fixos "R$ 51.424,00"
  passava por cima do anel, 0.358.1), `SplitBar` (pagamentos e situação dos pedidos numa barra com legenda) e `Ranking`
  (mais vendidos). Dica ao parar o mouse em cada coluna. Cor de categoria fixa por **slot** (canal:
  balcão 1, mesa 2, entrega 3, retirada 4; forma de pagamento 1 a 6), nunca pelo tamanho, com
  valores próprios do escuro em `admin.css`, conferidos com o validador de paleta (mesma exceção
  às cores de dado dos Tokens de IA). Legenda sempre com nome e número.
- **Assinatura** (refeita na 0.342, "deixe melhor identado"): dois `adm-panel` (`.adm-subs*` em
  `admin.css`). Assinatura = cabeçalho com a `Tag` da situação, `dl.adm-subs__facts` (rótulo em
  coluna de 160px e valor, linha fina entre as linhas; uma coluna até 640px), campos em grade
  `adm-subs__fields` e o Salvar no pé à direita. Cobrança (`TenantBilling.tsx`) = mesmo formato:
  Modo, Liberado até, Pagamento, Troca agendada, Contrato e as Faturas em `adm-row adm-invoice`
  (ações à direita; no celular embaixo, recuadas, e o texto quebra em vez de cortar). Plano fixo
  (`SINGLE_PLAN_CODE`). "Pago até" mudado aparece no calendário da Cobrança (`periodEnd`) e tira
  do teste (vira Ativa).
- **Preço** (`PlansPage.tsx`, 0.339, pedido do David: "quadrados para eu liberar para a
  assinatura"; 0.342: "quando tiver um item flagrado já venha com um texto na landing page e
  libere"): os **quadrados** `ModuleTiles` (`adm-mods`/`adm-mod`) ficam na própria tela e gravam
  no toque (`planBody` monta o PUT inteiro; ligar grava direto, tirar pede a janela "Tirar … da
  assinatura?" com botão `danger`; o quadrado salvando fica `aria-busy` e os outros travados). Um
  por parte de `PLAN_MODULES` (shared `plan-modules.ts`), ícone solto em cima, nome, **o texto da
  landing page** (`landing.text`) e a bolinha do visto no canto. Ligado = contorno laranja
  (`--a-accent`) e bolinha cheia `--cm-brand-600`; desligado = cinza com "Fora da assinatura e da
  landing page"; os travados (`CORE_MODULES`) neutros com cadeado. Toque afunda (`scale(.97)`,
  mola rápida), sem cor cheia, sem sombra, sem subir no hover. Grade `minmax(150px, 1fr)`; 2 por
  linha no celular. "Mudar valor" abre a janela só com mensalidade, dias de teste e frase. **Sem
  Destaques** (saíram na 0.342; grava `highlights: []` e a página de preços não os lê). Landing:
  a grade `st-mods` é a base (`MODULES` de `site-data.ts`) + `landingModules(off)` com o ícone em
  `PART_ICONS` do `SiteApp.tsx` (cada um com o seu movimento em `MOVES`, 0.357).

## Super Admin › Aplicativos de delivery

`platform/ChannelsPage.tsx` (`channels-admin.css`, prefixo `adm-chs`): por aplicativo, a linha de
situação (bolinha, "dentro das regras/perto do limite/fora das regras", chave e lojas) com o
`Segmented` 24 horas/7 dias/30 dias ao lado (embaixo, largura toda, no celular); os números em
`adm-grid` + `Tile` com a regra na linha de apoio (quebra em vez de cortar); a tabela de chamadas
(`cm-table`, nome em português e o rótulo técnico embaixo, bolinha no erro, resultados em `Tag`); e o
roteiro de homologação numa lista numerada (`adm-chs__step`: número em círculo, visto verde quando
feito, abre o como fazer e a observação; o próximo passo já vem aberto).

No restaurante (Aplicativos de delivery, `pages/integrations/IntegrationsPage.tsx`, `integrations.css`, refeita
na 0.198.5 porque o David achou feia): números do topo num quadro só (`intg-overview`: recebendo,
lojas, pausadas, falhas), grupo **Ligados** com um cartão largo por aplicativo com loja (`intg-ch`:
cabeçalho `ChannelHead` = logo oficial `AppLogo` + nome + situação com bolinha embaixo, cada loja em `intg-store` com situação,
último pedido, pausa e, ao lado a partir de 760px de cartão, os ajustes em interruptores
`intg-toggle` + `.switch` num quadro afundado), grupo **Ligar mais um aplicativo** (`intg-new`,
enxuto desde a 0.231.4: `ChannelHead`, uma frase curta e o botão só quando há o que fazer, "O que
funciona" no pé com linha fina; sem liberação não tem frase, e "Para liberar um aplicativo, fale
com o suporte do Comandou." aparece uma vez, à direita do título do grupo) e **Em breve** numa linha
com `AppLogo` de 20px + nome. **Logos dos aplicativos**: `features/channels/AppLogo.tsx`, arquivos
oficiais em `features/channels/logos/` (SVG/PNG no formato do ícone do app, quadrado com cantos
`0.26 × tamanho`, fundo da marca, igual no claro e no escuro); aplicativo sem logo (Open Delivery
cadastrado) mostra a inicial na cor dele. Aplicativo novo: logo oficial na pasta + linha em `LOGOS`.
Nas listas (pedidos, falhas, vínculos) segue o selo `ChannelBadge`. "O que funciona" é um
`<details>` com contador, pílulas com visto e uma frase com o que o aplicativo não oferece. A
situação nunca fala de Super Admin para o restaurante ("Ainda não liberado"). O aplicativo em que a
própria loja liga o cadastro (Keeta, 99Food, Open Delivery: `CONNECT_HERE` em
`features/channels/ConnectStore.tsx`) tem "Ligar uma loja" secondary que abre, dentro do cartão, o
formulário `intg-connect` (frase de onde achar o código, código e nome um por linha, Cancelar e
Ligar loja embaixo à direita); o erro do aplicativo aparece em português no próprio formulário.
Nome de aplicativo no meio de uma frase vai com `withArticle` (shared): "da Keeta", "na 99Food",
"do iFood"; nunca escreva "do {label}" na mão.

## Super Admin › Conversas

`platform/SupportPage.tsx` (estilos em `admin.css`, prefixos `sinbox`/`sdesk`): lista de 320 px, a
conversa e, a partir de 1280 px, a coluna do restaurante (`sdesk`: monograma, endereço, Entrar no
sistema, Ver cadastro e os detalhes). A conversa usa o `ChatPane` com `bubbles` (classes
`scx--bubbles`/`scx-thread--bubbles` em `store-chat.css`): mesmo desenho dos Chamados, as suas à
direita em `--cm-brand-50`, hora dentro do balão, dia e aviso em pílula, caixa de escrever em
pílula com botão redondo. Sem `bubbles`, o `ChatPane` segue em linha (cardápio, chat da equipe).
Chamado citado numa mensagem é o cartão `scx-ticket` (ícone de boia, número, bolinha da situação,
título). Número de avisos num item do menu: `count` no `FrameItem` (pílula `cm-rail__count` na
frente do nome no menu aberto, `cm-rail__badge` no ícone no recolhido e nas abas); a bolinha `dot`
fica para "tem novidade" sem número.

No celular (até 760 px) a caixa é uma coluna só: lista (busca, abas e conversas) na largura toda e,
ao tocar, a conversa por cima da tela. A grade de duas colunas do painel (`.adm-support .sinbox`)
fica dentro de `@media (min-width: 761px)`; regra de painel mais específica que a do
`support-inbox.css` sem esse `@media` deixava uma coluna vazia à direita no celular.

## Super Admin › Telegram (0.382)

`platform/TelegramPage.tsx` + `telegram-admin.css` (prefixo `tg-`), no lugar do WhatsApp no menu
(seção Clientes, ícone `Send`; `/whatsapp` segue abrindo, fora do menu). Sem título em cima: começa
pela linha do bot (`.tg-bot`: ícone em círculo cinza, nome com a bolinha da situação, @usuário e o
estado em cinza; à direita **um** primário, Conectar ou Cadastrar o token, e o resto `secondary`/
`ghost`), o `KeyInUse ids={['telegram']}` e os avisos (`Alert`). Embaixo, duas colunas (some para
uma até 1100 px): à esquerda Quem recebe (lista com linhas finas, liga-desliga `.switch` do
design-system em `.tg-toggle`, assuntos em pílulas `aria-pressed` cinzas, nada de cor), Avisos e
resumo, o passo a passo do BotFather (números em círculo; o passo feito fica verde suave) e os
comandos; à direita a **prévia do celular** (`.tg-phone`, presa no topo ao rolar) com a mensagem do
menu e os botões como no Telegram, em tons do painel (sem o azul do Telegram). O texto da prévia
vem da API em HTML do Telegram e é montado por `TgHtml` (só `<b>`, `<i>`, `<s>`, `<code>`; nunca
`dangerouslySetInnerHTML`). Emoji só dentro da prévia (é o conteúdo do bot), nunca nos rótulos da
tela. O QR Code de ligar o Telegram fica em fundo branco também no escuro (a câmera precisa).

## Super Admin › menu e histórico

O `NAV` de `PlatformApp.tsx` tem `section` (Clientes, Vendas, Financeiro, Sistema): no computador
vira título no menu lateral e, no celular, cada seção é um bloco na tela Mais (`menuBySection` no
`AppFrame`). Não existe tela de Auditoria nem aba Histórico do restaurante (saiu na 0.342, pedido
do David): o registro fica gravado na API (`GET /platform/audit`) e o do painel em Conta ›
**Registro do painel** (`PanelLogModal`, `ACTIONS` e `describe` em `platform/audit.tsx`). Ação
nova no `platformAudit`: dê nome e grupo em `ACTIONS` e, se tiver detalhe, um caso em
`describe`; nunca mostre id, hash ou token cru na tela. Telas com abas no mesmo endereço base
(Infraestrutura, Criações) usam `Tabs` com a rota mudando junto (`/criacoes`, `/criacoes/cadastro`
e `/criacoes/ia`; o Site virou abas de Criações na 0.342, com 3 números na aba Criações, só os
ajustes no Cadastro pelo site e, no Site com IA, a situação, 2 números, ajustes e o teste, sem
as tabelas repetidas).

O chat do sistema (`TeamChat`) fecha no Esc e num clique fora; os botões do topo abrem e fecham
(`openTeamChat(tab, { toggle: true })`). Camada por cima dele (foto ampliada, janela, menu) não
fecha o chat.

## Estoque (0.263, pedido do David: botões grandes)

Nada de botão de 30px nas telas do Estoque (`pages/stock/stock.css`, seção "botões grandes"):

- **Ações da linha** num `<td className="cm-num st-act">` com `<div className="st-actions">`: 38px
  no computador e 44px com `pointer: coarse` (vence o `.cm-table td .cm-btn` de 30px), ícone 16;
  Entrada `secondary`, o resto `ghost`. Tabela de linha clicável (Custo e preço) usa `rowClick`.
- **Topo** (`.st-head__actions`): Novo insumo, Novo recebimento, Nova unidade de compra… em
  `size="lg"` (44px, ícone 18), Tutorial na mesma altura. **Insumo aberto**: barra `.st-bar`
  (`role="group"`) com Entrada, Perda, Contar, Mudar preço e Editar em `lg secondary`.
- **Celular (até 640px):** `.st-actions` e `.st-bar` viram quadrados iguais lado a lado (colunas
  iguais, 58px, ícone 20 em cima do nome) e o `td.st-act` perde o rótulo do cartão.
- **Formulário de linhas** (Entrada, Produção): o primário fica no fim, no rodapé `.st-foot` (preso
  no pé do cartão enquanto rola, total ao lado; no celular solto e na largura toda, 48px). Nada de
  Confirmar no topo. Remover linha é `.st-remove` (38/44px).
- Abas `.st-tabs__item` 44px, chips `.st-chip` 36px (40 no celular), títulos de grupo do
  Inventário (`.st-count__title`) em cinza neutro.
- **Nomes:** Insumos, Lotes e validade, Entrada, Saída e perdas, Produção, Fichas, Unidades de
  compra (nunca "fatores" na tela), Custo e preço, Inventário. Mudou um nome: `stock/common.tsx`,
  `nav-catalog.ts`, `tours.tsx`, `ai-guide.ts` e os textos "Estoque › …" juntos.
- **Complemento sem estoque** (`stockOut` da opção): "Sem estoque" no PDV (`.picker__out`) e no
  garçom (`.wt-ie__opt-out`), "Esgotado" no cardápio do cliente; a opção fica desabilitada.
- **Celular e tablet (0.290, desenho `docs/redesign` › Estoque):** as quatro telas
  (`STOCK_GROUPS`) em pílulas no topo (`StockAreas`, dentro do `StockHead`); no celular o
  "Estoque", o título e a frase saem (o título fica só para o leitor de tela, o nome está no topo).
  Insumos é uma linha por insumo (`StockRows`: saldo · mínimo ou custo embaixo, barra do mínimo no
  que está acabando, "dura ~N dias" à direita) e, sem filtro nem busca, **Acabando** vem primeiro e
  depois "Demais insumos". As ações da linha saem: no celular Contar, Perda e **Entrada**
  (primária, por último) ficam na doca de baixo e o Novo insumo vira `secondary`; Entrada/Perda/
  Contar de um insumo ficam na tela dele (`.st-bar`). Tablet deitado: `cm-psplit` com
  `ItemDetail embedded` no painel. Notebook: a tabela de sempre. Números do topo (`st-kpis`) são 4
  numa linha ou 2 × 2 (nunca 3 + 1).
- **Insumos mais em cima (0.392):** números na faixa baixa `st-kpis--slim` (nome e valor na mesma
  linha; no celular só os dois primeiros, os outros são abas da lista), Novo insumo nas ações do
  `StockHead` e o cartão da lista sem título repetido nem frase.

## Clientes, Financeiro e Equipe no celular e tablet (0.291)

Desenho `docs/redesign` › Clientes, Financeiro e Equipe. No notebook nada muda.
- **Clientes:** os cinco números viram três no celular (2 por linha até 900 px, nunca cinco
  espremidos no tablet em pé); cartão dos aniversários `BirthdayStrip` (`cl-bstrip`: até três
  rostos, "N aniversários em 30 dias", quem é o próximo; abre Aniversários); um cliente por linha
  (`ListRow` com a foto ou as iniciais, "N pedidos · hoje", total gasto à direita); abas numa
  linha só que corre de lado (`ListToolbar tabsScroll`, exceção ao "abas quebram linha" das listas,
  porque o redesenho desenhou assim); Pedido LGPD `ghost` na barra. Tablet deitado: `cm-psplit` com
  a ficha `CustomerPanel embedded` (sem a gaveta).
- **Financeiro:** `MonthBar compact` (uma linha: setas, "Dezembro de 2026" e o período; Taxas e
  prazos e Dia de início só no ícone, com `aria-label`), abas em `PillTabs` (as mesmas pílulas do
  `AreaNav`, mas `role="tab"`, para abas que não mudam o endereço) e, em uma coluna, os próximos
  vencimentos sobem para depois das leituras.
- **Equipe** (no tablet, desde a 0.330, valem os quadrados do notebook; o que segue é só do celular):
  `TeamRows` agrupa por quem está no turno, os demais e os desativados, em **quadrados dois por
  linha** desde a 0.333 (`.team-tiles`/`.team-tile`, pedido do David): `RoleAvatar` de 48px, nome
  em até 2 linhas, papel (· você), "visto às 18:05"/"no turno desde", o que tem a receber e
  "Criar PIN" no pé. O `data-search-id="membro-…"` fica no botão que abre a ficha. Tocar abre a ficha: o `MemberCard` de
  sempre numa `Sheet` (celular e tablet em pé; a ação da ficha fecha a folha antes de abrir a
  janela dela) ou no `cm-psplit` (tablet deitado). Nos e2e, `teamMember`/`closeTeamMember` de
  `e2e/nav.ts` abrem a ficha nos dois jeitos.

## PDV sem a coluna Agora e Hoje do celular mais limpa (0.300, pedido do David)

- **Quadro do PDV no notebook:** só as quatro etapas (a coluna "Agora" da 0.288 saiu). Pedido de
  cancelamento é o aviso `pdv-chip--alert` no cabeçalho de Pedidos (abre o primeiro); mesa
  chamando e Pix da mesa voltam para a faixa `.tcall` do topo; atraso é a pílula vermelha do
  cartão. Não traga a coluna de volta sem pedido.
- **Hoje no celular** (`TodayPhone`, `today--phone`): data pequena e "Boa noite, nome" em 26 px,
  sem a logo; Loja e Caixa em dois botões que dividem a largura (`today__status`, nunca rolando
  de lado; "Caixa aberto" curto, o nome do caixa no `title`); `NeedsYou limit={3}` (os três mais
  urgentes e "Ver mais N"); "Pedidos agora" com "Ver todos" e as etapas centradas (zero em cinza);
  "Vendas de hoje" num cartão simples (número grande, tendência em pílula e "N pedidos · ticket
  médio" numa linha). Tempo longo em dias: `ageText` dá "4 d" depois de 24 h. As vendas vêm de
  `/reports/sales` com `from`/`to` em ISO com hora (meia-noite até agora, contra o mesmo trecho
  da semana passada); só a data ("2026-12-01") a API recusa e o cartão ficava em "—" (0.300.1).

## Ajustes finos de 01/12 (0.299)

- **Acrescentar item no pedido** (`OrderEditor`; refeito na 0.300, pedido do David): o campo
  (44 px, tracejado) ganha no foco a borda da marca, o anel `--cm-focus` e um fundo de 6% da
  marca (`--cm-focus` é sombra, nunca use como cor de borda). O cardápio vem em cartões deitados
  (`oed__grid`, `minmax(220px, 1fr)`, uma coluna no celular): foto de 56 px à esquerda, nome em
  2 linhas e o preço logo embaixo (alinhado à esquerda), + redondo no canto que enche na cor da
  marca no hover. Categorias em pílulas em cima e "Esconder"; a busca filtra os mesmos cartões.
  **0.359.2 (08/12, "não precisar rolar para aparecer o Pronto"):** o Subtotal e o **Pronto**
  (primário, 140 px) vão por portal para o rodapé fixo da gaveta/janela (`footTarget` =
  `.od-foot--edit` do `OrderDetailModal`), em qualquer tamanho; o cardápio já abre aberto, sem
  `max-height` nem `overflow`/`overscroll-behavior` na grade (rola junto com a gaveta; o `contain`
  numa grade sem nada para rolar segurava a roda do mouse, 0.359.4), a observação do pedido
  fica antes dele e o carregamento são cartões `oed__tile--ghost` com `Bone` no lugar dos produtos
  (nunca um esqueleto dentro do campo de busca). Ao abrir, o bloco sobe para o topo.
- **Mesa ocupada no PDV** (`SalonTabCard`; refeito na 0.300, pedido do David: "disposição, cor
  e símbolos"): em cima o nome com a bolinha, o tempo aberto num chip com relógio
  (`pdv-tabcard__time`) e o ⋮; no meio o total em `--cm-text-lg`; embaixo "Comanda N · cliente"
  e, à direita, Imprimir (ícone) e **Receber** (carteira + nome, verde do dinheiro,
  `pdv-tabcard__pay`; só a carteira com menos de 214 px de conteúdo). Ver pedidos é tocar no
  cartão (o ícone de lista saiu). No ⋮, "Receber e fechar" fica num grupo próprio em verde
  (`data-pay`), nunca vermelho. Mesa livre: tracejada, sem fundo, nome apagado, "Livre" e o +
  de abrir no canto (verde no hover). Cartão com menos de 170 px de conteúdo: só o ⋮.
- **Melhorar a foto**: retoque caprichado e natural (faixas no `melhorar-foto.md`) mais nitidez
  leve (`sharpenPixels`); fundo bagunçado ou escuro já pede a "Foto profissional" (IA de imagem:
  fundo novo e luz de estúdio, o mesmo prato), que aparece escolhida para comparar.
- **Agenda pessoal** (notebook e tablet): sem o painel do lado; Criar no fim da barra e a faixa
  `ag-tagbar` (tags em pílulas que filtram, Nova tag, ajustes e Lembretes no WhatsApp à direita).
  O calendário para pular de data ficou só na folha do celular.

## Telas da equipe com mais espaço (0.392)

- **Menu preso a um botão:** `PopupMenu` (`design-system/popup-menu.tsx`, `.cm-popmenu`), usado nos
  três pontinhos da comanda e no Mais do Salão. Não monte outro menu à mão.
- **PDV:** `readSalonOpen` decide se o Salão abre: a última escolha do aparelho
  (`cm.pdv.salonOpen`); sem escolha, recolhido em notebook de até 860 px de altura
  (`SHORT_NOTEBOOK`). Recolhido, a busca que acha mesa ou comanda mostra a grade (`salonShown`).
- **Salão:** Personalizar mesas, QR das mesas e Garçons moram no Mais (`.salon__setup`; três
  pontinhos no topo do celular e do tablet). Abas e ações numa linha a partir de 1280 px (até 1340
  Tutorial e Histórico ficam só com o ícone). Não volte a pôr esses três soltos.
- **Cozinha:** coluna de até 420 px: quantidade só do tamanho do número, item pronto com reabrir ao
  lado sem o visto e a impressora na ponta da segunda linha.
- **Calendário dos Relatórios:** `DayMoney` separa "R$", valor e "mil"; no celular o "R$" sai e o
  "mil" desce de linha. Conferir em 320 px.

## Tudo do notebook no iPad e no celular (0.298, pedido do David)

"Tudo o que tem no notebook tem que ter no iPad e no celular, só nas proporções mais adequadas."
Tela, aba ou ação nova no notebook já nasce com o caminho no tablet e no celular (pode morar no
detalhe, numa folha ou no Menu, mas tem que existir). Conferência: abrir todas as telas nos três
tamanhos e comparar links e botões (o que muda é o jeito de mostrar, não o que dá para fazer).

- **Caixa:** no celular e no tablet a linha do tempo é lista (`CashMoves`, 64 px; venda e estorno
  abrem o pedido, que tem Imprimir e NFC-e), as Sessões recentes são `ListRow` e o "Este terminal /
  Todos os caixas" aparece quando há mais de um terminal.
- **Salão:** Mesas, Comandas, Delivery e Para levar ("Levar" no celular) no seletor de cima,
  cada uma do tamanho do nome; o número das Mesas é o das ocupadas, como no notebook.
- **Nova venda no iPad em pé:** painel da direita com no mínimo 340 px e uma coluna que encolhe
  (`minmax(0, 1fr)`); campo de busca com `width: 100%` para não empurrar o painel.
- **Chamados e Recebimentos:** lista em linhas (`ListRow`) e, de 861 px, o chamado ou o
  recebimento abre ao lado (`embedded`, sem o voltar). **WhatsApp** no iPad deitado: conexão e
  mensagens lado a lado, avisos embaixo.

## Revisão do celular e itens com API (0.297)

- **Toque:** com `pointer: coarse`, `cm-seg__item`, `slide-tabs__tab`, `kds-tab`, `rp-chip`, a
  busca/ordem das listas (`--cm-touch`) e os botões do Salão crescem para 44/48 px; pílulas
  pequenas (`lv-chip`, `rv-tag`, `wa-chip`, `ai-pay__chip`, `pv-add-btn`, `kds-card__print`,
  `link-btn`) mantêm o desenho e ganham área de toque invisível (`::after` com `inset: -7px -3px`,
  em `components.css`; pílula nova pequena entra nessa lista). Ícones do topo: 44 × 44.
- **Um laranja por tela:** Fiscal › Configuração (Ligar emissão é `secondary`) e Impressão (Baixar
  só é primário com o hero no topo, sem computador).
- **Equipe:** "No turno agora" = `workingSince` (primeiro uso do dia, de `staff_workdays`, no
  `GET /users`) e visto nas últimas 4 h; "Fora do turno" o resto.
- **Impressão:** `POST /printing/jobs/retarget` (`from`, `to`, `printing:manage`) muda o destino do
  que ainda está na fila (`queued`, sem computador); o aviso de impressora desligada mostra "Mandar
  para a <impressora ligada>" (`queueMoves`: a principal ligada, senão a primeira ligada).

## Loja online, Impressão e Inventário (0.296)

- **Loja online, celular:** sem as abas; a `StoreStatus` e as seções em lista (`STORE_SECTIONS`:
  nome e o que tem dentro), cada uma abrindo por dentro (`?secao=aparencia` etc.; o voltar do topo
  volta para a lista). **901–1180 px:** a prévia do cardápio volta ao lado numa coluna de 300 px,
  com o iframe em 390 px e `scale(0.718)` (o cardápio nunca é desenhado mais estreito).
- **Impressão, tablet:** computadores e fila em `.print-pair` lado a lado.
- **Inventário, tablet:** a contagem do grupo em duas colunas.
- **Chamados:** coluna sem `border-top` colorido (faixa no topo é proibida); a cor fica na
  bolinha.

## Cardápio no iPad, Reservas e Agenda no celular (0.295)

- **Cardápio, tablet deitado:** `ItemsTab` vira `cm-psplit`: itens em `ListRow` (`mn-row`: foto
  44 px, "R$ · estoque", interruptor "à venda" na ação) e o `ItemEditor embedded` no painel (sem
  o voltar nem o Tutorial; o Salvar segue no topo do painel). As categorias saem da coluna
  (`menu-grid[data-split]`) e ficam no filtro da lista.
- **Reservas e Agenda, celular:** o Mês mostra a `WeekStrip` (`pages/agenda/WeekStrip.tsx`: sete
  dias com a contagem, o escolhido cheio em `--cm-text`, hoje com o número laranja, setas da
  semana) e a lista do dia embaixo; "Ver o mês inteiro" abre a grade, e escolher um dia nela volta
  para a faixa. Nas Reservas, a linha "Hoje · N reservas · N pessoas" (`daySummary`).
- **Painel ao lado (`cm-psplit__panel`):** a pilha de dentro usa `grid-auto-rows: max-content`;
  sem isso, peça com rolagem de lado (abas `cm-seg`) encolhia para 6 px.

## Decisões do David de 01/12 (0.294)

- **Topo do celular:** IA e Chat **não** ficam no topo das telas (`.cm-frame__top .tc-top` some até
  640 px); moram nos blocos da tela Menu, no grupo Conversas ("Perguntar à IA", "Conversas" com
  o número, "Mensagens de clientes"). Sinal e impressora só aparecem com problema. O topo fica
  com "‹ nome da tela", busca e sino.
- **Tutorial:** some no celular (`.tour-btn` em `shell.css`); a apresentação fica em Conta ›
  Rever apresentação. Topo de tela que só tinha o Tutorial vira só leitor de tela.
- **Toque:** `--cm-control` é 44 px com `pointer: coarse` e 48 px no tablet (junto com
  `--cm-touch`); `.cm-btn--sm` acompanha no toque. Com mouse, 38/30 px de sempre.
- **Fechar o caixa às cegas:** o David ainda não decidiu; o fechamento segue como está.

## Ajustes, Impressão e Menu no celular e tablet (0.293)

- **Ajustes** (`SettingsPage`): fora do notebook, `SettingsIndex` em três grupos (Restaurante,
  Ligações com outros sistemas, Este aparelho), cada linha com como está ("20 mesas · taxa de
  10%", "Caixa principal (aberto)", nomes dos setores). Setores, mesas, caixas e o aparelho abrem
  por dentro pelo endereço (`?secao=setores|mesas|caixas|aparelho`; `?foco=secao-…` da busca
  também abre a certa, `sectionOf`); Loja online, Pix e as ligações vão para a tela delas, só para
  quem tem a permissão do menu. Tablet deitado: índice e ajuste lado a lado (`cm-psplit`). Sem
  gerente, a linha do cadeado "Só gerentes mudam estes cadastros" no lugar do aviso azul.
- **Menu** (tela `/mais`): o bloco da área mostra a situação agora (`status` do `FrameItem`/
  `FrameLink`, `AreaStatus`: texto + bolinha `ok` verde, `warn` âmbar, `bad` vermelha) no lugar
  da linha fixa (`hint`). Os números saem de `useAreaStatus` (`features/shell/nav-counts.ts`), que só
  busca com o Menu aberto fora do notebook e fora do exemplo do site. Área nova com situação: uma
  chamada ali e a chave do caminho.
- **Impressão:** busca da fila só "Pesquisar" (o que acha no `title`/`aria-label`) e botões de
  impressoras e fila com 44 px em `pointer: coarse`.

## Relatórios no celular e tablet (0.292)

Visões (Relatórios, Análise, Cardápio online, Calendário, Dia) em `PillTabs`; na visão Relatórios,
`MonthSummary` (setas do mês e quatro números: faturamento com a comparação, resultado, lucro
bruto e despesas pagas, lidos por `useMonthCalendar`) e o catálogo em linhas (`ReportCatalog
rows`: nome e o que mostra em até duas linhas, seta à direita). Tablet deitado: `cm-psplit` com
`ReportDocView embedded` (sem o voltar). Números de relatório (`rp-kpis`) são uma faixa só com
linha fina, em todos os tamanhos: nada de `cm-card` por número nem cartão laranja de destaque.

## Fiscal (0.290, celular e tablet)

Desenho `docs/redesign` › Fiscal. No notebook nada muda (tabela, submenu no menu lateral).
- `FiscalHead` sem "voltar" (as listas) desenha fora do notebook as pílulas `FiscalAreas`
  (NFC-e, NF-e, Recebidas, Inutilização e, com `fiscal:manage`, Padrões e Configuração), a linha
  da situação (`fi-statusline`: bolinha verde em produção, âmbar em teste, cinza desligada;
  "NFC-e em produção · emissão automática ligada") e o aviso do certificado A1 a 45 dias de
  vencer (`Alert`). No celular o título e a frase saem como no Estoque.
- NFC-e/NF-e: `NeedsYou` com recusada/erro (**Corrigir**) e contingência que a SEFAZ não recebeu
  (**Ver**), regras puras em `fiscalNeeds`; o dia em três números (`fi-day`, `fiscalDay`:
  emitidas hoje, em notas, em contingência); uma nota por linha (`fi-lrow`: "NFC-e 1204 · #18511",
  venda · hora · cliente, valor e a situação à direita). Sem "Atualizar" (tempo real). Tablet
  deitado: `cm-psplit` com `DocumentDetail embedded` (título `h2`, sem voltar nem Tutorial).
- Toque: botões e os passos "O que falta para emitir" com 44/40 px em `pointer: coarse`.

## Antes de entregar

Veja a tela em claro e escuro (o site, só claro), no notebook e em 390px, com os prints do
Playwright ou no navegador do Claude Code apontando para o Vite local (passo a passo na skill
`comandou-projeto`).

## Telas sem título visível (0.226.1)

As telas do app do restaurante não mostram o nome da tela nem frase de explicação no topo (o
nome já está no menu): o conteúdo começa logo abaixo da barra. Toda tela mantém um
`<h1 className="page-title cm-sr-only">Nome</h1>` (leitor de tela e testes e2e usam), o botão
Tutorial vai à direita, junto das ações (`.page-head > .tour-btn` ganha `margin-left: auto`; sem
linha de ações, entra nas ações do primeiro cartão, como na Impressão). Abas da tela sobem para a
mesma linha das ações (Salão, Loja online, Cardápio); no celular descem para baixo delas. Explicação curta de aba vira `title` da aba. Exceções que mantêm título:
Estoque e Fiscal (subtelas com trilha e voltar), Ajustes, Assinatura e Novidades. A lista de
Pedidos estica o cartão até o pé da janela (`.cm-frame__content:has(> .ord-board)`).
**Cozinha (0.231.1):** as abas por tipo de pedido (`.kds-tabs`) moram dentro da barra `.kds-bar`,
entre o nome e os contadores, tudo numa linha. A decisão é pela largura da própria tela da cozinha
(`container: kds` no `.kds-root`, com ou sem o menu do lado): até 1399px as abas descem para a
segunda linha; até 759px os contadores também descem e as abas ficam na terceira.

## Teclado do celular nas conversas (0.228.2)

Com o teclado aberto (`html.cm-kb-open`, de `design-system/viewport.ts`) nenhum menu de baixo
aparece: abas do chat (`.tc-tabs`, em `chat.css`), `.cm-tabbar`, `.wt-tabs`, `.dnav` e `.mnav`
(`base.css`). Menu de baixo novo entra nessa lista. Conversa nova presa à tela no celular entra em
`CHAT` de `viewport.ts`: ao tocar no campo, ela já encolhe para o tamanho previsto do teclado (o
último medido no aparelho, guardado em `cm-kb-h`), e o iPhone não empurra a tela para cima.

## Rolagem elástica e puxar para recarregar no celular (0.228.5; mola nativa desde a 0.369)

**Efeito de mola das pontas é sempre o do próprio aparelho** (pedido do David, 08/12: "não tem o
efeito de mola que puxa pra cima e pra baixo, reveja em todo o sistema"): no celular e no tablet
(`(hover: none) and (pointer: coarse)`) o painel da moldura (`.cm-frame__panel`, `app-frame.css`)
e as páginas sem moldura (`base.css`, também no app instalado) ficam com
`overscroll-behavior-y: contain`, nunca `none`. O `pull-refresh.ts` só imita a mola onde o
aparelho não faz (caixa com `none` ou tela curta que não rola, `scrollBox`) e, por cima da mola
nativa, só mostra a bolinha do **puxar no topo e soltar para recarregar** (`nativeBounce`: sem
`preventDefault` e sem mexer no conteúdo enquanto o dedo puxa; ao soltar armado, o conteúdo desce
um pouco para a bolinha girar). A imitação com transform deixava a mola fraca no iPhone.
**Cardápio do cliente no navegador** (`sf-root`): `auto` (`storefront.css`); no app instalado,
`contain` de `base.css` + a bolinha.
**Nunca `touch-action: pan-y` (nem outro valor) no painel ou em quem rola a tela:** no iPhone ele
tirava o elástico das telas de dentro (Super Admin, 0.345). O "puxar da borda esquerda para
voltar" (`screen-stack.ts`) usa eventos de toque com `preventDefault` quando o gesto vira de lado,
não eventos de ponteiro. Caixa nova que rola por dentro: `overscroll-behavior: contain` (estica e
não leva a página), nunca `none`, a não ser que a tela precise ficar parada (conversa aberta).
Tela que trava a página: regra com `html.<classe>` já ganha da de base.css (ela vai em `:where`).

## Conversa com o assistente de IA (0.273)

`AiTab` em `features/chat/Tabs.tsx` (classes `tc-ai__*` em `chat.css`), pedido do David: "melhore a
identação, aumente um pouco para a horizontal, coloque a minha foto e a dele". A janela do botão IA
tem 560px no computador (era 460) e a conversa 24px de folga dos lados (16px no celular). Cada
mensagem é um `tc-ai__turn`: foto de 36px (32px no celular), nome + hora em cima (`tc-ai__meta`) e o
texto no mesmo recuo do nome. A sua pergunta fica à direita, com a sua foto (`MyPhoto`, iniciais
sem foto) e num balão `--cm-chat-mine`; a resposta do Comandinho fica à esquerda, com o panda num
círculo branco de linha fina (`tc-ai__bot`) e o texto corrido, sem balão (resposta longa lê melhor
assim). Com o chat ampliado a conversa fica numa coluna de 760px no meio (`tc-ai__thread`). Nunca
volte com o "VO" (iniciais de "Você") nem com o panda solto sem círculo.

## IA do layout de impressão (0.233; refeita na 0.274)

Conversa no canto da tela, pedido do David (`features/printing/PrintTemplates.tsx`, classes `tpl-ai-fab` e
`tpl-ai-dock` em `pages/printing/printing.css`). Fechada é uma pílula laranja "Montar o papel com IA" presa
no canto de baixo à direita (no celular, acima da barra de abas); aberta é uma janela solta de
400px com cabeçalho (ícone, nome da IA, "Mudando: <papel>" e fechar), a conversa e o campo
embaixo. Vai pelo `createPortal` no `body` (z 50: acima do conteúdo, abaixo das janelas). Nunca
esconda a conversa quando a IA está desligada: ela abre dizendo o porquê.

**0.274 (pedido do David: "antes de enviar, coloque no chat qual modelo quero modificar"; "mude em
tempo real na prévia, não precisa aparecer a foto do cupom no chat"):**
- A conversa começa perguntando o papel: lista dos quatro (`tpl-ai__papers`, nome + uma linha do
  que é, "aberto no editor" no atual). Sem papel escolhido não há campo de pedir. Escolhido, o
  papel vira a pílula "Mudando: <papel>" em cima do campo (tocar troca, grade compacta de dois) e
  uma marca "Papel: …" no meio da conversa (`tpl-ai__divider`); a aba do editor e o papel da
  conversa andam juntos.
- **Nada de papel desenhado na conversa.** A mudança aparece só na aba Prévia, com as linhas que
  mudaram piscando (`.paper-text__flash`: linha inteira, laranja suave a 30% que some em 2 s, em
  `app/ops.css`), e a tela rola até a primeira linha que mudou. A mensagem da IA traz uma linha do
  que mudou (ou "não aparece no pedido da prévia") e Salvar (secondary) + Desfazer (ghost), depois
  Refazer; salvo vira texto verde. Sem toast (ele cairia em cima da conversa).
- Prévia em tempo real ao digitar (0,35 s), com "Com o último pedido (#N)" em cima e o spinner
  pequeno enquanto atualiza; erro no modelo deixa a última prévia boa apagada (opacidade fixa).
  Papel não salvo: bolinha âmbar na aba e ao lado do Salvar ("Não salvo: …"); Salvar só acende
  com mudança. Sem botão "Ver prévia".
- **Pílula do Salvar no canto** (0.300, pedido do David: "algo mais minimalista e pequeno no
  canto da tela"; substitui a barra larga da 0.299.1): `.tpl-save` mora no `<body>` (portal),
  fixa no canto de baixo à direita (acima da barra de abas no celular), e só aparece com mudança
  não salva: bolinha âmbar + "Não salvo" (dica no `title`), **Descartar** (ghost, volta ao
  salvo e entra no Desfazer) e **Salvar** (`aria-label` "Salvar modelo"); depois de salvar mostra
  "Modelo salvo" por 3 s e some. A altura + 12 px vai para `--tpl-bar-h` e o botão da IA sobe esse
  tanto. Conversa da IA aberta: no notebook a pílula fica à esquerda dela; abaixo de 1100 px, em
  cima da folha. Teclado aberto no celular: some. "Voltar ao padrão" é o botãozinho ao lado do
  selo "personalizado" (`print-tpl__reset`).
- No computador largo (≥ 1100px) a tela abre espaço para a conversa (`html.tpl-ai-open` dá
  `padding-right` ao `.cm-frame__content`): a prévia nunca fica atrás dela. Abaixo disso é uma
  folha embaixo (46dvh, até 640px no tablet, centrada; botão para diminuir), a página ganha folga
  embaixo e `scroll-padding-bottom` no `.cm-frame__panel` para a linha que mudou parar acima da
  folha; teclado aberto (`cm-kb-open`) leva a folha para cima dele. No celular a prévia vem antes do
  código (`order: -1`) e as 42 colunas cabem na largura (a letra encolhe até 9px).

## Editor visual dos modelos de impressão (0.278)

Pedido do David: "tipo um Canva para cada modelo" (`features/printing/VisualEditor.tsx`,
`print-visual.css`, prefixo `pv-`). A aba tem, na mesma linha, o `Segmented` dos papéis e o do
jeito de editar (**Visual** | **Código**, um só para os quatro papéis). No Visual a área mede a si
mesma (`container: pv`): **estilos prontos** numa faixa em cima (cartão com a miniatura do papel
`pv-mini`, nome e uma linha); embaixo três colunas a partir de 1041px de contêiner (partes do papel
| barra + papel | ajustes da parte), as laterais presas no topo e a lista rolando por dentro; até
1040px o papel fica à esquerda e ajustes + partes à direita (sem prender); até 680px uma coluna
(papel, ajustes, estilos, partes) e a barra numa linha só que corre de lado. O **papel** é o da
prévia de verdade (`.print-tpl__paper`, 14px no computador; no celular a letra encolhe para as 42
colunas caberem): cada parte é um bloco que se toca (`pv-blk`: contorno tracejado laranja no
hover, contorno de 2px e fundo laranja a 7% na escolhida, com a etiqueta do nome em cima à
direita). A **barra** (`pv-bar`, presa no topo, linha fina e `--cm-shadow-sm`) tem grupos
separados por traço vertical: Normal/Grande, negrito (travado na grande, que já é negrito),
maiúsculas, alinhamento, o desenho da linha num `select` monoespaçado, subir/descer/duplicar/tirar
e, no fim, Desfazer/Refazer; botão ligado = fundo laranja a 15% com texto `--cm-brand-700`. A
**lista** (`pv-row`) tem alça de arrastar, ícone solto, nome + resumo de uma linha ("Não aparece
neste pedido", "Escondido") e o olho. Liga/desliga das opções é o `pv-switch` próprio (o
`.switch` comum mora em `design-system/components.css` desde a 0.290). Nada de escolher fonte: a térmica tem uma letra só, e
a tela diz isso no pé dos ajustes. Modelo feito no código abre no Visual como está (`VisualStart`:
aviso azul, estilos prontos para começar, "Voltar aos blocos do visual" quando dá, e "Continuar no
código").

## Chat em balões (0.249)

Pedido do David: tudo no jeito do WhatsApp. Uma regra só de balão (`features/store-chat/store-chat.css`, classes `scx-*`) vale no Suporte, Clientes, cardápio, Super Admin › Conversas e no chat da equipe (`ConversationView.tsx`, extras `tcm*` em `chat.css`): as suas à direita (`--cm-chat-mine`), as dos outros à esquerda (`--cm-chat-other`), na largura toda sobre `--cm-chat-wall` (tokens nos dois blocos de `tokens.css`); sequência da mesma pessoa em até 3 min junta (`features/chat/bubbles.ts`, `runInfo`); hora e risquinhos dentro do balão; só emoji (até 3, `emojiCount`) grande e sem balão; efeito só no que acabou de chegar (`useFreshKeys`) e chave fixa da mensagem enviada (não pisca nem anima duas vezes). Mandar nunca trava o campo: a mensagem aparece na hora, sai na ordem escrita e, se falhar, fica com "Tentar de novo". Em grupo/canal, nome e avatar na cor da pessoa (`avatarColors`). O **Mural** (`features/chat/Mural.tsx`, `tm-*`) é feed de rede social: cartão de escrever no topo, recado com foto na largura do cartão, reações, Reagir/Comentar e comentários em balão (API `chat_post_comments`, migração 0120). Super Admin › Conversas: dados do restaurante só abrem pelo nome ou pelo botão do topo (`cm-admin-support-details`).

## Cardápio do cliente: feed, comentários, pontos e perfil (0.307)

- **Posts do cardápio** (`community/MenuPosts.tsx`, `menu-posts.css`): sem posts no feed (e
  depois do último), os itens com foto viram posts da loja (`menuPosts`: destaques primeiro, depois
  um de cada categoria por vez). Coração = Favoritos (`toggleFav`), toque duplo favorita, preço na
  foto, "Adicionar" cheio na linha dos botões. Nada vai ao servidor.
- **Perfil da loja** `/pedir/loja`: logo com anel em `conic-gradient` (cores da loja), 3 números,
  aberto/fechado com a bolinha pulsando, botões, bolinhas das categorias filtrando a grade 3×.
  O nome da loja em qualquer post dela leva para cá (`useAuthorLink`).
- **Comentários** (`community/Comments.tsx`): no feed, o balão abre `CommentsSheet` (Modal que
  vira folha no celular, 78dvh, campo de comentar no rodapé); a folha monta só no primeiro toque.
  Nunca abrir o post com o morph a partir de um botão pequeno: a foto "pula para cima".
- **Pontos**: sem nome do cliente no topo. Saldo grande com `CountUp`, PIN em 4 dígitos
  (`loy-pin2`). Prêmios = `RewardTiles` (`loy-tiles`, RAM `minmax(150px,1fr)`): liberado tem a
  borda girando (`@property --loy-a`) e "Resgatar"; o toque resgata (`setPendingReward` + produto
  na sacola) com o visto e o confete; bloqueado treme e mostra a barra.
- **PIN do balcão** = 4 últimos do celular (`api/src/loyalty/pin.ts`); mesmo final em dois
  clientes devolve 409 `pin_ambiguous` com a lista e a tela mostra `PinChoiceList`.
- **Meus dados** (`profile.css`): foto grande com anel, campos em cartões com ícone colorido
  (`pf-field__icon[data-c]`), sem frases de ajuda; o Salvar sobe do pé só com mudança.
- **Pedido aberto no celular**: o cartão do status estica (`flex: 1`, fundo na cor `--tone`),
  o resumo fica do tamanho dos itens. Nada de animar opacidade nessa tela (teste confere), e
  nenhuma animação infinita pode mexer em opacidade no cardápio (`motion.test.tsx`).

### Cartão do item na Nova venda (0.307.1)

- `.nsale__prod-text` usa `grid-template-columns: minmax(0, 1fr)`: sem isso o `<input>` da observação impõe a largura natural (~250px) e o texto passa por baixo da lixeira. Toda coluna de grade com campo dentro precisa de `minmax(0, 1fr)`.
- No cartão (container ≤480px) a lixeira sobe 7px para ficar no meio da linha do nome, e a observação vai até a borda do cartão (`width: calc(100% + 36px + var(--cm-space-2))`), alinhada com o total.

### Cardápio do cliente no notebook e no tablet (0.308)

- Menu lateral (`Shell.tsx › SideBar`): ícone de cada aba numa caixa de 36px (`.sf-side__ico`), aba aberta com a caixa na cor da loja. A aba da conta não entra na lista: vira a foto do cliente no pé (`.sf-side__me`, "Ver perfil"). Sem o bloco da moto no pé.
- Tablet (`TopBar`): a conta é a foto redonda no canto, depois da sacola (`.sf-appbar__me`).
- Sacola ao lado do cardápio (`CartPanel`): sem Entrega/Retirada; a escolha mora no "Como você vai pedir?" do meio.
- Início no notebook: `.so--feed .sf-wrap` até 1280px, feed 680px e "Em alta" até 400px, bolinhas de 84px.
- Perfil (`MeScreen`): tablet e notebook usam `.me-dh` (foto grande à esquerda; @, botões e ícones numa linha; números com a palavra ao lado). Com 1360px ou mais, o menu da conta (`DrawerBody inline`) fica aberto ao lado (`.me-desk` / `.me-side`) e o ☰ some.

### Finalizar pedido e avaliações como comentários (0.309)

- Finalizar pedido (`CartScreen` + `checkout.css`): sem abas Entrega/Retirada (a escolha é do "Como você vai pedir?"). Topo = `.ck-hero[data-mode]` (ícone, tempo e `PhotoStack` dos itens). Cartões `.ck-card` numerados por `counter(ck)`, entrando em sequência; pagamento em `.ck-pays` (quadradinhos com ícone e visto). `.checkout` usa `minmax(0, 1fr)`. iPad em pé (700–899px): rodapé em 2 colunas; ≥900px mostra `.ck-sumitems`.
- Avaliação de item = comentário (`community/ItemComments.tsx`): `useItemReviews` (cache por item), `ReviewComment` (linha `cy-cm` com `ic-stars` ao lado do nome e "Pediu este item"), `ReviewCompose` (5 estrelas em cima do `cy-compose`; sem nota, `ic-shake`), `ItemCommentsSheet` (Modal `cy-cmsheet`, nota média no topo) e `ItemCommentsPreview` (o mais curtido + "Ver os N comentários", busca só com o post perto da tela). A tela do item usa a mesma linha.

### Toques, fotos e folhas no cardápio (0.310)

- Troca de tela com View Transition (`community/motion.ts › go`): toque durante a animação encerra a transição (`skipTransition`) e é repetido no elemento embaixo do dedo (`replayTap`). Nunca deixar um toque se perder.
- Toque na foto que abre algo abre na hora; toque duplo só em post de cliente (curtir). O post do item (`MenuPostCard`) não espera.
- Folha (`Modal`) aberta de dentro de um cartão do feed vai por `createPortal(…, document.body)`: dentro do `article` animado, o post de baixo desenhava por cima no iPhone.
- Fotos: cartão 320/640, foto grande `w={1080}` (`?w=1080`, migração 0143), original só no zoom. `eager` ganha `fetchPriority="high"`.
- Finalizar pedido: `.ck-hero__strip` com os itens (`.ck-hi`: foto 76px, quantidade, preço); endereço `.ck-addr` com os campos num painel (`--cm-surface-sunken`) e número + bairro na mesma linha no celular.
- "O que menos gostou" do post é texto livre (`dislikedText`, até 200); só as marcações da loja viram barras no item.

### Cupom só no Finalizar pedido (0.311)

- Não existe mais aba, página ou atalho de cupons no cardápio do cliente (`/pedir/cupons` redireciona para a sacola). O cupom mora só no `CouponCheckout` (`CouponScreens.tsx`): campo do código + `.ck-coupon__list` com os cupons da loja (`.ck-tk`, tíquete tracejado na cor da loja, toque aplica).
- Cupom valeu: `.ck-coupon__chip[data-cheer]` (pulo `ck-cp-pop`, selo verde girando `ck-cp-seal`, brilho `::after`, confetes `.ck-coupon__burst`). A festa roda uma vez por código (`cheered` ref): conferir de novo ao mudar a sacola não repete. Erro = `ck-cp-shake`. Tudo some com `prefers-reduced-motion`.
- Enquanto confere de novo com um desconto já valendo, o tíquete continua verde (`couponApplied`), sem piscar.

### Toques, checkout e mapa (0.312)

- Puxar para atualizar (`pull-refresh.ts`): o gesto só começa depois de `TAP_SLOP` (16 px) e nunca nos menus de baixo (`.mnav, .cm-tabbar, .wt-tabs, .dnav`). Com 8 px o `preventDefault` do touchmove cancelava o toque no iPhone e era preciso tocar duas vezes. Nenhum gesto pode chamar `preventDefault` num movimento que o iPhone ainda conta como toque.
- `MagicNav`: a aba tocada acende na hora (`pressed`); o roteador desenha a tela nova como transição e a resposta não pode esperar por ela.
- Janelas (`useLiquidDialog`): ao fechar, o campo focado perde o foco já no começo da saída e a rolagem da página volta para onde estava quando a janela abriu (mesmo caminho).
- Finalizar pedido: `CheckoutModes` (`OrderMode.tsx`) no topo, segmentado com o fundo `.ck-modes__thumb` deslizando (`--k`) na cor de cada forma (laranja, verde-água, roxo).
- `AddressPin`: com ponto salvo, nasce travado (`data-locked`, cadeado no canto, sem arrastar o mapa nem o pino) e se reajusta sozinho com `ResizeObserver` + `invalidateSize`. "Ajustar o ponto" destrava.
- Sacola: foto + nome do item são um link (`.bag__go`, `.sf-cart__go`) para `/pedir/produto/:id`.
- Perfil no celular: `.me-shorts .gk-short` com `flex: 1 1 0` e o círculo pela largura (`cqi`).

### Cardápio rede social padrão, cadastro em etapas e conta do PDV (0.313)

- O cardápio rede social é o único modelo: sem `socialHome` nos ajustes da loja nem `enabled` na comunidade (migração 0144). `socialHomeOn(menu)` = `!menu.table`; a mesa (QR) continua no cardápio direto.
- Comunidade no admin (`CommunityPanel › SettingsTab`): `.cya-hero` com resumo em chips e ajustes em `.cya-tile[data-on]` (ícone, texto e chave), agrupados em Cards.
- Cadastro do cliente (0.353, pedido do David: "etapas curtas e claras"): a conta nasce com celular (código do WhatsApp) e nome e vai para `/pedir/conta/completar` (`SignupSteps.tsx`, `signup-steps.css`): E-mail → Aniversário → Endereço (só com entrega e fora da mesa) → Pronto, começando no primeiro que falta. Barra única `SignupProgress` (`SignupProgress.tsx`: "Etapa 3 de 5" + nome da etapa, segmentos `.su-progress__bar` cheios na cor da loja, o atual pela metade; a mesma barra aparece no "Como podemos te chamar?" do login). E-mail com o porquê (`.su-why`: entra na conta e recupera a senha). Boas-vindas "Bem-vindo, {nome}!" com `WelcomePoints` (`.su-loy`: regra dos pontos e a primeira recompensa, só com fidelidade). Etapa opcional: o botão principal vira "Continuar sem…" quando vazio, "Pular" só aparece com algo escrito, e "Depois" no topo sai. Pronto: confete, resumo `.su-sum` (Alterar/Adicionar) e o botão volta para onde o cliente estava (sacola com `checkout`, reserva, mesa ou a tela anterior). **Nada cresce nem esmaece ao entrar** (pedido do David): etapas entram só deslizando (`su-in`, `translateX`), sem `scale`/`opacity`; o confete sai e encolhe só com transform (o teste `SignupProgress.test.tsx` lê o CSS). Conferido em 375, 414 e tablet. Faltando e-mail, aniversário ou endereço, o perfil mostra `.me-complete` (anel de progresso). CPF fica em Meus dados e na sacola, fora do cadastro.
- Conta do PDV (`CloseBill`): taxa de serviço, frete e desconto usam o mesmo `UnitSwitch` (R$/%); trocar a unidade converte o valor. Sem valor no pedido, a mesa recebe a taxa de `/salon/settings` e a entrega a taxa de `/store/settings` (`useBillDefaults`). CPF na nota é `.cb-doc` que abre e fecha (`grid-template-rows` 0fr→1fr, `inert` fechado).
- Prévia do site (`sandbox/store-preview.tsx`) abre em `/pedir/cardapio`: `/pedir` agora é o feed, e a prévia precisa mostrar os itens criados na conversa (0.313.1).
- E-mail do sistema só pela fila própria (`MailService.enqueue/send`, Super Admin › E-mail). Não existe mais webhook de e-mail (n8n): as colunas saíram na migração 0145 (0.313.2).
- Lista que aparece com animação em tela de toque: anime só `transform`, sem começar em `opacity: 0` (o Safari do iPhone trata o primeiro toque num elemento "aparecendo" como passar o mouse). Mapa do endereço (`AddressPin`): ponto salvo a mais de 250 m da casa achada mostra `.addr-map__away` com "Levar o pino para o endereço"; "É aqui" num toque só com precisão `house` (0.313.3).
- Mesa do QR Code usa o mesmo layout novo do online (0.314): `socialHomeOn` saiu, o cardápio é sempre `/pedir/cardapio` (`MENU_PATH`). Na mesa, `OrderModeCard` vira `TableCard` (`.tc`, nos cartões `.om__mode`: Garçom, Pagar, Pedidos), o Início mostra o `TableCard` antes do feed, a quarta aba é Garçom e o `CheckoutModes` some. `TableWelcome` e o `AppTop` antigo foram apagados.
- Nunca use `seletor > *` em volta de um componente que tenha `<Modal>` dentro (o `<dialog>` é filho e herda o estilo: a folha da foto do perfil abria oval). Mire a classe do filho (0.314.1).
- Janelas (`dialog:modal`) descem `--cm-fixgap` com o teclado fechado (iOS 26), como o menu de baixo. Campo de comentar do post: `position: fixed; bottom: var(--cm-kb)` com `html.cm-kb-open`. Topo do acompanhamento do pedido (`.track__top`) é `sticky` no celular (0.314.1).
- Mapa do endereço: `/store/locate/check` diz se o ponto salvo está na rua do endereço (Nominatim /reverse); em outra rua o `AddressPin` mostra `.addr-map__away` (leva o pino ou pede para marcar). "Voltar ao ponto salvo" grava o ponto em `cm-pin-trust` (0.314.1).
- Janela aberta no computador (mouse) não tira a rolagem do painel da moldura (`.cm-frame__panel`): a barra sumia e a tela pulava 12 px. A trava do painel só vale no toque; fora da moldura a página reserva a barra com `scrollbar-gutter: stable` (0.314.2).
- Caixa (0.315): `CashReview` (`pages/cash/CashReview.tsx`, `cash-review.css`, classes `.cx-*`) troca o resumo antigo: conferência, cartões por forma (filtram), "Quem recebeu" (chip "Fechou: Nome ×") e contas fechadas em tabela de `div` (`.cx-table`/`.cx-row`, linha abre `.cx-detail`). Até 1199px vira cartão por conta; no celular os botões vão para o dock `.ccx__acts[data-dock]`.
- NFC-e (0.315): barra de ações da nota (Abrir cupom, Reimprimir, Baixar XML, Devolução do cliente, Buscar situação, Reenviar e-mail, Cancelar nota em `.fi-danger`). Devolução é uma NF-e com `returns_document_id` (migração 0146). A prévia do cupom usa o texto da impressora (`/fiscal/documents/:id/receipt`), porque o CSP não deixa abrir a DANFE da Focus em iframe. Exportar XMLs: `/fiscal/xml-export` (.zip).
- Janela no toque (0.315.1): o pé do `dialog:modal` é `bottom: calc(100% - var(--cm-vvh))` (termina onde termina a parte visível, contando do topo, que o iOS 26 não erra). Mudou o `--cm-vvh` com janela aberta, `repaintDialogs()` (viewport.ts) força o redesenho. Dentro da folha dos comentários nada entra animado, e `cy-cm-in` só desliza (sem começar em `opacity: 0`, que deixava a folha em branco no iPhone).
- Comunidade (0.316): convite "Como foi o pedido?" vem de `postable.prompt` (pedido concluído mais novo, sem post e sem `community_prompt_skips`), com X (`.cy-prompt__x`). Um post por pedido (409 no segundo); o post traz `order {number, id}` (id só para o autor): "pedido #N" na `PostMeta` e `.cy-order` no post aberto; no Publicar, `.cy-ordpick` escolhe o pedido. Marcações: `MentionText` (links `.cy-at`) e `useMentionPicker` (lista `.cy-atpick`, acima do campo de comentar ou abaixo da legenda), em `community/mentions.tsx` + `people.css`; aba Marcações no perfil (`/profiles/:handle/tagged`). Busca de pessoas em `/pedir/pessoas` (`PeopleScreen`), aberta pela bolinha "Pessoas" dos stories e pela lupa do perfil.
- Topo fixo do cardápio (0.317): `.screen-head` (`ScreenHeader`) e `.tsv-back` ficam `position: sticky` até 899 px, de ponta a ponta (margem negativa do `.sf-page`), com `env(safe-area-inset-top)` e vidro (`backdrop-filter`). Campos e `.rsv-form` ganham `scroll-margin-top` para não ficar atrás dele. `.cy-topbar` soma o `safe-area-inset-top` na altura. Tela nova com voltar: use `ScreenHeader`, não um cabeçalho próprio.
- Campo com borda no invólucro (`:focus-within`): zere o `box-shadow` do `:focus-visible` do `input`/`textarea` de dentro, senão aparece um quadrado laranja em volta do texto (`.cy-compose__field`, `.cpns__field`, `.su-field`, `.su-big`).
- Sobre (`AboutScreen`, classes `.abt-*` em `app.css`): capa 16/8 com a logo por cima, pílula de situação, `.app-quick`, história com "Ler mais" (`data-clamp`, 5 linhas), `.abt-offers` e rodapé `.abt-made`. Reserva: o formulário completa nome/celular/e-mail quando a conta chega; validação própria (`noValidate`); reserva encerrada sai do aparelho (`forget`).
- Contas fechadas do Caixa (0.317.1): no computador (≥ 1200 px) o `.cx-tr` tem `gap: 0` e cada célula é flex coluna centralizada, com `border-left` entre colunas, cabeçalho com fundo (`--cm-surface-muted`, letra normal desde a 0.392, nunca maiúsculas) e linhas alternadas. A linha toda abre os detalhes (`onClick` no `.cx-tr`, ignorando cliques em `button, a, input, label` e texto selecionado).
- Comentários do item (0.317.2, migração 0148): `product_reviews.rating` pode ser NULL (comentário solto) e só uma linha com nota por pessoa (`product_reviews_one_rating`). A folha usa `POST /store/products/:id/reviews` (nota opcional; um comentário novo por envio) e `DELETE .../reviews/:reviewId`; o `PUT` segue sendo a nota da tela do item. `product.rating` = `{ average | null, count (notas), comments }`: mostre estrelas só com `average != null`. Envio: campo esvazia na hora, `.ic-send[data-go]` e `.ic-cm[data-fresh]` (sem opacidade 0 dentro da folha).
- Nova venda (0.318): no tablet e no notebook (≥ 641 px) os itens do pedido ficam embaixo da grade, dentro de `.nsale__main` (áreas `grid` · `split` · `items`), e o painel da direita não tem mais a lista. A alça `SaleSplitter` (`sale-split.tsx`, `.nsale__split` com `role="separator"`) divide a altura pelas variáveis `--nsale-grid-fr`/`--nsale-items-fr` (padrão 0.4 para os itens, guardado em `cm-nsale-split`). A tabela tem as colunas Qtd, Produto, Complementos (`.nsale__c-opts`, chips `.nsale__opt`, só com a lista ≥ 900 px; abaixo disso eles voltam para baixo do nome), Unitário e Total, mais as ações `.nsale__acts` (Editar, Duplicar, Excluir). Editar reabre o `OptionPicker` com `initialIds`, `initialQty` e `confirmLabel="Salvar"` (por peso, segue para o `WeighForm`).
- Vibração (0.319): `haptic(tipo)` em `lib/haptics.ts` (`tap`, `select`, `like`, `add`, `send`, `success`, `warning`, `error`, `heavy`). Android usa `navigator.vibrate` com um desenho por tipo; iPhone (iOS 18+) usa o clique num `<label>` de `input[type=checkbox][switch]` escondido. `installHaptics()` (main.tsx) já dá o tique leve em todo botão/aba no toque: chame `haptic()` só para ocasiões próprias, nunca `navigator.vibrate` direto. Na comunidade, `tap(tipo)` de `motion.ts` faz o mesmo.
- Janela fechada: `dialog:not([open]) { display: none !important }` em `base.css`. Classe de `<dialog>` com `display: flex/grid` só com `[open]` (ex.: `.cm-modal.cy-cmsheet[open]`), senão a folha fechada fica na tela (a janela branca do iPhone).
- Comentários no Assistir (0.319): `CommentsSheet` aceita `className` e `emojis` (fileira `.cy-emojis`). O item ganha `data-cm="video|photo"`: vídeo encolhe (`scale(.34)`) e sobe; foto escurece. Botão de enviar dentro de folha usa `{...keepFocus}` (não fecha o teclado) e rolar até o comentário usa `scrollWithin` (nunca `scrollIntoView`, que mexe na página no iPhone).
- Palavrões (0.319): `offensiveWordIn` / `OFFENSIVE_MESSAGE` em `@comandou/shared` (`profanity.ts`). A API recusa (422 na comunidade, 400 no zod dos comentários do item) e a tela confere antes de enviar (toast + `haptic('error')`). Termo novo: escrito sem acento e sem letra repetida; `*` só quando a raiz não é começo de palavra comum (confira com `profanity.test.ts`).
- Aniversário do cliente (0.319): `BirthdayPicker` (`pages/public/BirthdayPicker.tsx`, `.bd-*` em `birthday-picker.css`): o campo é um botão e a escolha desce do topo (meses 4×3, dias 7 colunas, ano opcional com `withYear`). Não volte para `select` (a roleta do iPhone).
- Endereço (0.320): criar e editar é a tela `AddressFormScreen` (`/pedir/conta/enderecos/novo` e `/:id`, classes `.adf-*` em `address-form.css`), nunca formulário dentro da sacola. Com conta: tipo (Casa, Trabalho, Outro + nome livre), campos, mapa, "Usar como padrão" e Salvar preso no pé; ao salvar, `rememberPickedAddress` e volta (a sacola escolhe com `takePickedAddress`). Sem conta: grava no `customer` do pedido e no `rememberGuestPin`. A sacola abre a tela por `openAddress`, que marca a entrada com `state.checkout` para voltar na etapa da entrega.
- Desenho do momento do dia (`DayGlyph`, 0.320): cena num quadradinho de 48 (`rx 14`) com céu em degradê, sol/lua com brilho, `Cloud` em camadas e brilho de vidro; tamanho padrão 40. Animações só de transform (nada de opacidade em laço).
- Troca de tela do cardápio (0.320): `installStoreMotion` (community/motion.ts) recebe toda troca do `appHistory` em `/pedir` (via `setScreenMotion`, design-system/transition.ts) e anima com View Transitions (`data-cy-motion` push/back, CSS em `screen-motion.css`, carregado pelo StoreApp). Direção em `storeMotionFor` (abas pela ordem). Espera a tela nova ficar pronta (`.screen[data-path]` sem `[data-screen-loading]`). O `go()` da comunidade continua com a própria transição (a automática não roda junto). Rolagem para o topo em `useLayoutEffect`.
- Camadas da troca de tela (0.320.1): em `screen-motion.css` a foto antiga e a nova têm `z-index` explícito em toda troca com `data-cy-motion` (antiga 1, nova 2; no `back` a antiga 3 e a nova 1). A regra da troca de tema em `tokens.css` dá 2 à foto nova e um empate deixava a tela de destino por cima, deslocada. Quem desliza fica sempre na camada de cima.
- Fechar conta com tudo numa tela (0.321): desconto, acréscimo e fiado do pedido moram no `useCloseBill` (CloseBill.tsx), nunca na barra `od-tools` (que fica com Impressão e Cancelamento; o entregador fica no `od-bar`). A linha do `surcharge` chama "Taxa de serviço" na mesa e "Acréscimo" nas outras. Fiado é a 3ª opção de `cb-when` (`when === 'fiado'`): `FiadoForm` com `embedded` (vira `<form id>` sem botões; o botão grande do rodapé envia com `form=`), e `prepare` grava os ajustes da conta antes do `POST /orders/:id/fiado`. Só quem não tem `payments:create` ainda vê Desconto/Fiado na barra.
- Salão com painel (0.321): `.salon-split` sem `data-open` tem uma coluna só (sem painel vazio "Toque numa mesa"); com mesa, o `.tabm-panel` entra com `tabm-panel-in` (translateX + opacity, 260 ms).
- Troca de tela do cardápio, versão final (0.322; substitui as camadas da 0.320.1): `push`/`back` são páginas lado a lado. A foto antiga vai ±100% e a nova vem de ∓100% (`cy-vt-to-left`/`cy-vt-from-right`, `cy-vt-to-right`/`cy-vt-from-left`), então nunca se cobrem e o `z-index` não importa (o Safari do iPhone não respeita as camadas). `::view-transition`, `-group(root)` e `-image-pair(root)` têm `overflow: clip`. `straighten()`/`keepStraight()` (motion.ts) devolvem `scrollX` a 0 ao rolar, ao girar e depois de cada troca (não com zoom > 1). Não volte com o recuo de -24% por baixo.
- Coluna do dinheiro do pedido em abas (0.322): `OrderSideTabs` (`features/orders/OrderSideTabs.tsx`, `.od-tabs*` em ops.css) com `Segmented`: Conta, Histórico e Impressões. As abas deslizam como páginas (`data-sliding` na `.od-tabs__view`, painel `data-state="in|out"`, `--od-dir`), com `overflow: clip` só enquanto desliza. A Conta fica montada escondida, porque o botão do rodapé envia o formulário dela. Com a conta à vista, o título "Conta" do `CloseBill` some dentro das abas, para a coluna seguir cabendo parada. O `od-extra` (histórico e impressões embaixo do pedido) saiu.
- Percurso do pedido (0.322): `GET /orders/:id/timeline` (orders.service `timeline`, limpeza em `order-timeline.ts`: sem ids, `viaSupport` no lugar do suporte, `removed: true`) lê o `audit_log` do pedido, dos pagamentos dele e da corrida (índices da migração 0149). Na tela, `buildTrail` (OrderTrail.tsx) junta `order.history`, esse registro, `payments`, fiado e a receber, cozinha (`startedAt`/`readyAt` agrupados por minuto), impressões e `app.actions`, em ordem de hora (`.od-trail*`). Registro sem rótulo não aparece: ação nova no `audit_log` ligada a pedido precisa de um `case` em `fromAudit`.
- Impressões do pedido (0.322): `useOrderPrints` e `OrderPrintsList` (printing/OrderPrints.tsx). A lista é a mesma do Histórico, e a mais nova vem aberta com a `PaperText`.
- Observação do item (0.322): o `OptionPicker` tem `.picker__note` (botão Observação que abre o `textarea` com `grid-template-rows` 0fr→1fr e `inert` fechado) e devolve `onConfirm(ids, qty, notes)`. Item com observação é linha própria na Nova venda (não soma com a igual). O lápis passa `initialNotes`; sem grupos, a observação já vem aberta. No celular o campo tem `scroll-margin-bottom` para não ficar atrás do pé.
- Complementos do item no pedido (0.322): `itemExtras` (features/orders/item-extras.ts) separa escolha, acrescentado (preço > 0, ou "+ …" na observação de pedido de app sem vínculo) e retirado (nome que começa com Sem/Tirar/Retirar/Remover/S/). Na tela são etiquetas `.od-extra[data-kind]`, e a observação fica em `.od-item__note` (âmbar).
- Pedido de aplicativo (0.322): `ExternalOption.quantity` é por unidade do item, como no Open Delivery e no Rappi. O iFood manda a quantidade da linha (2 lanches, "Bacon ×2"), e o `perItem` (ifood-order.ts) divide quando a conta fecha inteira.
- Complementos do item em tópicos (0.322.1; substitui as etiquetas da 0.322): o `ItemExtras` (OrderDetailModal) é uma lista `ul.od-extras` sem cor, em fonte pequena e cinza. As escolhas vão numa linha só (`li[data-kind="pick"]`, marca "•", nomes com " · "); cada acrescentado é "+ Nome" com `.od-extras__price` e cada retirado é "− Nome" (texto para leitor de tela "Acrescentado:"/"Retirado:" em `cm-sr-only`); a observação fecha a lista com "• **Obs.:** …". Acrescentado, retirado e observação usam `--cm-text`; o resto fica no tom apagado. Não volte com chips coloridos (`.od-extra`, `.od-item__note` saíram).
- Fechar conta (0.323): "Outra forma de pagamento" é o botão `.cb-addpay` (largura toda, borda e fundo de superfície, ícone laranja), logo acima do `.cb-doc` (CPF na nota), no `CloseBill` e no `CloseTab`. Não volte para o link pequeno embaixo.
- Impressões do pedido (0.323): `OrderPrintsPanel` (printing/OrderPrints.tsx) põe "A imprimir" em cima (`GET /orders/:id/prints/upcoming`: comanda de cada cozinha que não saiu, conferência e via de entrega, cada uma com `text` para a `PaperText`; linha `[data-next]` tracejada, selo "A imprimir" e "Imprimir agora") e "Já saiu" embaixo (`OrderPrintsList`). Comanda de cozinha pendente vai com `POST /orders/:id/print {kind:'kitchen', pending:true}`: só as cozinhas que faltam e sem a marca de reimpressão.
- Topo do pedido (0.323): `Fact` aceita `action` (botão `.od-fact__act` ao lado do rótulo, ex. "Trocar"). Nome com ficha e telefone com WhatsApp ligado são `.od-fact__name` (abre `CustomerPanel` / vai para `/whatsapp?tel=`; o `WaInbox` acha a conversa pelo número ou abre a nova conversa). Trocar cliente: `OrderCustomerModal` (orders/OrderCustomer.tsx, `CustomerPicker`) → `PATCH /orders/:id/customer` (audit `order.customer_changed`). "Vai pagar com" usa `bill.choice` do `useCloseBill` e entra com `.od-fact__live`.
- Fechar conta da mesa com cozinha (0.323): `useCloseTab` recebe `kitchen {numbers, finish}`; o Fechar conta abre o `Modal` "Terminar na cozinha?" (`.cb-kitchen-ask`). Confirmar marca pronto (`/orders/:id/status` ready, que fecha os itens na cozinha) e segue fechando; "Agora não" não muda nada. Só bloqueia (`blocked`) quem não pode marcar pronto ou pedido com cancelamento pedido.
- Histórico das mesas (0.323): `TableHistoryModal` (salon/TableHistory.tsx, `.th-*` em table-history.css) lê `GET /tabs/history?tableId&days&limit`. Filtros (mesa + Hoje/7/30 dias), resumo `.th-sum` (4 colunas; 2 no celular), atendimentos por dia em `.th-row` (no celular: mesa e valor em cima, cliente e horário embaixo) e, aberto, os pedidos (`#número` abre o pedido). Botão `.salon__history` no Salão (no celular é o ícone do topo) e "Histórico da mesa" nas opções da mesa.
- Criar restaurante (0.324): o `/criar` (`CreatePage`, `create.css`) é uma coluna só (`.stc-body`), sem a prévia da loja ao lado (`StorePreview` saiu). O estoque sugerido vem com `menu.supplies` (insumos `{name, unit un|g|ml, qty, min}`) e `item.recipe` (`[{supply, qty}]`); item com ficha fica com `stock: null`. Ao aplicar (`saveDrafts(..., supplies)`), os insumos entram em `/stock/items` (categoria "Insumos", `allowNegative`, contagem inicial) e cada ficha em `PUT /stock/recipes/products/:id`. Recorte das fotos: `padBox` (menu-photos.ts) limita a altura da primeira/última da coluna e corta no meio entre vizinhas; `enhance` dá contraste e cor leves.
- Trocar endereço (0.324, migração 0151): Super Admin → restaurante → "Nome e endereço" (`.adm-rename*`), `PUT /platform/tenants/:id/address`. O antigo vai para `tenant_slug_aliases` (entra no `app_tenant_slugs` do Traefik); a API responde 410 `tenant_moved` com `movedTo`, e o site vai para a mesma página no endereço novo. O nome do banco do restaurante não muda.
- Criar restaurante sem IA (0.324.1): `addTyped` (CreatePage) põe no cardápio os itens escritos com preço (`parseItems`). Vale no site sem IA e também quando o `compose` falha (IA fora do ar). O teste `e2e/site.spec.ts` confere o cardápio dentro da conversa e que a prévia lateral não existe mais.
- Bolo por peso (0.325, migração 0152): `products.weight_rules` (`WeightRules` em `@comandou/shared/weight.ts`: `minG`, `maxG`, `stepG`, `sizes [{grams, label}]`, `typed`, `hint`; `weightRules()` arruma e `null` = padrão 100 g a 5 kg de 50 em 50). A API recusa peso fora da regra no pedido online (`onlineGramsOk`); balcão e equipe seguem livres. No cardápio, `WeightPicker` (chips `og__chip` no `.og.wp`, campo "Ou digite outro peso", dica `.wp__hint`); com tamanhos, o − e + da barra some e a sacola não junta linhas (chave `#tempo`). No cadastro, `WeightRulesFields` (`.mn-weight*` em menu.css) logo depois da Tara.
- Encomenda (0.325, migração 0153): loja com `scheduleEnabled`, `scheduleDays` (1–30) e `scheduleLeadMin`; item com `minNoticeHours`. Os horários saem da API (`scheduleSlotsIn`, hora local do restaurante, 30 em 30 min, dentro do horário ou 8h–20h) em `menu.store.scheduling`; o cardápio só filtra com `availableDays` e manda `scheduledFor` (um dos `at`). Encomenda nasce `awaiting`, com `orders.scheduled_for` e "Encomenda para … às …" na observação. Na finalização, `SchedulePicker` (`.ck-when`, dias `.ck-day` rolando para o lado, horários `.ck-time`); com a loja fechada e encomenda ligada, a sacola segue para agendar. Na equipe, use `whenTime()` (format.ts) para mostrar a data de um agendado.
- Enter confirma (0.326): `installEnterSubmit` (design-system/enter-submit.ts, ligado em main.tsx) aperta o último `.cm-btn--primary`/`--danger` usável do rodapé da janela (`.cm-modal__footer`/`.cm-sheet__footer`), o único primário de um `.cm-card`/`[data-enter-scope]` ou faz `requestSubmit` no formulário. Ctrl/Cmd+Shift+Enter pula linha no `textarea`. Fica de fora: busca (`type=search`, `enterkeyhint=search` ou nome com busca/filtro), combobox ou `aria-expanded`, `data-enter="off"|"newline"` e evento já com `preventDefault`. Quem trata o Enter no próprio campo chama `e.preventDefault()` para não disparar duas vezes.
- Barra de formatação (0.326): `textarea[data-format="wa"]` ganha a barra escura `.fmt-bar` (FormatBar.tsx, `installFormatBar` em main.tsx) quando há texto selecionado: negrito `*`, itálico `_`, riscado `~`, código, listas e citação (`formatEdit`/`applyFormat` em features/ui/format-text.ts). Mensagem formatada se mostra com `WaText` (classes `.wa-text`). Campo de mensagem novo: ponha `data-format="wa"`.
- Equipe com PIN (0.326): `PIN_ROLES` = garçom, entregador, caixa, PDV (`attendant`) e cozinha; o PIN só entra no app do papel (`loginWithPin(pin, app)`). No `AddMemberModal` o e-mail é opcional atrás do botão `.team-add__more`; sem e-mail o e-mail fica `@pin.comandou.invalid`. No acesso de suporte "Adicionar pessoa" fica desligado com o aviso (`me.support`).
- Primeiro caixa (0.326): `FirstRegister` (pages/cash, `first-register.css`): anéis pulsando, "Crie o primeiro caixa" e o campo "Nome do terminal" (foco só com mouse). O link vai para `/configuracoes?secao=caixas&foco=caixa-novo` (`SimpleForm` com `searchId`); `spotlight` foca o campo depois de 450 ms.
- Vazios do cardápio e toque (0.326): `.empty-state` ocupa `min(62dvh, 560px)` com o desenho de até 360 px, entrada `es-pop` e balanço `es-bob`, e cada peça anima só com transform (sino, ticket, bandeira, lupa). Botões pequenos do cardápio (`.iconbtn`, `.addbtn`, `.og__add`, `.stepper button`) têm área de toque de 44 px por `::after`, `touch-action: manipulation` e escala no `:active`.
- Criar restaurante com IA nas fotos e no logo (0.326): no cardápio, o cartão `.stc-shots` refaz as fotos com `POST /public/site/compose/enhance` (duas de cada vez, até 40 por rascunho, etapa `foto_ia`) e guarda antes/depois para alternar sem nova chamada. O logo tem as quatro formas `.stc-ways`/`.stc-way` (arquivo ou PDF, `logo/novo` uma vez com `tipo` das categorias, `logo` para melhorar, `logo?de=cardapio` com a página do cardápio). PDF vira imagem com `pdfPage` (pdfjs-dist carregado só na hora). Nada roda sozinho: cada forma é um toque. A IA desenha pelo `drawImage` (OpenRouter `/images`, com o modelo de imagem como reserva).
- WhatsApp na criação (0.326): o passo `waqr` vem depois do número. O QR só existe com o restaurante pronto: `WhatsQr` (tela final) usa `POST/GET /public/site/trials/:token/whatsapp` (token da criação, 2 h), que devolve só `status`, `qr` e `phone`, e acompanha a cada 3 s até conectar (três falhas seguidas: para e oferece "Tentar de novo").
- Foco automático só com mouse (0.326.1): `MOUSE_MQ` (design-system/devices.ts, `(hover: hover) and (pointer: fine)`). Pôr o cursor num campo sem o toque da pessoa abre o teclado no iPad e no celular, então todo `focus()` automático (depois de adicionar item, ao abrir tela) fica atrás de `useMedia(MOUSE_MQ)`. Não use `!phone` para isso, porque o iPad não é celular e também tem teclado na tela.
- Alça da Nova venda por fileira (0.326.1): `SaleSplitter` (features/orders/sale-split.tsx) mede o passo da fileira pelos `.nsale__tile` (`rowStep`) e `snapShare` arredonda a altura da grade para fileiras inteiras, ao arrastar, nas setas, no duplo clique e ao abrir ou girar. No tablet a grade é `auto-fill minmax(124px, 1fr)` com `scroll-snap` por cartão, e o nome tem `min-height` de 3 linhas para todas as fileiras terem a mesma altura. A tabela usa `--nsale-qty` (largura da coluna Qtd, 132px no tablet) e o bloco do tablet vem depois do de tela baixa (`max-height: 820px`, que pega o iPad deitado).
- Barra estreita (abaixo de 1100px, Super Admin no iPad, 0.326.1): `.cm-rail__section > span` some e fica só o fio. Item com `short` mostra `.cm-rail__label--short` na barra estreita e `--full` na larga. O `.cm-rail__toggle` não aparece abaixo de 1100px.
- Tela do item fora do deslizar (0.326.2): `storeMotionFor` devolve `null` em toda troca que entra ou sai de `/pedir/produto/`. O `ProductScreen` já anima sozinho (foto que sai do cartão, folha que desce, voo para a sacola), e uma View Transition por cima congelava a tela até a trava de 1,2 s. Tela nova com animação própria fica de fora do `installStoreMotion`. O `settle` espera também as `img` à vista (`complete`), no máximo 280 ms: tempo de espera é tela parada, então não aumente.
- Garçom em quadrados (0.327): no `WaiterOrder`, cada seção (`.wt-cat-sec`, título com a contagem) tem a grade `.wt-grid` (`auto-fill minmax(150px, 1fr)`; 2 colunas até 400px; `minmax(140px)` a partir de 900px) de `.wt-product`. O cartão tem foto quadrada (`.wt-product__photo`, `padding-top: 100%`), nome de até 3 linhas, preço grande e a etiqueta "opções"/"por peso". Já no pedido: `data-in` (borda laranja), `.wt-product__count` na foto e o `.wt-stepper` com a largura do pé (botões de 44px). Esgotado aparece como `.wt-product__out` na foto. Não volte para a lista.
- Aba que acende no toque (0.328): o `HistoryRouter` troca de tela dentro de `startTransition`, então a tela velha fica até a nova montar. No `AppFrame`, a barra de baixo guarda `pressed` (a aba tocada) e acende essa aba na hora; volta para a da rota quando o `pathname` muda (ou em 2,5 s, se a navegação foi barrada). O `useGlider` acompanha porque observa a classe `is-active`. Lista que entra numa tela de aba não sobe (`cm-need-in` e `cm-where-in` saíram): no celular, entrada com translate em cada troca de aba parece travada.
- Hoje no iPad em colunas fixas (0.328): `.today__lane` é um painel (`surface-sunken`, raio 20) com o `h3` parado e `.today__lane-list` rolando sozinha; mostra todos os pedidos da etapa (sem "Mais N abaixo"). A tela ocupa o painel inteiro (`.cm-frame__content:has(> .today--tab)` com `flex: 1 1 0` e `min-height: 560px`) e a coluna da esquerda também rola sozinha. Em pé (até 1000px) "Precisa de você" mostra 3 (`limit`) e fica ao lado das vendas, e as colunas ocupam o resto (mínimo 440px). Cartão na coluna estreita: `min-width: 0` nos botões e Recusar de 48px.
- Cozinha em colunas no tablet em pé (0.328): `--cols: 1` só até 640px; de 641 a 1099 (ou toque até 1400) as três colunas ficam lado a lado com a altura da tela. Coluna estreita usa `@container kdscol (max-width: 300px)`: sem foto, menos respiro, impressora no fim da segunda linha do topo e ícone do canal escondido. Grade de lista ou cartão em coluna estreita sempre com `grid-template-columns: minmax(0, 1fr)` (sem isso o conteúdo alarga a coluna e vaza da borda).
- Alça da Nova venda no toque (0.328): além do `touch-action: none`, o `SaleSplitter` põe um `touchmove` não passivo que chama `preventDefault` (o Safari do iPad às vezes rolava a janela em vez de arrastar). No toque a alça tem 44px de altura (`margin-block: -20px`, `z-index: 2`).
- Pedido com zoom alto no notebook (0.328): teste sempre com o zoom do navegador, viewport = tela ÷ zoom (1440×900 a 150% = 960×600, a 200% = 720×450). Com altura até 620px (`@media (min-width: 641px) and (max-height: 620px)` em ops.css) o rodapé do pedido aperta: ações com o ícone ao lado do nome, passos de 36 a 40px e, no rodapé empilhado (`@container od (max-width: 899px)`), "Valor certo" ao lado dos botões de fechar.
- Nova venda com zoom alto (0.328): com altura até 620px (último bloco de sale-extras.css) o título divide a linha com a busca e o Cancelar vira o X. A lista de itens vira cartões até 600px de largura (`@container nsale-items (max-width: 600px)`, antes 480). O nome do item tem até 2 linhas (`-webkit-line-clamp: 2`) e o placeholder da observação usa reticências. No bloco de tela baixa use `row-gap` em `.nsale__prod`: `gap` zera o espaço entre a foto e o nome.
- Prévia de impressão (0.329, 05/12): use `PaperSlip` (features/printing/OrderPrints.tsx) para mostrar uma bobina. A linha abre com `grid-template-rows: 0fr → 1fr`, o papel sai da fenda (`.od-slip__slot`) com clip-path, a borda de baixo é serrilhada por máscara cônica e a fonte acompanha a largura da bandeja por `100cqi / (--cols × 0.62)` (`paperCols` conta as linhas grandes em dobro). Tocar no papel abre o Modal `od-slip-modal` com o papel em letra grande; no celular o palco vai de ponta a ponta. Papel com mais de 22 linhas ganha `data-long` (corta em 30em com esmaecido); papel curto nunca esmaece.

## iPad em 05/12 (0.330, pedido do David com prints do iPad)

- **Nova venda em duas páginas** (`data-pages` na `.nsale`, só no tablet: `TABLET_MQ` e não celular):
  a janela é uma faixa de duas páginas com `scroll-snap` de lado (nativo, sem script de arrastar).
  Página 1 = `.nsale__main` (produtos e itens na tela toda) com o `.nsale__next` no canto do topo
  (itens, total e "Cliente e atendimento ›", laranja quando há item); página 2 = `.nsale__side`
  com "‹ Produtos" (`.nsale__back`, contador de itens), os grupos em cartões e o resumo dos itens
  (`.nsale__group--sum`, Alterar volta). Página larga (`@container nsale-side`, ≥ 860px): duas
  colunas (atendimento à direita; cliente, observações e resumo à esquerda) e Total | Enviar lado
  a lado. Enviar sem mesa/endereço/fiado na página 1 leva à página 2. Não ponha o Continuar
  embaixo dos itens: no iPad deitado ele comia a lista.
- **Pedidos no tablet** = a lista do notebook (`OrdersList`, linhas de 64px no toque). O "Por etapa"
  saiu na 0.331 (veja abaixo). O celular também é lista desde a 0.343 (veja "Pedidos no celular").
- **Tela inteira no tablet:** conversa do WhatsApp (`.wab[data-stack]`, a mesma regra do celular,
  posta pelo `WaInbox` com `max-width: 760px` ou `TABLET_MQ`), Chat da equipe e Assistente de IA
  (`.tc-panel` com `inset: 0` de 721px até o fim do tablet; o ampliar some) e, no iPad em pé
  (641–1000px), a `SidePanel` (largura toda, sem sombra). Painel novo que cobre a tela no tablet:
  o link de navegação dele fecha o painel (`coversScreen()` em `TeamChat.tsx`).
- **Equipe no tablet:** `.team-cards` com `minmax(280px)` (dois em pé, três deitado); cartão
  estreito (`@container team-mc` até 400px) desce Criar PIN/Nova senha para baixo do texto.
- **Fiscal:** o número do pedido (detalhe da nota, tabela e o botão `.fi-lrow__order` da linha no
  celular/tablet) abre o `OrderDetailModal` por cima, carregado sob demanda. Nunca link para
  `/pedidos?pedido=` (não existe; o de Pedidos é `?abrir=`).


## Tablet em 06/12 (0.331, pedido do David com prints do iPad)

"Tablet" é qualquer tablet, em pé ou deitado: a regra é a do `TABLET_MQ` (`(min-width: 641px) and
(max-width: 1099px), (min-width: 641px) and (max-width: 1400px) and (pointer: coarse)`), nunca
uma largura de iPad. Tamanhos com `clamp()`/`vmin` para se ajustar sozinhos.

- **Janela no tablet = folha de ponta a ponta** (`components.css`, bloco antes de `cm-sheet-up`):
  todo `dialog.cm-modal` (o seletor dobrado `.cm-modal.cm-modal` vence larguras de tela, como
  `.tabm-modal.cm-modal--lg`) sobe de baixo com `width: 100vw`, cantos de 22px só em cima, alça,
  cabeçalho e corpo com 28px dos lados e **rodapé fixo** com Salvar/Confirmar/Cancelar de 52px
  (primário com `min-width: min(300px, 40%)`, ghost com borda). Formulário solto no corpo vai a 2
  colunas (3 a partir de 1000px no toque). A `.cm-sheet` do app-frame segue o mesmo desenho e a
  `SidePanel` (pedido, ficha do cliente) ocupa `100vw` em todo o tablet (não só em pé).
  Não dê largura própria a janela no tablet: ela é sempre a folha.
- **Pedidos no tablet:** só a lista (`OrdersList`) com filtros; "Por etapa" saiu (substitui a nota
  da 0.330).
- **Pedidos no celular (0.343, pedido do David: "quero que fique em lista, daí eu aplico os
  filtros"):** a mesma `OrdersList` com o `ListToolbar` (abas numa linha que corre de lado,
  `tabsScroll`, sem o botão de atualizar) e, no lugar da tabela, `PhoneRows` (`.ord-list`/`.ord-li`
  em `orders.css`): uma linha por pedido, sem rótulo por campo. Em cima `#nº` + mesa/comanda/
  cliente e o valor à direita; no meio o nome do cliente (se não está no título) e os itens numa
  linha com "…"; embaixo os `Badge` de situação e pagamento, o tipo e a hora à direita (só a hora
  se for hoje). Linha fina entre os pedidos, toque afunda; cancelado riscado. Tocar abre o
  `OrderDetailModal`. A tela por etapa do celular (`OrdersNow`, `pages/orders-now/`) saiu; o
  `?etapa=` (números de "Pedidos agora" do Hoje) vira o filtro Status op. de hoje.
- **Listas no celular (0.344, pedido do David: "mesma coisa no formato de listas… só pro
  móbile"):** até 640px nenhuma lista vira mais o cartão "rótulo: valor" da `.cm-table`. Use
  `usePhone()` + `PhoneList` (`features/list-view/PhoneList.tsx`, CSS `.lv-phone` em
  `list-view.css`): `phone ? <PhoneList rows label>{(r) => <ListRow …/>}</PhoneList> : <tabela>`.
  Cada `ListRow`: `title` (nome), `meta` só quando acrescenta (código, tipo que não é o da aba),
  `sub` numa linha só (detalhes com " · ", sem rótulo por campo), `chip` com um `Badge` de
  situação, `side` = `PhoneSide` (número principal em cima, nota curta embaixo; `tone` vermelho
  para saída/negativo, verde para entrada/receber) e `action` só para o passo rápido (Pagar,
  Usado, interruptor à venda; ícone com `aria-label` quando aperta o espaço). Tocar abre o
  detalhe/edição. Tablet e computador seguem com a tabela (o tablet deitado com `cm-psplit`
  onde já existia). Já feitas: Estoque (Fichas, Saída e perdas, Produção, Lotes, Unidades de
  compra, Inventário, Custo e preço, histórico e uso do insumo), Financeiro › Contas e
  Aplicativos, Fiscal (recebidas, padrões, inutilizações), Cardápio (Itens com a linha do
  tablet, Complementos, Famílias, Cardápios), entregas encerradas, pagamentos dos entregadores e
  fidelidade. Tabela que é formulário (linhas da Produção, contagem do Inventário) ou demonstrativo
  com total (DRE, Fluxo, fechamento por forma) continua tabela. As abas das listas
  (`ListToolbar`) correm de lado numa linha só em todo celular (o `tabsScroll` virou padrão). No
  e2e, `listRow(page, texto)` de `e2e/nav.ts` acha a linha nos dois jeitos.
- **Conversa do cliente (Chat › Clientes, `.sinbox`):** no tablet mostra a lista OU a conversa
  (`minmax(0,1fr)`, voltar visível), também dentro do `.tc-panel` (`chat.css`; era o que deixava
  a coluna de 320px). Topo com nome `md`, contatos sem quebrar (`nowrap`) e botões de 44px.
- **Busca no tablet** abre em tela cheia como no celular (`global-search.css`, mesma consulta de
  celular+tablet), barra de 72px, campo de 20px e resultados de 64px.
- **Acompanhamento do pedido (`/pedido/:token`)** de 700 a 879px de contêiner: uma coluna larga
  (`max-width: none`, 32px dos lados); as duas colunas continuam a partir de 880px. Duas colunas
  em 700px espremiam o iPad em pé.
- **PIN no tablet** (`login.css`, com `min-height: 600px`): logo 96px, bolinhas 22px, teclas
  `--pin-key: clamp(80px, 11vmin, 104px)` com letra de 34px (substitui as teclas de 60px).
  `.wt-dock` a partir de 1024px tem 96px à direita para a bolinha do chat.
- **Cardápio do cliente no celular (0.331, "demorando muito pra ir"):** `storeMotionFor` devolve
  `null` entre as abas de baixo (troca na hora, como no app da equipe); o deslizar fica só para
  abrir/voltar uma tela, em 200ms, e `settle` espera no máximo 120ms. A lista de Pedidos (`.olist`)
  não tem entrada (os cartões pareciam crescer): só o afundar no toque. **Mudou na 0.337:** as
  abas voltam a deslizar (veja "Cardápio sem crescer").

## Nova venda em 06/12 (0.332)

- **Alça que segue o dedo** (`SaleSplitter`, substitui o "de fileira em fileira" da 0.326.1): no
  arraste a divisão acompanha o dedo ponto a ponto, escrita direto na `.nsale__main` com
  `style.setProperty` num `requestAnimationFrame` (sem `setState` a cada movimento, que redesenhava
  a Nova venda inteira e ficava atrás do dedo no iPad), e só é gravada ao soltar, onde o dedo
  soltou. Cruzar uma fileira de cartões dá o `haptic('select')`; as setas do teclado ainda andam
  uma fileira (`snapShare`); dois cliques voltam a `SPLIT_DEFAULT`. Não volte a encaixar no soltar
  nem ao abrir.
- **Opções do item no tablet** (`.picker`, `ops.css`): a folha do celular vale até o fim do tablet
  (mesma consulta do `TABLET_MQ`), e um bloco do tablet aumenta tudo: foto 88px, nome 28px,
  linhas de 64px com texto `lg`, preço extra `md`, margens de 28px, pé com − n + de 60px, o total
  com o que falta escolher à esquerda e Adicionar de até 420px à direita.

## Itens da Nova venda no tablet (0.333)

- Linhas: separação `--cm-border-strong`, faixa de 3,5% a cada dois itens, foto de 64px
  (`ItemThumb size={pages ? 64 : 44}`) no meio da linha, sem a coluna Unitário ("2 × R$" embaixo do
  total) e **total e ações com largura fixa** (120px e 140px): cada `.nsale__row` é uma grade
  própria, então coluna `auto` desalinhava cabeçalho e linhas.
- **Observação no tablet é botão** (`.nsale__note--btn`, mostra o texto salvo): abre o
  `OptionPicker` do item com `focusNote` (observação aberta e cursor nela depois da folha subir).
  O campo dentro da linha quebrava com o teclado. Item por peso não volta à balança nesse caminho.

## Nova venda no tablet deitado (0.334)

- Tablet deitado (consulta do tablet + `orientation: landscape`, no fim de `sale-extras.css` para
  vencer os blocos de tela baixa): `.nsale[data-pages] .nsale__main` em duas colunas, produtos à
  esquerda (`'search' 'cats' 'grid'`, a grade rola sozinha) e `.nsale__items` à direita,
  `clamp(340px, 34vw, 430px)`, do topo ao pé (áreas `'head head' / 'search items' / 'cats items' /
  'grid items'`). Sem a alça. Em pé segue com os itens embaixo e a alça.
- Cartão de item no toque com a lista estreita (`@container nsale-items` até 600px, dentro do bloco
  do tablet): `.nsale__prod` e `.nsale__prod-text` com `display: contents` e áreas
  `'thumb name name sum' / 'thumb opts opts sum' / 'note note note note' / 'qty qty . del'`. O total
  ao lado do nome e a observação numa linha própria: com quantidade, total e três ações de 44px
  na mesma linha, o total ficava com 40px e passava por cima do − n +.

## Data, hora e Nova reserva no toque (0.335)

- `input[type=date|time].cm-input` no toque (`@media (pointer: coarse)` em `components.css`):
  `height: var(--cm-touch)`, sem padding vertical e `line-height` da altura, valor
  (`::-webkit-date-and-time-value`) à esquerda. O Safari do iPad deixava a data no alto de um
  campo mais alto e a hora num campo mais baixo e centralizada, lado a lado.
- Formulário com campos que andam juntos no tablet: dê uma classe ao `.cm-form` e arrume a grade
  por assunto em vez de deixar as 2/3 colunas soltas da folha. Exemplo: `rv-form` (Nova reserva)
  com nome + celular lado a lado; Dia, Horário, Pessoas e Tempo na mesa juntos (4 colunas deitado,
  2 em pé); `wrapClass` do `TextField` para um campo ocupar duas colunas.

## Chat com teclado no tablet deitado (0.336)

- `.tc-panel__body` tem `grid-template-rows: minmax(0, 1fr)` e `.tc-tabs` rola (`min-height: 0;
  overflow-y: auto`). Sem isso, com o teclado do iPad deitado o painel ficava com ~400px (o
  `html.cm-kb-open .tc-panel` de base.css já encolhia), mas a linha da grade crescia até a altura
  das abas da esquerda e a caixa de mensagem ficava atrás do teclado. Grade nova dentro de
  painel preso à tela: linha `minmax(0, 1fr)`, nunca `1fr` solto. Para conferir sem iPad:
  pôr `cm-kb-open`, `--cm-kb` e `--cm-vvh` no `<html>` e medir o campo.

## Cardápio sem crescer, pedido no perfil e bonecos (0.337)

- **Abas de baixo deslizam de novo, rápido** (pedido do David: "quero o efeito de scroll lateral,
  mas tem que ser rápido"): `storeMotionFor` devolve `push`/`back` pela ordem das abas; push e back
  em 170ms (`screen-motion.css`) e `settle` espera no máximo 90ms. Teste em `community/motion.test.ts`.
- **Nada entra crescendo no cardápio** ("retire o efeito de os campos irem crescendo, de todas as
  telas"): saíram as entradas de montagem (`sf-rise`, `sf-panel-item`, `sf-btn-in`, `acct-in`,
  `pf-rise`/`pf-pop`, `loy-rise`, `mp-in`/`mp-tile`, `rsv-pop`, `tw-go-in`, `me-*`, `ck-in`/`ck-hi-in`,
  `ck-tk-in`, `es-pop` e as `trk-rise`/`trk-pop` do acompanhamento no celular). Os keyframes ficam
  definidos, sem uso. Continua o que responde ao toque (afundar, coração, sacola voando, check),
  as folhas que sobem (`sf-panel`, `sf-bar`), os laços (`es-bob`, anéis), a troca de etapa da
  sacola (`ck-step-*`), a comunidade (`cy-*`), o cadastro e a comemoração. Tela nova do cardápio:
  sem `animation` de entrada em cartão, lista ou campo.
- **Pedido em andamento no perfil** (`LiveOrderCard` em `MeScreen.tsx`, `.me-live*` em `me.css`):
  foto do 1º item (44px, raio 12), etapa em destaque, "Pedido #N · n itens · total" numa linha e a
  barrinha das etapas (`LIVE_STEPS` por jeito de pedir: entrega 4, retirada e mesa 3) na cor da
  etapa, com um brilho que passa só na atual (transform). Sem bolinha pulsando nem fotos empilhadas.
- **Bonecos** (`avatars.tsx` + `avatars.css`): a figura inteira vai num `<g transform>` 10% maior
  (desenho nas coordenadas antigas: cabeça `cx 50 cy 44 rx 19 ry 21`); olhos, sobrancelhas e boca
  em `--av-feat` (quase preto, aparece em pele escura) e blush mais forte em `data-tone="dark"`.
  Cada `Look` tem `eyes` (`dot`/`happy`) e `mouth` (`smile`/`grin`/`smirk`). Boné e gorro ficam
  acima das sobrancelhas; o capacete é aberto (rosto à mostra, viseira levantada). **Animação de
  cada um só com `live`** (grade de escolha, foto do perfil ≥64px e a da folha; listas e feed
  ficam parados): todos de olho de bolinha piscam (`av-blink`, defasado por `--av-d`) e cada id
  tem a sua em `[data-anim='<id>']` (inclinar, pular, balançar, cumprimentar, brilho, viseira,
  ajeitar óculos, respirar). Só transform em `<g>` com `transform-box: fill-box` e dentro de
  `prefers-reduced-motion: no-preference`. A peça animada nunca é a que tem o atributo
  `transform` (o CSS o substituiria): por isso as camadas `av-back`, `av-head`, `av-hair`,
  `av-hat`, `av-pom`, `av-visor`. Avatar novo: `Look` com `eyes`/`mouth` + uma animação própria.

## Loja online no tablet (0.338)

- `OnlineStorePage` com `useDevice() === 'tablet'`: sem `SlideTabs` (11 abas não cabiam); as
  seções vêm de `STORE_SECTIONS` (nome, o que tem dentro e ícone) numa coluna `SectionNav`
  (`.os-nav`, presa ao rolar, `aria-current="page"` com fundo `--cm-brand-50` e ícone na cor da
  loja, `aria-label="Seções da loja online"` que o tutorial aponta). Grade `.os-layout[data-tablet]`
  200px + edição (188px em pé). Item novo de seção: entra em `STORE_SECTIONS` com ícone.
- Topo `.os-head[data-tablet]`: título visível + Tutorial (só o ícone em pé),
  Abrir cardápio e **Prévia**, numa linha. Sem "Copiar link" no topo (a faixa `.os-status` copia).
- Prévia no tablet: `Modal` `os-preview-sheet` com o mesmo `phoneFrame` (o `ref` do iframe, então o
  rascunho das cores chega por `postMessage` igual); a coluna `.os-preview` fixa é só do notebook.
- Faixa `.os-status` no tablet: 3 colunas deitado; em pé 2, com o link na linha inteira.
- A edição se arruma pela largura dela: `.os-main` é contêiner (`os-main`); abaixo de 620px os
  banners descem as ações. Campo lado a lado dentro das seções: `minmax(min(100%, Npx), 1fr)` com
  N do conteúdo inteiro (ex.: `.bc-row` 400px para a Letra do cardápio não cortar).

## Área de toque invisível vai no botão (0.338.1)

- O `::after` que aumenta o toque (`@media (pointer: coarse)` em `components.css`) é posicionado
  e fica **por cima** dos filhos. Só pode ir no próprio elemento que recebe o clique: em `.lv-chip`
  (caixa com o botão do filtro e o X dentro) ele cobria o `.lv-chip__btn` e no iPad Data, Status e
  Tipo de Pedidos não abriam. Agora vai no `.lv-chip__btn`, e o `.lv-chip__x` fica com
  `z-index: 1`. Classe nova na lista: confira que ela é o `<button>`, não um invólucro.
- Caixas dos filtros (`.lv-pop`) no toque: no mínimo 340px de largura (`Popover`), `.lv-opt` de
  44px, caixa de marcar de 20px, busca de 40px e atalhos de data de 48px.

## Nova venda no tablet só segue com itens (0.338.2)

- `.nsale__next` (topo da 1ª página) mostra só o valor; a quantidade vai no `aria-label`.
- Carrinho vazio: o botão fica com `aria-disabled` (cor apagada; o toque mostra o aviso, por isso
  não é `disabled`), a janela ganha `data-empty` (`overflow-x: hidden` + `touch-action: pan-y`,
  sem correr de lado) e, se o último item sai na 2ª página, `goPage(0)`. No Playwright o botão com
  `aria-disabled` não aceita `click()` do locator: teste pelo `element.click()`.
- Tablet deitado com os Itens do pedido ao lado é da 0.334: se aparecer embaixo num print, o
  servidor está numa versão anterior (o texto "toque nele na grade acima" é de antes da 0.334).

## Escolha do item com o teclado aberto (0.338.3)

- `.picker` (escolha de opções da Nova venda, fixa por cima da janela) não fica presa à janela:
  com `html.cm-kb-open` ela recebe o mesmo `top: --cm-vvtop` / `bottom: --cm-kb` das janelas e o
  painel `max-height: --cm-vvh - 6px`. Topo de uma linha (foto 40px, sem alça), pé de 44px e
  `scroll-margin-block` no campo da observação. No iPad deitado sobram ~330px acima do teclado:
  folha nova com campo de texto precisa do mesmo encolher quando `cm-kb-open`.
- O campo volta à vista a cada `visualViewport` `resize` enquanto tem o foco (o teclado sobe
  depois do `scrollIntoView` do abrir). Para conferir sem iPad: `cm-kb-open`, `--cm-kb` e
  `--cm-vvh` no `<html>`, foco no campo e medir.


## Menu no tablet deitado (0.338.4)

- A tela Menu (`.cm-menu` em `app-frame.tsx`) tem dois invólucros: `.cm-menu__side` (cartão da
  conta, Suas abas, Sair e a versão) e `.cm-menu__main` (os grupos de áreas). Fora do tablet
  deitado os dois são `display: contents` e o Sair/versão ficam no fim pelo `order: 1`: celular e
  tablet em pé seguem iguais.
- Tablet deitado (`orientation: landscape` na faixa do tablet): grade `300px | 1fr` até 1280px,
  lateral presa (`sticky`) com `grid-template-columns: minmax(0, 1fr)` (sem isso o cartão da conta
  alargava a coluna para ~420px e cobria as áreas), cargo e restaurante quebram linha em vez de
  cortar, áreas em 3 por linha com o bloco deitado (ícone ao lado do nome, 72px de altura).

## Entrar no cardápio pelo tablet (0.338.5)

- A aba de perfil sem conta (`AccountScreen` com `!me`, `.acct--guest`) põe o que se vê sem entrar
  (grade `tiles` e os ajustes `settings`) dentro de `.acct__aside`. No celular ele é
  `display: contents` (a ordem segue: formulário, quadrados de 3, Tema).
- Fora do celular (`.sf:not([data-layout='phone'])`) a `.auth` vira `display: contents` e os
  pedaços dela entram na grade da tela: `.auth__hero` na linha toda, `.auth__card` e
  `.auth__perks`/`.auth__note` na coluna da esquerda, `.acct__aside` na da direita com o título
  "Na loja" e a grade virando uma lista num cartão só (linhas de 68px, linha fina entre elas,
  seta no fim). Pedaço novo dentro da `.auth` precisa de lugar nessa grade.
- Com conta, o perfil é o `MeScreen` (não estes quadrados).

## Super Admin no tablet (0.338.6)

- Conversas (`SupportPage`, `.adm-support .sinbox`): a regra de duas colunas do `admin.css`
  (`@media (min-width: 761px)`) é mais forte que a lista OU conversa do `support-inbox.css` e
  prendia a conversa na coluna de 300px no iPad. Agora o `admin.css` repete o "uma coluna" na
  faixa do tablet (`max-width: 1099px`, ou `1400px` no toque). Regra nova em `.adm-support`
  que mexe em colunas precisa respeitar essa faixa.
- O endereço no topo da conversa encurta com "…" (uma linha só) a partir de 761px; no celular ele
  continua escondido (não ponha `display` nele fora do `@media`).
- Tokens de IA › Chaves: `.adm-ai-keys` com colunas de no mínimo 480px (lado a lado só no
  computador).
- Para conferir telas do Super Admin aqui: admin local criado pelo `platform-admin-cli.js`, login
  pela API com o código de `totpCode`, sessão guardada (`storageState`) para não repetir o código.

## Partes do sistema fora da assinatura (0.339)

- Parte desligada no Super Admin › Preço some do menu e da tela Menu (`inPlan` no `AppShell`, por
  `pathModuleOff`); quem abre o link cai no `NoAccess module=` ("<parte> não está na sua
  assinatura", sem botão de comprar). Cozinha e entregador sem a parte deles veem esse aviso no
  lugar do app.
- Peça de uma parte dentro de outra tela some junto, pelo `useModuleOn` (`app/auth.tsx`): coluna
  Estoque e aba Ficha técnica do Cardápio, PIN do cliente e Pontos e cupons do PDV, botão IA do
  topo, aba IA do chat, seções Fidelidade/Cupons da Loja online, cartão de vendas do Hoje,
  despachar com entregador. Código sem React usa `planModuleOn` (`lib/plan-modules.ts`). Peça nova
  que chama rota de uma parte: esconda pelo mesmo jeito, nunca deixe a tela mostrar o erro 403.
- Site e /precos: `includedList`/`singlePlanList` (`pages/pricing/pricing-data.ts`) e a grade
  `Modules` da landing (`MODULE_PART`) mostram só o que está ligado.

## Cardápio e sacola (0.390)

Vale sobre o texto antigo que fala da mesma peça.

- **Cartão do produto** (`ProductCard` da `HomeScreen` e `productCard` de `boot/first-menu.ts`, sempre
  iguais): uma marca só sobre a foto (`cardMark`: Esgotado, senão a posição em Mais pedidos, senão o
  selo da loja), uma linha da descrição e "Ganhe N pts" embaixo do preço, nunca na foto. Quem abre o
  item é o nome (`.pcard__open`, que cobre o cartão); coração e "+" são botões ao lado dele, nunca
  dentro. Estrela usa `--cm-star`.
- **Finalizar pedido:** no celular são duas etapas, Entrega e Pagamento (`checkout-steps.ts`; "Etapa 1
  de 2" e a linha no topo); no tablet, no notebook e na mesa é uma página só. A etapa mora no
  histórico: o voltar do celular volta uma etapa. As duas partes ficam montadas (`.ck-part[hidden]`),
  para o mapa e a taxa continuarem valendo. O resumo com as fotos (`.ck-hero`) abre o Pagamento e
  leva o endereço com "Alterar".
- **Cupom e Fidelidade** só aparecem para quem está na conta. Sem conta, o convite é uma linha em
  "Seus dados". Recompensa que ainda não dá para usar fica em "Ver outras".
- **Barra do total** (`.checkout-bar`, `.addbar`) tem cor cheia, nunca translúcida.
- **Sacola** sugere bebida e depois sobremesa (`bag-extras.ts`); sem bebida alcoólica.
- **Endereço** (`AddressFields`) começa só pelo CEP; achou a rua, ela vira uma linha com "Corrigir" e
  sobram número e complemento. A tela do endereço não mostra o menu de baixo.
- **Enfeite animado descansa:** onda do "Loja aberta", contorno do cartão da loja e desenho do dia
  param depois de alguns segundos, e o brilho do esqueleto só roda na tela.
