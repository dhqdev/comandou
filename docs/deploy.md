# Deploy (Docker Swarm + Portainer + Traefik)

> Para instalar do zero em um comando, veja [install.md](install.md). Este guia é o detalhe da stack.

> Nada foi implantado. Este guia foi escrito sem acesso ao servidor; os nomes do entrypoint e do certresolver do Traefik existente estão **pendentes de validação** (R5 em [riscos](risks.md)).

## Topologia

- Rede pública **existente** `network_public` (Traefik). Não criar outra.
- Rede overlay `comandou_internal` com `internal: true` para Postgres.
- Serviços: `postgres` (1 réplica, volume local fixado em nó manager), `migrate` (one-shot), `api` (2 réplicas, `start-first`, rollback automático), `web` (2 réplicas).
- Traefik: `HostRegexp(^[a-z0-9-]+\.comandou\.com$) && PathPrefix(/api)` → API (prioridade 100); restante → web (prioridade 10). Health check de load balancer em `/api/v1/health/ready`.

## Compose × Swarm

| Recurso | Compose (dev) | Swarm (prod) |
| --- | --- | --- |
| `build` | sim | não: imagens versionadas no GHCR |
| `depends_on: condition` | sim | não existe: migração é serviço one-shot e a API tolera banco indisponível no `ready` |
| labels Traefik | `labels` | `deploy.labels` |
| segredos | `.env` | `docker secret` + variáveis `*_FILE` |
| TLS | não | certresolver do Traefik existente |

## Secrets

Crie no manager (os valores não aparecem em logs nem no Portainer):

```bash
printf '%s' 'senha-superuser'  | docker secret create comandou_pg_password -
printf '%s' 'senha-owner'      | docker secret create comandou_owner_password -
printf '%s' 'senha-app'        | docker secret create comandou_app_password -
printf '%s' 'postgres://comandou_app:senha-app@postgres:5432/comandou'     | docker secret create comandou_db_app_url -
printf '%s' 'postgres://comandou_owner:senha-owner@postgres:5432/comandou' | docker secret create comandou_db_owner_url -
# Etapa 5: chave que cifra tokens da Focus NFe e do WhatsApp (guarde uma cópia fora do servidor)
openssl rand -base64 32 | tr -d '\n' | docker secret create comandou_integrations_key -
# WhatsApp por QR Code: token interno API ↔ gateway e chave das sessões
openssl rand -hex 32       | tr -d '\n' | docker secret create comandou_wa_gateway_token -
openssl rand -base64 32    | tr -d '\n' | docker secret create comandou_wa_session_key -
# Etapa 6: painel Super Admin, métricas, domínios dos clientes e backups
printf '%s' 'senha-platform'   | docker secret create comandou_platform_password -
printf '%s' 'postgres://comandou_platform:senha-platform@postgres:5432/comandou' | docker secret create comandou_db_platform_url -
openssl rand -hex 32       | tr -d '\n' | docker secret create comandou_metrics_token -
openssl rand -hex 32       | tr -d '\n' | docker secret create comandou_traefik_provider_token -
# Backups: o bucket do Backblaze B2 é configurado no painel (Super Admin → Backups), sem secret.
# Super Admin criado no primeiro deploy (ver install.md#super-admin)
printf '%s' 'senha-com-12-ou-mais-caracteres' | docker secret create comandou_platform_admin_password -
head -c 20 /dev/urandom | base32 | tr -d '=\n' | docker secret create comandou_platform_admin_totp -
```

A partir da 0.4.0 a stack inclui um Redis interno (filas BullMQ e tempo real entre réplicas),
sem porta exposta e com volume próprio (`comandou_redisdata`), e o serviço `whatsapp-gateway`
(Baileys): uma réplica só, sessões cifradas no volume `comandou_wadata`, sem porta publicada; só a
API fala com ele. Ele usa a rede `comandou_egress` para sair para a internet (WhatsApp).
Perder `comandou_wa_session_key` obriga cada restaurante a ler o QR Code de novo.

## Etapa 6 (0.5.0): o que muda numa instalação existente

