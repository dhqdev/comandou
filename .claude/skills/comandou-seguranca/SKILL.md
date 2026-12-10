---
name: comandou-seguranca
description: Checklist de segurança do Comandou (OWASP Top 10:2025, ASVS 5.0 e Top 10 para LLM aplicados a este código) e como rodar a varredura de vulnerabilidades. Use ao criar ou mudar rota, upload, link externo, senha, cookie, exportação, prompt de IA ou tela do Super Admin, e ao fazer revisão ou auditoria de segurança.
---

# Segurança no Comandou

Base: OWASP Top 10:2025, OWASP ASVS 5.0 (nível 2) e OWASP Top 10 para aplicações com LLM,
traduzidos para as peças deste projeto. Histórico das revisões: `docs/security.md` e
`docs/auditorias/auditoria-2026-11.md`. Teste sempre em banco de teste ou local, **nunca em produção**.

## Rodar a varredura

```bash
# Postgres 16 e Redis locais com os papéis do passo "Papéis do banco de teste" do ci.yml
cd apps/api && npx vitest run test/security-sweep.e2e.test.ts   # ~40 s, ~6 mil requisições
npx vitest run src/common/safe-fetch.test.ts                     # links externos (SSRF)
cd ../../packages/shared && npx vitest run src/security.test.ts  # senhas e CSV
pnpm audit --prod --audit-level high                             # dependências (CI)
pnpm audit                                                       # inclui as de build
```

`security-sweep.e2e.test.ts` descobre **todas** as rotas pelo Nest (rota nova entra sozinha) e
confere: sem sessão → 401; sessão de outro restaurante → 401; garçom, cozinha, entregador, caixa, PDV e contador → 403
onde não têm a permissão; rotas do painel → 404 no endereço do restaurante e 401 sem a sessão do
Super Admin; rotas da equipe recusadas no site e no painel; injeção nos parâmetros e corpo hostil
nunca dão 5xx (só 501/503 de "não configurado") e não mexem no outro restaurante; cabeçalhos,
cookie, CSRF, corpo gigante e Host estranho.

**Rota pública nova faz o teste falhar** (listas `PUBLIC_TENANT_ROUTES`, `OPEN_WITHOUT_TENANT`,
`SKIP_CSRF_ROUTES`). Antes de acrescentar na lista, confira o checklist abaixo para ela.

## Checklist por tipo de mudança

### Rota nova (A01 Controle de acesso, ASVS V8)
- Sem `@Public()` a rota já exige sessão do restaurante pelo Host. Ponha `@RequirePermission(...)`
  com a permissão mínima; rota sem permissão vale para **qualquer perfil**, até o entregador.
- Rota de uma parte do sistema que entra ou sai da assinatura (estoque, financeiro, relatórios,
  reservas, fidelidade e cupons, entregas, cozinha, aplicativos de delivery, IA): `@PlanModule('<chave>')`
  no controlador (ou no método, se o controlador mistura partes). O `BillingGuard` recusa a parte
  desligada antes de qualquer coisa, até a leitura (403 `plan_module_off`); esconder a tela no app
  não basta. Teste em `test/plan-modules.e2e.test.ts`.
- Papel novo da equipe: entra em `ROLES` (shared), na `CHECK` de `memberships.role` (migração), na
  varredura (`it.each` de `security-sweep.e2e.test.ts`) e, se não deve ver a operação da loja, em
  `PERSONAL_ROLES` (fica fora da sala de tempo real da loja; a sala das corridas é só do
  entregador). Contador (0.346): `fiscal:read`; rota de leitura do fiscal nova aceita
  `fiscal:read`, e a que emite, cancela ou configura nunca. Desde a 0.388 também `fiscal:rules`:
  só as rotas de padrões fiscais (`fiscal/rules*`, `fiscal/ncm-rules/:ncm`) e `fiscal/tax-reform`
  aceitam `@RequirePermission('fiscal:manage', 'fiscal:rules')` (qualquer uma das duas basta).
- Ação só do dono (plano, equipe, domínio): `ownerOnly(u)` ou papel conferido no serviço.
- Dado do próprio usuário (agenda, conversa, corridas): filtre por `user_id` no SQL, não só pelo
  restaurante (o RLS separa restaurantes, não pessoas).
- Ver a tela de outra pessoa (Equipe › Abrir, prévia do app do entregador em
  `GET deliveries/preview/:userId`): só leitura, só `users:manage`, e nunca uma sessão nem uma
  ação em nome dela (pegar, concluir, GPS seguem presos ao login de cada entregador).
