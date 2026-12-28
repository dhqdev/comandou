# Arquitetura

## Visão geral

**Monólito modular** (sem microserviços prematuros), multi-tenant em **PostgreSQL** (banco central + um banco por restaurante, [ADR 0011](decisions/0011-banco-dedicado-por-cliente.md)) com `tenant_id` + **Row-Level Security** + autorização no backend.

```
<slug>.comandou.com ──► Traefik ──┬─ PathPrefix(/api) ─► NestJS (apps/api) ─► PostgreSQL (rede interna)
                                  └─ demais caminhos ─► Nginx (SPA React, apps/web)
```

- API servida **no mesmo domínio** do restaurante sob `/api` → sem CORS, cookie de sessão host-only.
- Nginx serve apenas arquivos estáticos. Nada de dados de restaurante passa por ele ou é cacheado.
- PostgreSQL (e futuramente Redis) somente em rede interna (`internal: true`).

## Monorepo

| Pacote | Responsabilidade |
| --- | --- |
| `apps/api` | NestJS 11 (Express), Drizzle ORM, migrações SQL, provisionamento |
| `apps/web` | React 19 + Vite 7, Design System, PWA |
| `packages/shared` | Regras puras compartilhadas: dinheiro, slug, papéis/permissões |
| `apps/worker`, `apps/whatsapp-service`, `packages/ui`, `packages/contracts` | **Ainda não criados.** Entram quando houver código real (filas na Etapa 3+, WhatsApp na Etapa 5) |

## Módulos do backend (estado atual)

| Módulo | Estado | Notas |
| --- | --- | --- |
| `config` | ✅ | validação de ambiente com zod; segredos via `*_FILE` |
| `database` | ✅ | pool `comandou_app`, `withTenant()`, migrador SQL |
| `tenancy` | ✅ | classificação do Host, resolução via função `SECURITY DEFINER` |
| `auth` | ✅ | login, sessão opaca, logout/revogação, rate limit |
| `roles/permissions` | ✅ (padrão) | permissões por papel em `packages/shared`; configuração por tenant na Etapa 6 |
| `audit` | ✅ | gravação na mesma transação; app só faz INSERT/SELECT |
| `catalog` | ✅ | categorias, produtos, adicionais/variações, cardápio consolidado (`GET /menu`) |
| `orders` | ✅ | pedidos, estados, histórico, descontos/acréscimos, transferência entre comandas |
| `tables` (salão) | ✅ | comandas, transferência de mesa, pagamento dividido, fechamento de conta |
| `kitchen` | ✅ | fila por setor, avanço por item/pedido, reabertura auditada |
| `cash` + pagamentos | ✅ | sessões por terminal, livro-razão imutável, estornos, fechamento conferido |
| `reports` | ✅ (vendas) | faturamento × recebimentos, por canal, mais vendidos |
| `realtime` | ✅ | Socket.IO em `/api/ws`, sala por tenant, adapter Redis opcional (`REDIS_URL`) |
| `setup` | ✅ | setores de produção, mesas, terminais de caixa |
| `provisioning` | ✅ | idempotente e retomável; CLI e painel Super Admin, com plano |
| `platform` | ✅ | painel Super Admin em `admin.<base>`, papel `comandou_platform`, senha + TOTP (navegador confiável, só com "lembrar este aparelho", dispensa o 2º fator por 30 dias), auditoria própria |
| `plans` | ✅ | planos, assinaturas, limites e recursos por plano |
| `domains` | ✅ | domínio próprio com verificação TXT; provider HTTP do Traefik |
| `health` | ✅ | `live`, `ready` (banco, Redis, WhatsApp) e métricas Prometheus (inclui idade do último backup) |
| `maintenance` | ✅ | limpeza periódica de dados vencidos pela função `app_purge_expired()` |
| `mail` | ✅ | e-mail próprio: fila de saída com novas tentativas, entregue pelo Resend ([email.md](email.md)) |
| `community` | ✅ | comunidade do cardápio (0.301): perfis, posts com fotos e vídeos (até 30 s, duração lida no MP4 por `mp4-duration.ts`), curtidas, comentários (resposta da casa), seguidores, salvos, denúncias e a moderação em Loja online › Comunidade; rotas do cliente em `store/community/*` e da equipe em `community/*`; ajustes em `community_settings` (migração 0138) lidos pelo `GET /store` (`publicCommunityIn`) |
| demais | ⏳ | ver [roadmap](roadmap.md) |