1. **Papel do painel no banco.** O script de init do Postgres só roda em volume novo. Numa
   instalação que já existe, crie o papel antes de atualizar (a migração 0007 recusa rodar sem ele):

   ```bash
   docker exec -it $(docker ps -q -f label=com.docker.swarm.service.name=comandou_postgres) \
     psql -U postgres -d comandou -c "CREATE ROLE comandou_platform LOGIN PASSWORD '<a mesma do secret>' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS CONNECTION LIMIT 10" \
     -c "GRANT CONNECT ON DATABASE comandou TO comandou_platform"
   ```

   (digite a senha no prompt interativo em vez de deixá-la no histórico, se preferir: `\password comandou_platform`).
2. **Secrets novos** (lista acima) e o arquivo `/etc/comandou/deploy.env` (abaixo).
3. **Primeiro administrador** do painel, pela CLI (o painel não cria administradores). A rede
   interna não aceita contêineres avulsos, então a CLI roda dentro de um contêiner da API, que já
   tem a `INTEGRATIONS_KEY`; a URL do dono e a senha são digitadas sem eco e não ficam no histórico:

   ```bash
   read -rsp 'URL do dono: ' OWNER_URL; echo; read -rsp 'Senha do admin: ' ADMIN_PW; echo
   docker exec -it \
     -e DATABASE_OWNER_URL="$OWNER_URL" -e PLATFORM_ADMIN_PASSWORD="$ADMIN_PW" \
     -e INTEGRATIONS_KEY_FILE=/run/secrets/comandou_integrations_key \
     $(docker ps -q -f label=com.docker.swarm.service.name=comandou_api | head -1) \
     node dist/platform/platform-admin-cli.js voce@empresa.com "Seu nome"
   unset OWNER_URL ADMIN_PW
   ```

   Ela imprime **uma vez** o endereço `otpauth://`: adicione no aplicativo autenticador e não guarde
   em outro lugar. O painel fica em `https://admin.comandou.com` (o certificado curinga já cobre).
4. **Plano padrão.** Sem planos, nenhum restaurante tem limite. Crie os planos no painel e marque
   um como padrão para os restaurantes novos.

### `/etc/comandou/deploy.env`

Valores **não secretos** do servidor, lidos pelo `install.sh` (permissão 600, dono root):

```bash
COMANDOU_BASE_DOMAIN=comandou.com
COMANDOU_HEALTH_URL=https://demo.comandou.com
TRAEFIK_ENTRYPOINT=websecure
TRAEFIK_CERT_RESOLVER=letsencryptresolver
TRAEFIK_CUSTOM_CERT_RESOLVER=letsencrypt-http
```

### Domínios próprios dos restaurantes (Traefik)

Os domínios verificados chegam ao Traefik pelo **provider HTTP**. Na configuração estática do
Traefik existente (pendente de validação no servidor):

```yaml
providers:
  http:
    endpoint: http://comandou_api:3000/api/v1/internal/traefik?token=<conteúdo de comandou_traefik_provider_token>
    pollInterval: 30s
    # Traefik 3: pode usar `headers: { Authorization: Bearer <token> }`. Traefik 2.x não aceita
    # cabeçalhos no provider HTTP; use o token na URL (?token=...), que a API também aceita.
certificatesResolvers:
  letsencrypt-http:
    acme:
      email: voce@empresa.com
      storage: /letsencrypt/acme-http.json
      httpChallenge: { entryPoint: web }
```

O Traefik precisa alcançar a API pela rede `network_public`. Cada domínio pede o próprio
certificado por HTTP-01, então o cliente aponta o domínio (CNAME ou A) para o servidor **antes**
de verificar.

### Endereço de cada restaurante (padrão da stack)

A stack já vem com `TRAEFIK_TENANT_HOSTS=true` e sem regra coringa nas labels: na primeira subida
só `admin.<domínio>` fica no ar; cada restaurante ganha `<slug>.<domínio>` quando é criado no
painel. O provider HTTP lista `admin.<domínio>` e o `<slug>.<domínio>` de cada restaurante ativo
ou suspenso (função `app_tenant_slugs()`, migrações 0011 e 0020; o suspenso continua com
endereço para mostrar o aviso de suspensão). Endereço que não é de nenhum restaurante não tem
rota nem certificado. Para o certificado coringa (`*.comandou.com`, DNS-01), use o overlay
`wildcard.yml`, que volta à regra coringa e desliga esta lista. O
Traefik consulta a cada 30 s e emite um certificado HTTP-01 por endereço; restaurante novo abre em
até ~1 minuto, sem editar a stack. Variáveis opcionais: `TRAEFIK_TENANT_CERT_RESOLVER` (resolver
HTTP-01 dos endereços; vazio usa `TRAEFIK_CUSTOM_CERT_RESOLVER`), `TRAEFIK_API_SERVICE` e
`TRAEFIK_WEB_SERVICE` (nomes dos serviços **com o sufixo do provider** do seu Traefik, ex.:
`comandou-api@docker`). Com esta opção, não use as regras fixas por `Host(...)` nas labels da
stack. O Let's Encrypt limita a 50 certificados novos por semana por domínio.