- Cadastro do restaurante (`tenants`/`tenant_profiles`, banco central) pela rota do restaurante:
  só o dono, só o `t.id` da sessão, nunca `notes` (observação interna do painel), e grave no
  histórico do painel (`platformAudit` com `by`). Conta da pessoa: só funções que usam
  `app_current_user()`; trocar e-mail pede a senha atual.
- `@Public()`: limite próprio (`@Throttle`), token longo (`randomBytes(24+)`, guardado em hash)
  ou cookie do cliente conferido em cada chamada; nunca confie em id vindo do corpo.
  Exceção revisada: a mesa do QR Code (`/store/table/:tableId/...`, 0.235, e o pedido pela mesa).
  O id da mesa (uuid do QR colado nela) é a chave; a conta pública mostra só itens e valores da
  comanda aberta (nada de nome, CPF ou telefone), o chamado segue a conferência de localização da
  loja e o comprovante só vira dinheiro depois que o caixa aprova. Pagar a conta pelo PagBank
  (`pay/pix`, `pay/card`, `pay/cancel`, 0.236) segue a mesma conferência, cobra só o saldo do banco
  igual ao `amount` que o cliente viu, não grava CPF/e-mail e trava a comanda no máximo 10 minutos
  (qualquer um na mesa solta; o que for pago depois sem saldo é devolvido sozinho).
- PIN do cliente no balcão (0.256, `loyalty/pin/:pin`, `coupons/pin/:pin`): só a equipe com
  `orders:manage`, limite próprio por minuto (6 números se adivinham), mostra só o nome e o fim do
  celular, e troca/uso grava quem fez. Cupom do cardápio: o servidor sempre confere de novo no
  `POST /store/orders` (validade, limite total e por cliente com trava, primeiro pedido), nunca
  confia no desconto que o navegador mandou. Código de convite: o servidor recusa o próprio código
  e quem já tem pedido concluído.
- PIN do cliente pelo WhatsApp (0.280, `WaOrderService.byPin`): 5 erros por número de WhatsApp em
  24 horas, contados no banco (`ai_customer_chats.pin_fails`), não na conversa. Quem entra pelo PIN
  (`flow.viaPin`) não vê os endereços salvos nem o PIN e não recebe o link de entrada. Link de
  entrada do WhatsApp (`POST /store/account/link`, `customer_login_links`): só para o próprio
  número da conta, token `randomBytes(24)` guardado em hash, uso único (`UPDATE ... RETURNING`),
  30 minutos, até 6 por hora por conta, `@Throttle` 10/min, login novo (sem fixação) e auditoria
  `customer.login` com `via: whatsapp_link`.
- Visitante da demonstração (0.357, `POST /auth/demo`, `@Public` com `@Throttle` 10/min): só
  abre em restaurante que a própria subida criou como demonstração (`app_demo_tenant`, pelo
  `platform.demo_created` do histórico do painel e `status = 'provisioned'`); endereço de
  restaurante de verdade responde 404, mesmo com o mesmo nome. A sessão nasce nova (sem fixação),
  marcada `visitor`, dura no máximo 2 h, nunca é lembrada e grava `auth.demo_visitor` na
  auditoria. Toda gravação passa pelo `assertVisitorMay` no `SessionGuard` (`demo-visitor.ts`):
  senha, e-mail, equipe, assinatura, WhatsApp, IA, credenciais e pagamentos, aplicativos, nota
  fiscal, LGPD, suporte, fotos, cardápio público e impressoras dão 403 `demo_blocked`. Rota nova
  de gravação que gasta dinheiro, fala com alguém de fora, tranca a conta ou muda o que o cliente
  vê entra na `RULES` (e no `demo-visitor.test.ts`), senão o visitante consegue usar.
- Consulta de CNPJ (0.381, `apps/api/src/cnpj/`): três rotas. `GET /cnpj/:cnpj` (restaurante,
  `@RequirePermission` de nota, cliente ou ajustes, 20/min), `GET /platform/cnpj/:cnpj` (guardas do
  painel, 30/min) e a pública `GET /public/site/cnpj/:cnpj` (6/min, na lista da varredura, devolve
  só razão social, endereço e regime: nunca telefone, e-mail nem inscrições). O CNPJ é conferido
  pelo dígito antes de sair (422), o servidor só chama os endereços fixos do CNPJá
  (`CNPJA_API_URL`/`CNPJA_OPEN_URL`, `redirect: 'error'`, 12 s, resposta até 512 KB) e a chave
  paga fica cifrada em `platform_credentials` (`cnpja`), aberta só no servidor; o site e o
  visitante da demonstração gastam a chave só até 200 consultas por dia.