Ordem dos guards globais: **Throttler → CSRF → Tenant → Sessão → Permissão**.

## Estratégia multi-tenant

Decisão: [ADR 0003](decisions/0003-multi-tenant-rls.md).

1. **Identificação**: `Host` → `<slug>.<base>` ou domínio personalizado **verificado**. Host malformado → 400; desconhecido → 404; tenant não `provisioned` → 403. `X-Forwarded-Host` só é aceito com `TRUST_PROXY=true` (atrás do Traefik).
2. **Autorização**: a sessão é buscada **com RLS do tenant resolvido**. Um cookie emitido para A não existe quando a requisição chega pelo host de B. O cookie não tem `Domain`, então o navegador nem o envia para outros subdomínios.
3. **Banco**: todas as tabelas de negócio têm `tenant_id` e política `tenant_id = app_current_tenant()`. O contexto é definido por `set_config('app.tenant_id', $1, true)` **dentro da transação**; ao fim (COMMIT/ROLLBACK) o valor some, então conexões reutilizadas no pool não herdam contexto. Sem contexto, nenhuma linha é visível.
4. **Papéis**:
   - `comandou_owner`: dono das tabelas. Usado **só** por migrações e provisionamento.
   - `comandou_app`: usado pela API. Não é dono, não é superusuário, **NOBYPASSRLS**, sem `DELETE` em lugar nenhum, sem `UPDATE` em auditoria.
   - Não usamos `FORCE ROW LEVEL SECURITY` porque o dono precisa enxergar tudo nas operações globais e nas duas funções `SECURITY DEFINER` (resolução de host e busca de login), que são estreitas e retornam só o necessário.
5. **Integridade**: chaves únicas `(tenant_id, id)` e FKs compostas. Um item de pedido de A não referencia produto de B **nem que a aplicação falhe** (testado inclusive com o dono, que ignora RLS).
6. **Nunca** se aceita `tenant_id` do cliente: os DTOs não têm o campo e o valor vem do contexto.

### Banco próprio por restaurante (0.19.0)

- Cada restaurante novo tem o próprio banco (`comandou_<endereço>`) no mesmo servidor, com as mesmas migrações e o mesmo RLS (defesa em profundidade). O banco central guarda a plataforma (restaurantes, domínios, planos, assinaturas, Super Admins, backups) e o registro `tenant_databases`.
- `DatabaseService.withTenant()` pede o pool ao `RegistryDatabaseRouter` (`apps/api/src/database/tenant-database.ts`); `withCentral()` fica no central. Restaurantes antigos sem registro continuam no central até serem movidos pelo painel.
- Criar, mover e excluir bancos são trabalhos (`tenant_db_jobs`) executados pelo serviço de backup. Detalhes em [ADR 0011](decisions/0011-banco-dedicado-por-cliente.md).


## Modelo de dados (implementado)

| Entidade | Escopo | RLS | Observação |
| --- | --- | --- | --- |
| `tenants` | global | sim (vê só o próprio) | status: requested, provisioning, provisioned, failed, recovering, suspended |
| `tenant_domains` | tenant | sim | domínio personalizado só vale com `verified_at` |
| `tenant_provisioning_steps` | tenant | sim (app só lê) | etapas, tentativas, último erro |
| `users` | global | sim (só membros do tenant atual) | e-mail único (citext); hash scrypt |
| `memberships` | tenant | sim | usuário × tenant × papel |
| `sessions` | tenant | sim | só o SHA-256 do token; expiração e revogação |
| `audit_log` | tenant | sim | somente inserção para a app |
| `categories`, `products` | tenant | sim | preço `NUMERIC(14,2)` |
| `orders`, `order_items`, `order_item_options` | tenant | sim | preço e nome congelados no item; `total = subtotal − desconto + acréscimo + entrega` (CHECK) |
| `order_status_history` | tenant | sim (só INSERT) | quem mudou, de/para, motivo |
| `option_groups`, `options`, `product_option_groups` | tenant | sim | variação = grupo com mín = máx = 1 |
| `production_sectors` | tenant | sim | canais atendidos, minutos de aviso/atraso |
| `dining_tables`, `tabs` | tenant | sim | no máximo uma comanda aberta por mesa (índice único parcial) |
| `cash_registers`, `cash_sessions` | tenant | sim | no máximo uma sessão aberta por terminal |
| `payments`, `payment_refunds`, `cash_movements` | tenant | sim (sem UPDATE/DELETE; só `refunded_amount` é atualizável) | livro-razão com sinal; estorno nunca apaga |
| `idempotency_keys` | tenant | sim | chave + hash do corpo + resposta |
| `tenant_counters` | tenant | sim | numeração de pedidos, comandas e sessões |
| `schema_migrations` | global | n/a | controle do migrador (só dono) |