### Monitoramento

`GET https://<qualquer restaurante>/api/v1/metrics` com `Authorization: Bearer <comandou_metrics_token>`
(sem o token: 404). Exemplo de alvo no Prometheus: `bearer_token_file` com o token e
`metrics_path: /api/v1/metrics`. Métricas: duração e contagem de requisições por rota/método/status,
pool do banco, filas e as padrão do Node.

Por restaurante (opcional, `METRICS_PER_TENANT=true` na API): `comandou_tenant_http_requests_total`,
`comandou_tenant_http_request_seconds_total` e `comandou_tenant_http_server_errors_total`, com o
rótulo `tenant` igual ao slug e sem rota (a quantidade de séries cresce só com o número de
restaurantes). Servem para ver quem mais usa o sistema, por exemplo
`topk(5, rate(comandou_tenant_http_request_seconds_total[1h]))`, e decidir quem precisa de banco
dedicado ([ADR 0011](decisions/0011-banco-dedicado-por-cliente.md)).

### Ajustes do Postgres

- **Já vêm com a versão nova** (0.391, nada a fazer): cada transação de restaurante leva `jit`,
  `random_page_cost`, `effective_cache_size` e `work_mem` próprios (`TUNING` em
  `apps/api/src/database/database.service.ts`). Vale no banco central, no próprio, em outro servidor
  e atrás do PgBouncer.
- **Só com o deploy da stack:** `shared_buffers` (256 MB) está no `command` do serviço `postgres` de
  `comandou-stack.yml`. O botão Atualizar do painel troca só as imagens, então este ajuste entra
  quando o instalador ou o `docker stack deploy` rodar de novo. O Postgres reinicia uma vez: faça
  fora do horário de movimento. Conferir: `SHOW shared_buffers`.
- `TENANT_CACHE_MS` (padrão 3000): por quanto tempo a API lembra de qual restaurante é um endereço.
  `0` desliga.

### PgBouncer (opcional)

Quando o número de conexões crescer, coloque o PgBouncer (modo transação) entre a API e o Postgres
com o overlay [`infrastructure/swarm/pgbouncer.yml`](../infrastructure/swarm/pgbouncer.yml):

```bash
printf '%s' 'postgres://comandou_app:senha-app@pgbouncer:5432/comandou' | docker secret create comandou_db_app_pooler_url -
docker stack deploy -c infrastructure/swarm/comandou-stack.yml -c infrastructure/swarm/pgbouncer.yml comandou
```

Só a API passa por ele. Migrações e o painel Super Admin continuam direto no Postgres (usam travas
de sessão). Para voltar, faça o deploy sem o overlay. A senha no endereço não pode ter caracteres
que precisem de escape em URL (as geradas com `openssl rand -hex` servem).

### CrowdSec (bloqueio de ataques)

Opcional, recomendado. Stack `crowdsec` que lê o log do Traefik e bloqueia IPs de ataque pelo
plugin do CrowdSec no próprio Traefik. Liga com `sudo scripts/crowdsec.sh` (ou no final do
instalador), que faz na ordem certa: plugin no Traefik, CrowdSec no ar e só então o bloqueio nas
rotas (overlay [`infrastructure/swarm/crowdsec.yml`](../infrastructure/swarm/crowdsec.yml), que o
instalador inclui com `COMANDOU_CROWDSEC=1` no `deploy.env`). Tudo em [crowdsec.md](crowdsec.md).

### Agente do servidor (abas “Servidor”, “VM” e “Terminal” do painel)

O painel Super Admin mostra CPU, memória, disco e rede da VM, os serviços e containers do Docker,
limpa o Docker, reinicia serviços e mostra logs por meio de um serviço pequeno, o agente, com o
overlay [`infrastructure/swarm/agent.yml`](../infrastructure/swarm/agent.yml). O instalador já
inclui o agente (desde 0.133.0; `COMANDOU_AGENT=off` no `deploy.env` para tirar). À mão:

```bash
openssl rand -hex 32 | tr -d '\n' | docker secret create comandou_agent_token -
sudo mkdir -p /var/lib/comandou/vm
docker stack deploy -c infrastructure/swarm/comandou-stack.yml -c infrastructure/swarm/agent.yml comandou
```

O agente usa a mesma imagem da API (`node dist/host-agent/main.js`), fica só na rede interna e
exige token. Ele monta o socket do Docker, o `/proc`, a raiz do servidor (só leitura) e a pasta
`/var/lib/comandou/vm`. Acesso ao socket do Docker equivale a administrador do servidor, então o
agente só tem ações fixas: limpar containers parados, imagens e cache de build (nunca volumes),
reiniciar um serviço (`docker service update --force`), ler as últimas linhas de log e trocar
Postgres/Redis/Traefik pela compilação nova da mesma tag. Toda ação fica na auditoria do painel.

### Aba Terminal (0.358)

Infraestrutura › Terminal dá acesso completo à VM como root, no navegador (xterm). Digite o código
do autenticador e clique **Abrir terminal**; **Colar** manda para o terminal o que você copiou
(também funciona Ctrl+Shift+V) e **Fechar** encerra. Como funciona: a API troca o código por um
passe de 60 s, de uso único (`POST /platform/server/terminal/ticket`), o navegador abre o
WebSocket `/api/v1/platform/terminal/ws` e a API pede ao agente `GET /v1/terminal` (Upgrade). O
agente cria um contêiner privilegiado com a imagem dele (rótulo `comandou.terminal`, PID, rede e
disco do host em `/host`) que entra na VM pelo `nsenter` e abre `bash -l`; o tamanho da janela
segue por `POST /v1/terminal/:id/resize`. No máximo 3 terminais ao mesmo tempo; parado por 30 min
fecha sozinho; os que sobrarem são derrubados quando o agente sobe. A auditoria guarda abrir,
fechar (tempo e quantos caracteres foram digitados, nunca o conteúdo) e o código errado. Imagem
diferente para o terminal: `AGENT_TERMINAL_IMAGE` no agente. O terminal precisa do agente da 0.358
ou mais novo (o Atualizar do painel já leva).

Na API: `HOST_AGENT_URL` (ex.: `http://agent:3200`) e `HOST_AGENT_TOKEN` (ou `_FILE`). Sem eles,
a tela mostra como instalar.

### Aba VM: sistema, atualizações, versões, limpeza e reinício (0.133.0)

Infraestrutura › VM mostra o sistema operacional (versão, kernel, fuso, relógio, se precisa
reiniciar), as atualizações do sistema (quantas, quais são de segurança, se incluem o Docker), as
versões de tudo que roda (Comandou, PostgreSQL, Redis, Nginx, Node.js, Traefik, CrowdSec, Docker
Engine, containerd, OpenSSH, OpenSSL...), o tamanho dos caches e onde está a instalação. Ações:

| Botão | O que faz no servidor |
| --- | --- |
| Procurar agora | `apt-get update` e coleta de novo |
| Só segurança / Atualizar tudo | instala as atualizações do apt (sem remover pacotes; `--force-confold` mantém as configurações) |
| Limpar a VM | `apt-get clean` + `autoremove`, diário do systemd (14 dias / 200 MB), logs rotacionados, cache de RAM (`drop_caches`) |
| Limpar o Docker | o mesmo da aba Servidor |
| Atualizar (componente) | Postgres/Redis/Traefik/CrowdSec na compilação nova da **mesma** tag, com rollback do Swarm |
| Reiniciar o Docker / a VM | `systemctl restart docker` / `systemctl reboot`; exige digitar REINICIAR |

Quem executa é o **ajudante da VM** ([`scripts/vm.sh`](../scripts/vm.sh)), no systemd do próprio
servidor, fora do Docker: `comandou-vm-info.timer` coleta tudo a cada 30 min em
`/var/lib/comandou/vm/info.json`, e `comandou-vm.path` roda `vm.sh run` quando chega um pedido em
`/var/lib/comandou/vm/pedidos/`. O agente só escreve o **nome** da ação; o `vm.sh` aceita só as da
lista, uma de cada vez, e grava o andamento e o registro em `jobs/` (o painel mostra). Instalar ou
reinstalar: `sudo /opt/comandou/scripts/vm.sh install` (o instalador faz). Tirar:
`sudo /opt/comandou/scripts/vm.sh uninstall`.