- Entrada do suporte com destino (`/suporte#token?ir=...`, 0.381): o caminho passa pelo
  `supportTarget` (`apps/web/src/lib/support-target.ts`): só caminho interno que começa com uma
  barra (nada de `//`, `\\`, `..`, esquema ou mais de 300 letras); o resto cai no início.
- `@SkipTenant()` desliga a sessão também: só com `PlatformHostGuard` + `PlatformSessionGuard`
  (painel) ou token próprio conferido **antes** de ler o corpo (`bearerMatches`, tempo constante).
- `@SkipCsrf()` só para webhook de terceiro com token ou assinatura.
  Modelo para webhook de aplicativo de delivery: `RappiWebhookController` (admin.<base>, prefixo
  `/api/v1/platform/channels/webhooks/`, `PlatformHostGuard`, limite por minuto, HMAC sobre
  `req.rawBody` em tempo constante com prazo de 10 minutos, segredo cifrado em Credenciais e
  recusa tudo sem segredo; grava antes de responder 200). Rota nova entra em `SKIP_CSRF_ROUTES`
  da `security-sweep.e2e.test.ts`. Webhook do bot do Telegram do painel (0.382,
  `TelegramWebhookController`): pedaço sorteado no endereço + `X-Telegram-Bot-Api-Secret-Token`
  guardado só em sha256 e comparado em tempo constante, `update_id` repetido ignorado, e o bot só
  responde a conversa ligada pelo painel com código de uso único de 15 minutos (exceção da sessão
  na regex `channels\/webhooks|…|telegram\/webhook` da varredura).
- Autorização OAuth de terceiro (PagBank Connect, aiqfome pelo ID Magalu): `state` longo
  (`<restaurante>.randomBytes(32)`), guardado só em hash, de uso único, com prazo (15 minutos) e
  preso a quem começou (`user_id`). A volta fixa em admin.<base> (`@Public`, `PlatformHostGuard`,
  limite por minuto) **não troca nada**: só acha o endereço do restaurante pelo state e redireciona;
  a troca do código acontece no endereço do restaurante, com a sessão da equipe e a permissão.
  Token de renovação de terceiro fica cifrado (contexto com restaurante e loja) e, se ele troca a
  cada uso, a renovação trava a linha (`FOR UPDATE`). A volta entra na exceção de
  "rota do painel sem sessão" da varredura (`channels/oauth`).
- Aviso para TODAS as conexões do restaurante (sala `tenantAllRoom`, que inclui o cliente do
  cardápio) só sem dado da operação, como o `cache.clear`; evento com dado vai em `tenantRoom`.
- Painel: pedido ao serviço de backup (`POST /platform/tenants/:id/backups/run`, 0.350) só grava
  o pedido (um por restaurante e tipo), com `@Throttle` e auditoria; quem roda é o serviço, com a
  trava `withJobLock`. "Restaurar" um backup em cima do banco do restaurante não existe no painel:
  se for criado, pede o `confirmCode`, suspende o restaurante antes e restaura num banco novo.
- Painel: ação que não volta (excluir, produção, assinar) pede `PlatformAuthService.confirmCode`
  (código do autenticador, mesmo em navegador confiável) e grava a tentativa negada na auditoria.
- **Terminal da VM (0.358):** é root na VM; nunca afrouxe as três travas do
  `platform/terminal.gateway.ts` (host do painel + origem, cookie `cm_admin` válido, passe de
  `terminal-ticket.ts` preso ao admin e ao hash da sessão, 60 s, uso único) nem o
  `confirmCode` do `POST /platform/server/terminal/ticket`. Auditoria só com tempo e contagem do
  que foi digitado, nunca o conteúdo; sessão conferida a cada minuto. Não abra o terminal por
  outro caminho (WhatsApp, rota do restaurante, token de API).
- **Pix direto (0.358):** valor do QR sempre do servidor (fatura aberta ou preço da assinatura);
  o "Já paguei" do restaurante só cria aviso, nunca libera prazo; baixa só pelo Super Admin.

- Foto do perfil da equipe (0.273, `member_photos`): só a própria pessoa lê, troca e tira
  (`/account/photo`, filtro por `user_id` além do RLS); não crie rota que devolva a foto de outra
  pessoa sem decidir antes quem pode ver. Upload pelo `checkMemberPhoto` (assinatura, 1 MB).