Entidades planejadas por etapa (unidade, plano, assinatura, mesa, comanda, caixa, pagamento, estoque, entrega, fiscal, impressão, WhatsApp) estão no [roadmap](roadmap.md). Unidade (filial) entrará como `unit_id` + FK composta `(tenant_id, unit_id)` quando o primeiro cliente multiunidade exigir.

## Operação (Etapa 3)

Decisão: [ADR 0006](decisions/0006-operacao-pedidos-caixa.md).

- **Pedido**: preço e opções sempre do banco. Estados em `packages/shared/orders.ts` (`canTransition`). `payment_status` (a pagar/parcial/pago) é independente do status operacional.
- **Idempotência**: `POST /orders` aceita `Idempotency-Key`; pagamentos, estornos, sangria/suprimento e fechamento **exigem**. A chave é gravada na mesma transação da operação, com o hash do corpo: repetir devolve a mesma resposta; corpo diferente → 422; falha → nada fica gravado.
- **Travas** (sempre nesta ordem, para não haver deadlock): sessão de caixa (`FOR SHARE` em vendas/estornos, `FOR UPDATE` em sangria/suprimento/fechamento) → comanda → pedidos (por data, id) → pagamento.
- **Caixa**: cada venda, suprimento, sangria e estorno é um movimento com sinal. Esperado por forma de pagamento = soma dos movimentos. Fechamento grava esperado, contado e diferença; com diferença, observação é obrigatória.
- **Tempo real**: eventos são só avisos ("pedido X mudou") publicados depois do COMMIT; a tela busca o estado pela API e recarrega tudo ao reconectar. Evento recebido não prova persistência.
  - Áreas sem evento próprio (Financeiro, Clientes, Equipe, Agenda) são avisadas pelo `LiveChangesInterceptor` (`realtime/live-changes.interceptor.ts`): toda gravação da equipe em `/finance`, `/customers`, `/loyalty`, `/users`, `/agenda` publica `data.changed` com a área (a agenda só para a própria pessoa). Na tela, `useLiveData(areas, recarregar, outrosEventos)` de `lib/realtime.ts` junta vários avisos numa recarga e espera a aba voltar a aparecer. Área nova: uma linha em `AREAS` e o tipo `LiveArea` dos dois lados. Não use em tela de formulário (recarregar apagaria o que a pessoa está digitando).
  - **Entregador com login** (`role = driver`) não entra na sala da loja: só na dele e na `driversRoom` (`d:<restaurante>`). Todo `order.changed`/`delivery.changed` publicado vira, ali, um `runs.changed` sem dado nenhum (vários seguidos em 400 ms viram um só); a aba Disponíveis do app (`features/delivery/DriverPanel.tsx`, `live`) recarrega `GET /deliveries/available` na hora. Pelo link sem login não há conexão: a lista é consultada a cada 8 s.
  - **Sinal da conexão** no topo (`features/shell/ConnectionSignal.tsx` + `lib/connection-quality.ts`): a cada 5 s o app manda `rtt` pelo socket (o gateway só responde) e mede a volta; mediana das três últimas: até 150 ms 4 barrinhas, 350 ms 3, 800 ms 2, acima disso (ou sem resposta) 1; socket caído ou sem internet, 0.

## Desempenho do banco (0.391)