Lugar de cada coisa no servidor:

| Pasta | O quê |
| --- | --- |
| `/opt/comandou` | programa e instalador (`scripts/`, `infrastructure/`, `.comandou-version`) |
| `/etc/comandou/deploy.env` | configuração sem segredos (segredos ficam nos Docker secrets) |
| `/var/lib/docker/volumes` | dados: banco, arquivos dos restaurantes, sessões do WhatsApp |
| `/var/lib/comandou/vm` | conversa do painel com a VM (info, pedidos e registros) |
| `/var/log/comandou` | logs de cada instalação/atualização |

Se o instalador for rodado de outra pasta (ex.: um clone em `~/comandou`), ele oferece copiar tudo
para `/opt/comandou` e continua de lá; a aba VM avisa quando a instalação está fora do padrão.

### Abrir o sistema de um restaurante (acesso de suporte)

No painel, “Abrir sistema” gera um link de uso único que vale 2 minutos e só no endereço daquele
restaurante (`/suporte#token`; o token fica no fragmento, que não vai para logs). Ele abre uma
sessão como o dono (ou o membro escolhido na aba Equipe), de no máximo 2 horas, com um aviso
“Acesso de suporte” no topo. Fica registrado na auditoria do painel e no histórico do restaurante.

### Atualizar o sistema pelo painel

Tela “Servidor” → seção “Versão”. O painel consulta a última release do GitHub
(`UPDATE_RELEASES_REPO`, padrão `dhqdev/comandou`). Com o repositório **privado**, essa consulta
precisa de `UPDATE_GITHUB_TOKEN` na API (token fino só leitura, permissão *Contents: read* no
repositório); sem token, o painel olha as próprias imagens no GHCR (`UPDATE_IMAGE_PREFIX`) e usa a
maior tag `vX.Y.Z` presente em todas, o que basta enquanto os pacotes forem públicos. Se os
pacotes também ficarem privados: use um token clássico com `read:packages` em
`UPDATE_GITHUB_TOKEN` e, no agente, `AGENT_REGISTRY_USER` + `AGENT_REGISTRY_TOKEN` (ou `_FILE`);
o agente manda esse login ao Docker ao conferir a imagem e ao atualizar cada serviço (como
`--with-registry-auth`). Os nós do Swarm também precisam de `docker login ghcr.io` para o
“Re-pull” do Portainer. O botão “Atualizar sistema” pede ao agente o botão “Atualizar sistema” pede ao agente
para trocar a tag das imagens `ghcr.io/dhqdev/comandou-*` nos serviços do Swarm, nesta ordem:
migração, demais serviços e, por último, o próprio agente. Regras de segurança: só muda a tag
(o repositório da imagem é sempre o que já está no serviço; prefixo em `AGENT_IMAGE_PREFIX`), só
aceita `vX.Y.Z`, confere a imagem no registro antes de começar, para tudo se a migração falhar e
usa o rollback do Swarm (`failure_action: rollback`) se um serviço não subir. Com todos os serviços na versão nova (antes de reiniciar o agente), o agente limpa contêineres
parados, imagens sem uso, cache de build e volumes **anônimos** sem uso (nome de 64 hex, sem
rótulo de stack). Volumes com nome (banco, uploads, backups) nunca são apagados. Se a
atualização falhar, nada é limpo. Se a stack for reaplicada no Portainer, ela volta à versão escrita nela (use `:latest`
na stack para que “Re-pull” e o painel andem juntos). A primeira vez que esta função existe, é
preciso atualizar a stack à mão, porque o agente em execução ainda é o antigo.

**Atualização parada no meio (0.230).** Cada serviço mostra há quanto tempo está trocando. Se a
troca passa de 3 minutos (10 na migração), a tela oferece **Destravar e continuar** e
**Reiniciar <serviço>**, sem ir ao Portainer:

- *Destravar e continuar* (`POST /platform/server/update/resume` → agente `POST /v1/update/resume`)
  larga a atualização em curso (o laço antigo para no próximo passo, sem mexer em mais nada) e
  começa de novo na mesma versão. O plano pula o que já está na versão nova e refaz, com
  `ForceUpdate`, o serviço que tem a tag nova mas ficou `updating`/`paused` no Swarm.