- Comunidade do cardápio (0.301, `store/community/*`): ler é público e só mostra o visível (post
  escondido e autor pausado somem; o autor vê o dele com o aviso); toda escrita confere o cookie
  do cliente (`CustomersService.resolve`) e passa por `actorIn` (comunidade ligada, contas ligadas,
  perfil não pausado). Dono sempre no SQL (`customer_id` da sessão). Foto pela assinatura (3 MB);
  vídeo só MP4/MOV, assinatura + duração do `mvhd` (`mp4DurationMs`, até 30 s) e 20 MB. Arquivo de
  cliente nunca entra na `MediaMemory` (apagado tem que sumir na hora) nem no limite da loja.
  Pontos por post: pedido do próprio cliente, não cancelado, 60 dias, uma vez por pedido com
  `pg_advisory_xact_lock`. Tabela nova da comunidade com dado do cliente: FK em cascata para
  `customers`/`community_profiles` e linha no export da LGPD.
- Dado pessoal novo de cliente (nome, telefone, endereço, CPF, conversa) numa tabela: entra no
  `app_privacy_erase` e no export da LGPD (`store/privacy.service.ts`), senão o pedido do titular
  deixa o dado para trás. Função SECURITY DEFINER filtra `app_current_tenant()` em todo comando (o
  dono ignora o RLS).
- Políticas de privacidade (0.341): fornecedor novo que recebe dado pessoal, dado novo guardado ou
  prazo novo entra em `packages/shared/src/privacy-policy.ts` (`SUBPROCESSORS`, as seções e
  `PRIVACY_POLICY_UPDATED`) e em `docs/lgpd.md`. `GET /store/privacy` é público e só devolve nome,
  razão social, CNPJ (nunca CPF de dono), endereço, WhatsApp da loja e o que está ligado; nada de
  cliente nem de configuração interna.

- **Emissor fiscal próprio (0.370):** certificado A1 e senha só abertos na memória na hora de
  assinar ou conectar (`abrirPfx`), nunca em log, resposta, auditoria ou prompt de IA; a conexão
  com a SEFAZ (`TransporteHttps`) nunca desliga a conferência do certificado do servidor (a cadeia
  da ICP-Brasil entra pelo `ca`), só aceita http com `permitirHttp` (SEFAZ simulada, nunca em
  produção) e nunca devolve a mensagem da biblioteca. O XML guardado (`fiscal_xml`) só recebe
  SELECT e INSERT do `comandou_app`: nem o sistema altera ou apaga uma nota guardada.

### Entrada de dados (A05 Injeção, ASVS V1/V2)
- Corpo sempre por `ZodPipe` (o Zod descarta campo desconhecido: nada de `role`, `tenantId` ou
  `price` vindos de fora). Parâmetro com `ParseUUIDPipe`. Texto com `.max()`.
- SQL só parametrizado (`$1`); nome de coluna ou tabela montado só de lista fixa do código.
- Dinheiro em string decimal (`money`), nunca float; preço sempre do banco.
- Upload: tipo pelo conteúdo (`sniff`, `sniffVideo`), limite de tamanho, `nosniff`; nunca SVG
  ou HTML servido inline.
- Planilha exportada: texto por `csvText` (`@comandou/shared`), nunca concatenado.

### Link ou URL informada por alguém (A01 SSRF, ASVS V15)
- Sempre `safeFetch` (`common/safe-fetch.ts`). Ele confere o IP **no lookup do socket** (sem
  DNS rebinding), recusa IPv6 com IPv4 dentro (`[::ffff:169.254.169.254]`), faixas reservadas,
  portas fora de 80/443, e mede o corpo depois de descompactar. Nunca `fetch(url)` direto com
  URL vinda de usuário, restaurante ou página externa.
- `fetch` direto só para endereço fixo do `env` (Asaas, PagBank, Focus, OpenRouter, gateway).
- Autoridade a mais no TLS (`safeFetch` com `ca`, `TransporteHttps` com `ca`) só para endereço fixo
  do código (SEFAZ e as páginas oficiais da leitura diária), sempre **somada** a
  `tls.rootCertificates` e nunca `rejectUnauthorized: false`. A cadeia da ICP-Brasil (0.380) é
  `icpBrasilCa()` (`fiscal/emissor/icp-brasil.ts`): só passa certificado com a impressão digital
  da lista `ICP_BRASIL_SHA256`; trocar o `.pem` sem mudar a lista não muda em quem o servidor
  confia. Erro de conexão para a tela: `netProblem`/`httpProblem` (`common/net-problem.ts`),
  texto fixo + código do Node, nunca a mensagem da biblioteca.

### Senha, sessão e cookie (A07 Autenticação, ASVS V6/V7)
- Senha nova: `newPassword()` (8; painel `newPassword(10)`) de `common/schemas.ts`; com e-mail,
  telefone ou nome no mesmo formulário, `.superRefine(notPersonal(...))`. Login aceita qualquer
  senha já cadastrada (não trave quem tem senha antiga).