- **Transação do restaurante:** `BEGIN`, o restaurante (`app.tenant_id`), o tempo máximo e os ajustes do Postgres vão numa ida só (`DatabaseService.transaction`). Sem parâmetros `$1` de propósito: os ids passam antes pelo `checkScope` (só UUID).
- **Endereço → restaurante** fica até 3 s na memória da API (`TenantResolverService`, só restaurante no ar). Código que muda nome, endereço, domínio ou situação em `tenants` chama `RealtimeService.forgetTenant(id)` depois do COMMIT: limpa em todas as réplicas, sem recarregar telas. As mudanças de banco esperam 15 s, mais que essa memória.
- **Custo da ficha técnica** nos relatórios: sempre por `reports/item-cost.ts` (`itemCosts`, `orderCosts`), que soma cada ficha uma vez. Nunca volte à subconsulta por item vendido.
- **Busca** (`search/search.ts`): palavra e telefone viram expressão regular (`wordPattern`, `digitsPattern`) em vez de converter o texto de cada linha. Índice por texto não ajuda aqui, porque com RLS o Postgres não usa índice com operador que não é "leakproof".

## Dinheiro

- Banco: `NUMERIC(14,2)`; API: string decimal (`"12.90"`); memória: centavos inteiros (`packages/shared/money.ts`). Nunca `float`.
- Moeda: `tenants.currency` (padrão BRL). Arredondamento half-even somente quando houver fração de centavo (ex.: quantidade × preço).

## Autenticação e sessão

Decisão: [ADR 0004](decisions/0004-sessoes-opacas-cookie.md). Token aleatório de 256 bits em cookie `HttpOnly; SameSite=Lax; Secure` (produção), sem `Domain`. Banco guarda apenas o hash. Logout revoga no servidor. Escritas exigem o cabeçalho `X-Comandou-Request: 1` e, se houver `Origin`, ele deve ser o próprio host. Login: 5 tentativas/minuto por IP (configurável), auditoria de falhas e tempo constante para e-mails inexistentes.

## Frontend e PWA

- Design System próprio em `apps/web/src/design-system` (tokens CSS, tema claro/escuro com botão, moldura `AppFrame` igual no restaurante e no painel admin: barra de ícones no computador e abas embaixo no celular, componentes acessíveis, alvo de toque de 44 px).
- PWA: manifest, ícones, service worker gerado (Workbox) com cache **somente** de assets estáticos; `/api` é `NetworkOnly`. Atualização sozinha (0.265, `app/UpdatePrompt.tsx`): achou build nova no servidor, espera a pessoa parar de digitar e fechar a janela aberta (até 5 min, para não recarregar no meio de uma venda), mostra uma faixa fina no topo, limpa o cache e recarrega; cada build é tentada uma vez por aba (`claimReload`), sem loop.
  O aviso só aparece quando o `/version.json` do servidor é outro que a build aberta (ou quando não dá para perguntar ao servidor e há service worker novo esperando). Service worker em espera com a tela já na versão do servidor é ativado em silêncio (`updateServiceWorker(false)` em `UpdatePrompt.tsx`, desde a 0.172); antes o aviso voltava a cada entrada. `freshReload` manda `SKIP_WAITING` para o que estiver esperando antes de apagar os caches.
  Abertura (0.206): o `index.html` já traz o esqueleto da tela (`#cm-boot`, CSS próprio no `<head>`) e o `public/boot.js` (arquivo à parte por causa da CSP) aplica o tema salvo e vigia a abertura. Script ou estilo de `/assets/` que não chega (cópia guardada pelo service worker pedindo arquivo que não existe mais) limpa caches e service worker e recarrega uma vez (`sessionStorage cm.bootRescue`); se falhar de novo, ou passar de 15 s, mostra o aviso com "Tentar de novo". Antes o app instalado podia abrir em branco para sempre, porque nada do React chegava a rodar. O React troca o esqueleto pela `AppSkeleton` (mesmo desenho) e depois pela tela.
  Cardápio do cliente (0.211.2): em `/pedir` o `boot.js` marca `data-boot="menu"` (o `#cm-boot` mostra o bloco `.cm-msk`, no formato da loja em celular, tablet e notebook) e já pede `GET /store` (ou `/store?mesa=`) junto com os arquivos do app; a primeira chamada de `api()` para o mesmo endereço usa essa resposta (`takeBootFetch` de `lib/menu-boot.ts`). O React desenha o mesmo esqueleto (`app/MenuSkeleton.tsx`, CSS no `<head>`; o teste `MenuSkeleton.test.tsx` confere que é igual ao do HTML) na espera do arquivo e do servidor. O último cardápio fica no `localStorage` (`cm.menu:<endereço>`, até 14 dias e 1,5 MB) e aparece na hora ao recarregar, trocado pelo do servidor quando chega; 404/403 e a limpeza de cache do painel apagam a cópia. O tema da loja fica em `cm.storeTheme` para o esqueleto já abrir na cor certa. No servidor, o "Mais pedidos" fica 5 minutos em memória por restaurante (`StoreService.popularIn`, limpo pelo `onCacheClear`).
  Primeira tela do cardápio (0.390): `src/boot/start.ts` desenha o cardápio (`src/boot/first-menu.ts`, sem React) assim que o `GET /store` chega; o app assume a mesma tela quando termina de carregar, e um toque dado antes disso é repetido nele. As duas usam as mesmas classes e a mesma estrutura (`src/boot/first-menu.test.tsx` compara): mudou a tela, mude `first-menu.ts`. O CSS dela é recortado do CSS do app no build pelos nomes de classe escritos por extenso naquele arquivo (`build/first-menu.ts`).
  Dois service workers (0.390): `/sw.js` (Workbox) é só da equipe e guarda só os arquivos dela (`build/staff-files.ts`); o cliente usa `/sw-cardapio.js` (`public/sw-cardapio.js`, `lib/menu-worker.ts`), que guarda o que o cardápio usou e abre sem internet. O cliente recebe versão nova por `app/VisitorUpdate.tsx`, em silêncio e nunca na sacola, no pagamento ou no item; a equipe segue no `UpdatePrompt`. Os dois recarregam por `reloadToNewVersion`, que reaproveita os arquivos que não mudaram; `freshReload` (apaga tudo) fica para o resgate de uma abertura quebrada. A divisão dos arquivos do build mora em `build/chunks.ts`.