- *Reiniciar* é o mesmo reinício da lista de serviços (`docker service update --force`).
- O próprio agente também se destrava: se o prazo (5 min) estoura e as tarefas já estão de pé na
  imagem nova, segue em frente (o Swarm às vezes não marca "concluído"); senão, reinicia o serviço
  uma vez e espera mais um prazo antes de desistir.
- O andamento fica gravado em `/var/lib/comandou/vm/atualizacao.json` (dentro do agente,
  `/host/comandou-vm`; `AGENT_UPDATE_STATE` muda o caminho). Se o agente reiniciar no meio, a tela
  mostra a atualização como interrompida, com **Continuar atualização**, em vez de sumir.

### Consumo e operação de cada restaurante

No painel, a página de cada restaurante tem as abas **Operação** (pedidos, faturamento, horários,
canais, pagamentos, caixa, entregas, estoque, notas, WhatsApp, impressoras e atividade da equipe,
sempre dos últimos 30 dias) e **Consumo** (tamanho dos dados no banco por tabela, quem está online
e, com `METRICS_PER_TENANT=true` na API, requisições e tempo de servidor). A tela “Servidor” traz o
ranking de todos. São só agregados (funções `platform_tenant_footprint` e `platform_tenant_operation`,
migração 0013): dados de clientes finais não saem. RAM e CPU são do servidor todo e não dá para
separá-los por restaurante; o contador de requisições é por réplica da API e zera a cada reinício.

### Banco próprio por restaurante (0.19.0)

Cada restaurante criado no painel ganha o banco `comandou_<endereço>` no mesmo Postgres
([ADR 0011](decisions/0011-banco-dedicado-por-cliente.md)). Quem cria, muda e exclui os bancos é o
serviço `backup`; por isso ele recebe também o secret `comandou_pg_password` e, ao iniciar, dá ao
papel `comandou_owner` as permissões `CREATEDB` e `pg_signal_backend` (só isso; servidores novos já
nascem assim pelo `01-roles.sh`). Sem o secret, o painel mostra o comando para rodar uma vez no
console do contêiner do banco. Atualização de uma instalação existente: aplique a stack nova
(o serviço `backup` ganhou o secret) e confira em *Restaurantes → (um restaurante) → Banco de
dados* que não há aviso de permissão.

O `comandou-migrate` aplica as migrações no banco central e depois em cada banco de restaurante
registrado (e em `TENANT_DATABASE_OWNER_URLS`, se houver). Se o central falhar, os outros não são
tocados; se um falhar, os demais seguem e o serviço termina com erro mostrando qual (sem senha no
log). Restaurantes antigos continuam no banco central até alguém usar *Mover para banco próprio*.

### Backups

Ver [backups](backups.md). O `install.sh` faz um backup antes de aplicar a stack e cancela a
atualização se ele falhar. Na primeira instalação o serviço ainda não existe e o passo é pulado
sozinho; `COMANDOU_SKIP_BACKUP=1` pula à força (só em emergência, fica no log).

## Etapa 7 (0.6.0): antes e depois de cada deploy

- **Antes**: `scripts/preflight.sh` (só lê; confere servidor, `deploy.env`, segredos, Traefik e DNS).
- **Depois**: `scripts/preflight.sh --deployed` (serviços, certificados, HSTS, saúde, métricas
  fechadas, bucket, idade dos backups, saída para Focus NFe, Meta e WhatsApp).
- Migrações 0008 a 0010 são aditivas. Em um banco grande já em produção, crie os índices da
  0009 antes, sem travar escritas:

  ```sql
  CREATE INDEX CONCURRENTLY IF NOT EXISTS orders_tenant_created_idx ON orders (tenant_id, created_at DESC);
  CREATE INDEX CONCURRENTLY IF NOT EXISTS cash_movements_tenant_created_idx ON cash_movements (tenant_id, created_at);
  ```

- Variáveis novas da API (opcionais): `RATE_LIMIT_PER_MINUTE` (300), `AUTH_ACCOUNT_LOCK_THRESHOLD`
  (10), `AUTH_ACCOUNT_LOCK_MINUTES` (15), `MAINTENANCE_INTERVAL_MINUTES` (360; 0 desliga).