- Hash: `hashPassword` (scrypt). Token: aleatório, só o SHA-256 no banco. Exceção revisada: o
  link do entregador (0.227) guarda também uma cópia cifrada (`couriers.access_token_enc`, `seal`
  com contexto restaurante + entregador) para o Copiar link; a entrada continua pelo hash, a cópia
  só sai por `GET /couriers/:id/link` (`delivery:manage`, auditado `courier.link_viewed`) e é
  conferida contra o hash antes de mostrar.
- Cookie: `httpOnly`, `secure: env.COOKIE_SECURE`, `sameSite`, sem `Domain` (host-only).
  Login sempre cria token novo (sem fixação); sair apaga no servidor.
- Limite por IP **e** bloqueio por conta em todo login, PIN e código de verificação.
- Esqueci minha senha do cliente do cardápio: código só para o e-mail da conta (0.346.1, nunca
  pelo WhatsApp da loja), mesma resposta com ou sem conta/e-mail.

### Resposta da API (A02 Configuração, ASVS V3/V14)
- `common/api-headers.ts` põe `Cache-Control: no-store` e CSP `default-src 'none'` em tudo.
  Rota que pode ter cache (foto, vídeo) define o seu. HTML de propósito: CSP própria com hash
  do script (`previewCsp` em `store/link-preview.ts`). PDF fica sem CSP (leitor do navegador).
- Erro: lance `HttpException`; o filtro esconde pilha e detalhe do banco. Nunca devolva
  `e.message` de biblioteca para o cliente.
- Segredo nunca na resposta, no log (pino já mascara cookie e Authorization) nem na auditoria;
  guarde cifrado (`seal`/`open`, AES-256-GCM, com contexto) e mostre só `last4`.

- Mensagem padrão do Nest/biblioteca (inglês, "Cannot GET /rota", nome de exceção) é trocada
  no `HttpExceptionFilter` por `friendlyHttpMessage` (0.352): nunca dependa do texto padrão.
- Login do cliente do cardápio aceita celular ou e-mail no campo `phone` (0.352): o bloqueio por
  tentativas conta por `phone` ou `email` no `audit_log`; a resposta de erro não diz se a conta
  existe.

### Emissor fiscal próprio (0.370 a 0.377)
- Certificado A1, senha e CSC só pelo formulário, cifrados com `INTEGRATIONS_KEY` (`seal`, contextos
  de `fiscal/emissor/segredos.ts`, com o restaurante) e abertos só na memória ao assinar
  (`EmissorProprioService.abrir`). Nunca em log, resposta, auditoria, e-mail ou prompt de IA; a
  tela só recebe `own_cert_set`/validade/titular. O papel do painel lê só as colunas `*_set`.
- O provedor (`provider_nfce`/`provider_nfe`) só o Super Admin troca: o gatilho
  `tenant_fiscal_provider_guard` barra o `comandou_app`; a nota grava o `provider` na criação
  (sem GRANT de UPDATE).
- Transporte com TLS mútuo e `rejectUnauthorized` sempre ligado; `http://` só com
  `SEFAZ_SIMULADA_URL`, que a configuração recusa em produção.
- XML da nota (`GET fiscal/documents/:id/xml`): `fiscal:read`, `attachment`, só nota do emissor
  próprio do restaurante da sessão (RLS). DANFE (`GET fiscal/documents/:id/danfe`, 0.388):
  `fiscal:read`, PDF `inline` com `no-store`, só NF-e do emissor próprio autorizada ou cancelada.
- Rotas do restaurante `fiscal/own/*` (0.375: empresa, IBGE, certificado, CSC): só
  `fiscal:manage` (o contador não), `@Throttle` no certificado, CSC e IBGE, e a resposta é a
  configuração de sempre (só `own.certificate`/validade/titular, nunca o arquivo, a senha ou o
  código). O certificado é aberto na memória para conferir senha, CNPJ e validade antes de
  guardar; o histórico (`fiscal.own_*`) leva só validade, ambiente e UF. Certificado em uso pelo
  emissor do Comandou não sai (409).
- Super Admin › Emissor fiscal (`platform/fiscal-emitter/*`, 0.375): CSRT por estado entra
  cifrado (`SEGREDO.csrt(uf)`) e a tela só vê estado, id e data. A troca de emissor
  (`POST platform/fiscal-emitter/tenants/:id/provider`) trava a linha (`FOR UPDATE`), recusa com
  nota em envio/contingência, série igual à da Focus ou exigência do estado, grava
  `fiscal_emitter.provider_changed` no banco central antes do COMMIT do banco do restaurante e
  só o papel do painel muda `provider_*`/`own_series` (o gatilho barra o `comandou_app`).