- Instalar no computador ou no celular: **Instalar o app** na tela Conta (`/conta`, `pages/account/AccountPage.tsx`) do sistema do restaurante (`app/InstallApp.tsx`). Chrome e Edge abrem o pedido do próprio navegador (`beforeinstallprompt`, guardado em `platform/pwa.ts`); iPhone, Safari do Mac e o resto recebem o passo a passo. Dentro do app instalado, o bloco vira "App instalado".
- Offline (`lib/offline.ts`, faixa `app/OfflineBanner.tsx`; painel, garçom, cozinha e entregador com funcionário logado): leituras da API ficam no aparelho (IndexedDB, 14 dias) e as gravações sem internet vão para uma fila que sobe na ordem quando a conexão volta, cada uma com `X-Comandou-Op` (o servidor não repete, `common/op-replay.interceptor.ts`). O que precisa do servidor na hora fica em `NEEDS_SERVER` e mostra o motivo. **Dinheiro sem internet (0.287):** receber em dinheiro (`/orders/:id/payments`, `/tabs/:id/payments` com `method: 'cash'`) e fechar a conta (`/tabs/:id/close`) entram na fila; cartão, Pix, caixa, estorno, nota e desconto não. A tela mostra o efeito na hora por `lib/offline-overlay.ts` (`withPending`: comanda paga, mesa livre, pedido pago por cima das leituras guardadas, só enquanto o envio está pendente) e a versão nova do pedido que o pagamento devolve passa para o "concluir" salvo depois (`versionsIn`). Escrita nova que deve valer sem internet e muda o que outra leitura mostra: regra em `withPending` + teste em `offline.test.ts`. O cardápio do cliente e os links públicos não usam a fila.

## Observabilidade

Logs JSON (pino) com `tenant` em cada requisição; `cookie`, `authorization` e `set-cookie` são removidos dos logs. Health: `/api/v1/health/live` e `/api/v1/health/ready`.

## Rede e implantação

Ver [deploy.md](deploy.md) e [development.md](development.md).