- Alertas: [operação](operations.md#monitoramento).

## Deploy pelo GitHub (manual, com aprovação)

1. **Tudo em um workflow só (`ci.yml`, "Comandou (testes, imagens e Release)"), um run por push na
   `main`** (mudança só de documentação não roda). Ordem: testes → versão → imagens → tag e
   Release. A versão é a do `package.json` se ela ainda não tem tag, senão a próxima correção
   (`v0.8.1` → `v0.8.2` → ...). Constrói e publica `comandou-api`, `comandou-web`,
   `comandou-whatsapp-gateway` e `comandou-backup` no GHCR (amd64 e arm64) e **só no fim** cria a
   tag e a Release no GitHub; se algo falhar antes, não fica tag sem imagem. Para uma versão de
   funcionalidade (`0.9.0`), suba o número nos `package.json` e em
   `packages/shared/src/releases.ts`. Não implanta nada. Para republicar as imagens de uma tag
   existente: *Actions → Comandou → Run workflow* com a tag (sem rodar os testes).
2. Em *Settings → Environments*, criar `production` com **Required reviewers** e os secrets
   `DEPLOY_SSH_KEY` (chave só para deploy), `DEPLOY_KNOWN_HOSTS` (`ssh-keyscan` do manager, conferido
   à mão), `DEPLOY_HOST`, `DEPLOY_USER`. Opcional: variável `DEPLOY_PATH` (padrão `/opt/comandou`,
   um clone do repositório no manager).
3. *Actions → Deploy (produção) → Run workflow*, digitando a versão duas vezes. O job confere as
   imagens e espera a aprovação; aprovado, roda `scripts/install.sh --yes` no manager.

O workflow não foi executado ainda (não há servidor configurado).

## Certificados

`*.comandou.com` exige desafio **DNS-01** no Traefik (ex.: Cloudflare). Sem isso, cada restaurante pede um certificado HTTP-01 e o limite do Let's Encrypt (50 por semana por domínio registrado) vira gargalo.

## Instalação / atualização

Do zero, em um comando: [install.md](install.md). Com o repositório já no servidor:

```bash
COMANDOU_VERSION=v0.7.0 COMANDOU_HEALTH_URL=https://demo.comandou.com scripts/install.sh
```

O script valida SO e Docker, liga o Swarm e cria `network_public` e o Traefik se faltarem (com
confirmação), cria os secrets que faltam (nunca sobrescreve), aplica a stack, aguarda as migrações
(que criam o Super Admin na primeira vez) e roda `scripts/healthcheck.sh`. Não remove serviços,
redes, volumes nem secrets.

No Portainer: *Stacks → Add stack → Repository*, apontando para `infrastructure/swarm/comandou-stack.yml`, com as variáveis `COMANDOU_VERSION`, `COMANDOU_BASE_DOMAIN`, `PLATFORM_ADMIN_EMAIL`, `TRAEFIK_ENTRYPOINT`, `TRAEFIK_CERT_RESOLVER` (e, se quiser, `COMANDOU_DEMO=false` para não criar o restaurante de demonstração; ver [install.md](install.md#restaurante-de-demonstração)). Certificado coringa: acrescente `infrastructure/swarm/wildcard.yml`.

## Rollback

- Aplicação: `docker service rollback comandou_api` e `docker service rollback comandou_web` (ou redeploy com a tag anterior). O `update_config.failure_action: rollback` já reverte se o novo contêiner não ficar saudável.
- Banco: migrações são somente aditivas por regra; uma migração destrutiva exige plano próprio, backup verificado e autorização.

## Provisionar um restaurante

```bash
read -rsp 'URL do dono: ' OWNER_URL; echo; read -rsp 'Senha inicial do admin: ' PW; echo
docker exec -it -e DATABASE_OWNER_URL="$OWNER_URL" -e PROVISION_ADMIN_PASSWORD="$PW" -e PROVISION_PLAN=basico \
  $(docker ps -q -f label=com.docker.swarm.service.name=comandou_api | head -1) \
  node dist/provisioning/provision-cli.js <slug> "<Nome>" <email> "<Nome do admin>"
unset OWNER_URL PW
```

A partir da 0.5.0 o caminho normal é o painel Super Admin (*Restaurantes → Novo restaurante*), que
desde a 0.19.0 cria o banco próprio do restaurante; a CLI continua para automação e cria o
restaurante no banco central (dá para movê-lo depois pelo painel). Sem `PROVISION_PLAN`, usa o plano padrão (se houver).