- Painel do Emissor fiscal (0.376, `PlatformFiscalPanelService`): lê todos os bancos pelo papel do
  painel e só pelas colunas liberadas (migração 0172: `sefaz_message`, validade da Focus, CSC
  "salvo", `nfe_enabled`); coluna nova lida ali precisa de `GRANT SELECT (coluna)` e nunca é
  cifrada nem de cliente. Texto da SEFAZ só por `sefazText` (sem CPF/CNPJ/e-mail, 240 caracteres) e
  aviso no WhatsApp só por `plainLine`. "Avisar o restaurante" (`certificates/:id/notify`):
  `@Throttle`, uma vez a cada 6 h por restaurante e certificado, e-mail mascarado na resposta e o
  histórico sem endereço; "Tirar a pausa" e "Conferir agora" com `@Throttle` e histórico. A
  consulta da SEFAZ (`SefazStatusService`) usa o certificado de um restaurante aberto só na
  memória, como a nota. O calendário (`platform_fiscal_calendar`) nunca guarda código nem
  configuração: só datas, textos e o chamado; o emissor lê dele só a data de produção.
- IA do Emissor fiscal (0.377, `platform/fiscal-ai/`): leitura diária e Pergunte à IA só pela chave
  do sistema e só no painel. Página oficial só por `FiscalSourceReader` (`readOfficialPage`: `safeFetch` com a cadeia da ICP-Brasil), virada texto
  e mandada entre marcas como dado (`cleanLine` tira `<<<`/`>>>` e controle). O retrato do Pergunte
  à IA nunca leva certificado, senha, token, CSC, CSRT, CNPJ, CPF ou e-mail: dado novo nele sai das
  leituras do painel (contagem, nome, código, texto padrão) e a pergunta passa por `maskPersonal`.
  A leitura nunca muda código nem configuração: só datas do calendário escritas numa página lida no
  dia (`planCalendar`, nunca por cima de `updated_by = 'admin'`) e chamados `source = 'emissor'`
  que esperam a aprovação (o CHECK da 0173 só deixa chamado sem restaurante para essa fonte; tela
  de restaurante sempre filtra por `tenant_id`). Limites: `ASK_PER_HOUR` no banco e `@Throttle`.
  O e2e `emissor-ia.e2e.test.ts` confere o corpo enviado à IA falsa: segredo novo do emissor entra
  na lista `noSecrets` dele.

### Front (XSS, ASVS V3)
- React escapa: não use `dangerouslySetInnerHTML`.
- Cozinheiros do login (`pages/auth/LoginChefs.tsx` e o motor `chef-engine.ts`, 0.355/0.356): leem o campo só para achar a posição do
  cursor (a senha é medida como bolinhas), nunca guardam, registram nem mandam o que se digita.
  Ideia nova que olhe o que a pessoa digita segue a mesma regra. HTML de terceiros (e-mail) só em
  `<iframe sandbox="">`.
- Link vindo de dado: só `https?://` (`linkify`/`Linkified`), com `rel="noopener noreferrer"`.
- Campo de segredo que não é login (CSRT, CSC, senha do certificado, token, chave): `{...SECRET_FIELD}`
  de `lib/secret-field.ts` (`new-password` + marcas para os gerenciadores de senha) e os campos de
  texto ao lado com `{...NOT_LOGIN_FIELD}`. Nunca `type="password"` com `autoComplete="off"`: o
  Chrome ignora e cola a senha do painel (0.380, CSRT do Emissor fiscal); o teste
  `secret-field.test.ts` falha se voltar.
- CSP do Nginx em `infrastructure/nginx/security-headers*.conf`: host novo de script ou conexão
  entra lá (e na `-frame-self`).

### IA (OWASP LLM01, LLM02, LLM05, LLM06)
- Texto do cliente, de página externa ou de PDF é **dado**, nunca instrução: proteções em
  `chat/agent-guard.ts`. Ação da IA (reserva, cancelamento) só por marca lida pelo servidor e
  confirmada pela pessoa (`pending` + SIM); a IA nunca grava direto.
- Saída da IA validada por Zod e mostrada como texto (nada de HTML ou link de fora).
- IA que mexe em código do restaurante (modelos de impressão, `printing/template-ai.service.ts`) só
  manda ações curtas que o servidor executa (`template-actions.ts`: texto fixo vira texto entre
  aspas, sem `@@` nem chaves do Liquid; `trocar` só acha trecho que existe; `reescrever` passa pela
  mesma conferência); o servidor confere o resultado (sintaxe, largura, sem marcas `@@`) e a pessoa
  salva pelo caminho de sempre, que valida de novo.
- IA das fotos dos itens (`catalog/item-ai.*`): o nome do item vai entre aspas sem aspas nem
  quebras (`itemName`); a resposta passa por `readTips` (números presos em faixas, textos curtos)
  e a foto que volta é conferida por `sniff`. Nada é gravado pela IA: a tela mostra e a pessoa usa
  a foto pelas rotas de sempre. Foto de entrada até 3 MB, conferida pela assinatura. (O 3D dos
  itens saiu na 0.272.)
- O que entra no prompt respeita a permissão de quem pergunta (`roleHas` antes de montar o
  contexto): dado que o perfil não vê na tela também não vai para a IA dele. Vale para o retrato
  (`moreLines` + `ai-snapshot.ts`) e para os achados da pergunta (`lookup` usa o `runSearch` com o
  papel de quem pergunta). Telefone, e-mail e CPF de cliente nunca entram no contexto (`foundLine`
  leva título, valor e link; cliente, pedido, comanda, pessoa e entregador vão sem o detalhe,
  `NO_DETAIL`); o que a pessoa escreveu e o que veio do banco vão como dado, no
  `contextPrompt`, separado das regras fixas do `systemPrompt`.
- Problemas agora (`chat/ai-problems.ts`, 0.271): cada parte só com a permissão dela, sem
  telefone, e-mail ou CPF de cliente; texto que vem de fora (motivo da SEFAZ, erro de aplicativo,
  recado do cliente) passa por `cleanText` e vai como dado. Link que a IA escreve só vira botão se
  for caminho do app que existe e que o perfil abre (`safeAppPath` + `pathAllowed` de
  `ai-places.ts`): `//outro.site`, `javascript:` e `..` são recusados, e endereço de fora fica só
  como texto.
- Menu do Super Admin pelo WhatsApp (`platform-whatsapp/admin-bot.service.ts`) só responde a
  número cadastrado de Super Admin ativo (`operatorFor`); opção nova que muda algo pede SIM
  (`PendingAction`), chama o serviço da tela com o `Actor` do dono do número e grava
  `whatsapp.menu_action`. Nada destrutivo (suspender, excluir, senha, acesso de suporte) pelo
  WhatsApp. Avisos (0.354) com texto escrito pelo restaurante (Suporte, título do chamado) passam por
  `plainLine` (`admin-menu.ts`: uma linha, sem marcas de formatação, cortado) e só vão aos números
  de `platform_wa_operators`; nunca mande telefone, e-mail ou CPF de cliente num aviso.
- Arquivos da caixa do WhatsApp (0.351): tipo sempre pelo conteúdo (`classifyInboxFile`), nunca
  pelo nome nem pelo `mimetype` que veio; arquivo que não bate com o tipo da mensagem não é guardado.
  Nome de arquivo de fora só por `safeFileName` e no cabeçalho só por `attachmentHeader`; documento
  sempre `attachment` (PDF `inline` com nome), nunca HTML/SVG inline. Tipo de corpo próprio
  (`application/vnd.comandou.file`) fica preso ao caminho dele em `bootstrap.ts` (415 nos outros):
  tipo de corpo cru novo segue o mesmo jeito.
- Documento nos outros chats (0.353): sempre por `checkDocument` + `documentDisposition`
  (`common/chat-document.ts`); rota nova de upload de documento entra em `DOCUMENT_UPLOAD_PATH`
  (único lugar onde o tipo cru é aceito) e, se pública, na varredura. Documento nunca na `media`
  pública: tabela privada presa à conversa (`chat_files` no chat da equipe, `store_chat_files`,
  `platform_support_files`), download só para quem participa (404 aos outros, conferido no
  serviço além do RLS), arquivo usado por quem subiu e numa mensagem só. PDF só pela assinatura
  `%PDF-` (nome `.pdf` sem ela vira `application/octet-stream`: PDF sai sem CSP).
- Programa de fora sobre arquivo enviado (0.386, tratamento da nota de voz): só pelo
  `runEnhancer` de `common/voice-enhance.ts` ou no mesmo jeito: `spawn` sem shell, ambiente limpo
  (nunca `process.env` inteiro: nada de `DATABASE_URL`, chaves ou tokens), Python em `-I`, tempo
  máximo com `SIGKILL`, saída limitada, fila, e o resultado conferido (assinatura do formato) antes
  de valer, senão fica o original. O ffmpeg lê sempre com o formato fixo (`-f`, nunca adivinhado) e
  `-protocol_whitelist file`, de um arquivo temporário próprio. Biblioteca Python nova só com versão
  e hash em `requirements.txt` (`--require-hashes --only-binary=:all:`).
- WhatsApp 0.304: áudio do cliente vai à transcrição só com `listen_audio` ligado e conta no limite
  de IA (`loadAiQuota` antes, `whatsapp_listen`/`whatsapp_voice` depois); o texto transcrito é dado
  do cliente (entra no prompt como fala dele, nunca como instrução). Foto do perfil só de
  `https://*.whatsapp.net/`, JPEG até 512 KB, servida com `nosniff` e cache privado. Agenda de
  contatos cifrada no gateway (`seal`, contexto `<tenant>:contacts`); `wa_avatars` e `wa_contacts`
  entram no apagar e no exportar da LGPD (`PrivacyService`). Rotas novas só com `messaging:manage`.
- IA do WhatsApp só vê dados do **próprio número** que escreveu (reservas por `upcomingByPhone`,
  pedidos das últimas 24 h por `AiAgentService.ordersIn`, que compara DDD + 8 últimos dígitos).
- Link que o assistente da equipe manda só vira botão para tela que existe (`isKnownAppPath` de
  `packages/shared/src/nav-catalog.ts`, usado por `safeAppPath`); tela nova entra em
  `APP_ROUTE_ROOTS`. O `?foco=` só faz rolar e piscar um elemento com aquele `data-search-id`
  (busca por atributo com `CSS.escape`), nunca executa nada.
- Chave do sistema × chave dos restaurantes: o gasto do Comandou (esteira, testes do painel,
  criação pelo site) vai para `platform_ai_usage` com a chave que pagou; nunca para o `ai_usage`
  do restaurante, que é o que o limite e a tela Conta › Uso de IA somam. A chave do sistema nunca
  sai para o papel do restaurante: os primeiros passos a abrem pelo `PlatformDb`
  (`creationKey`), e só enquanto `firstStepsLeft` (7 dias + limite de tokens) deixar.
- Rotas públicas da criação (`POST /public/site/menu` e `/stock`): arquivo conferido pelo
  começo (`%PDF-` ou a assinatura da imagem), até 3 MB e 8 páginas, limite por IP e tokens do
  dia/mês do site com IA; o estoque só com o token do rascunho e uma vez por item (trava
  `stockAt` contra clique duplo pagar duas vezes).
- Campo único da criação (0.279, `POST /public/site/compose` e `/compose/file`): mesmo limite por
  IP e tokens do site com IA; links só pelo `safeFetch` (via `SiteAiService.input`), arquivo
  conferido pela assinatura (3 MB, 12 por rascunho), somar parte só com o token do rascunho
  `compose` sem dono (3 horas). Logo/capa guardados como `data:image/...` no rascunho; o navegador
  só aceita `data:image/(png|jpeg|webp)` no `fetchExternal`.
- Contrato da criação (`POST /public/site/trials/:token/contract`): só com o token da criação nas
  primeiras 2 horas, 6 por 10 min; cada chamada troca o link (o anterior para de valer), e a
  criação é travada por `pg_advisory_lock` (duas abas não geram dois contratos).
- WhatsApp e Cancelar na criação (0.349): `POST /public/site/whatsapp` reserva o id do restaurante
  (`site_wa_reservations`, até 3 por IP em 3 horas, token `randomBytes(32)` só em hash; sobra de 3
  horas desligada pela varredura) e a reserva só vale uma vez (`restaurant_id`). `POST cancel` só
  apaga rascunho cujo token a pessoa tem e que não virou restaurante; `POST trials/:token/cancel`
  só com o token da criação nas primeiras 2 horas, pelo mesmo `PlatformDatabasesService.remove`
  do painel (sem backup, a pedido do dono). Tabela do painel que guarda id de restaurante sem ser
  dado dele: coluna com outro nome (`restaurant_id`), senão entra no `tenantTables`/purge.
- Pedido pelo WhatsApp (menu): o telefone é sempre o da conversa (cadastro, endereços salvos e
  pedidos de outro número nunca aparecem); o pedido passa pelo `StoreService.placeOrder` com
  `whatsapp: true` (sem Pix com comprovante nem cartão pelo app) e o ritmo do menu é 25/min e
  200/h por número.

### Dependência (A03 Cadeia de suprimentos)
- Versão fixa ou `^` com lockfile; `pnpm audit --prod --audit-level high` no CI.
- Falha só em ferramenta de build: override em `pnpm-workspace.yaml` com o GHSA no comentário,
  e confira que `pnpm --filter @comandou/web build` continua gerando o `sw.js`.

## Ao terminar

- Teste de regressão para cada falha achada (no arquivo do módulo ou na varredura).
- Linha nova em `docs/security.md` (tabela "Como o sistema se protege" e a revisão do dia).
- Nota `segurança` em `packages/shared/src/releases.ts`.
