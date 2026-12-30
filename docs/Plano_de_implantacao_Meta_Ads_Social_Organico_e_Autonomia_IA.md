# Plano Técnico de Implantação — Meta Ads, Redes Sociais Orgânicas (FB/IG) e Governança Granular de Agentes de IA no Portal YUX

> **Versão:** 2.3 (Aprovado para execução — Fase 0 iniciada; verificado contra `capability-policy.ts`, `autonomy-grants.ts`, `autonomous-preflight.ts` e `0100_portal_schema.sql`)
> **Status:** Pronto para aprovação final e início da Fase 0
> **Decisões Aprovadas:**
> 1. **App Meta Dedicado:** Criar 1 novo App Meta (`YUX Hub Marketing & Ads`) no mesmo Portfólio Empresarial já verificado (`908069556385083`) concentrando Social Orgânico (FB/IG) + Meta Ads, mantendo `YUX Hub Atendimento` (`28325415990443440`) 100% isolado para WhatsApp e Inbox Omnichannel em produção.
> 2. **Ordem de Execução:** **Fase 0 (Consolidação de Branch, Setup Meta & Isolamento) -> Fase 1 (OAuth & Ativos) -> Fase 2 (Governança Granular IA) -> Fase 3 (Social Orgânico + Simulador Multi-Dispositivo) -> Fase 4 (Meta Ads Completo reutilizando o Simulador) -> Fase 5 (Integração End-to-End com Agentes de IA) -> Fase 6 (App Review & Go-Live)**.
> 3. **Meta Muse / Muse Spark:** Postergado para etapa posterior. Esta implantação utiliza os modelos de IA já configurados no roteador da YUX somados ao **Advantage+ Creative** nativo da Meta Marketing API.

> **Princípio Inegociável (Zero Regressão):** A integração de **WhatsApp Tech Provider** (`YUX Hub Atendimento`, App ID `28325415990443440`, Business Portfolio `908069556385083`) já está aprovada e publicada em produção. Todas as mudanças descritas neste plano são **estritamente aditivas**, isoladas por variáveis de ambiente dedicadas, feature flags e novos contratos compatíveis, **sem renomear, quebrar ou alterar** classes, tipos, constraints `CHECK`, rotas, tabelas ou variáveis de ambiente usadas por WhatsApp, Omnichannel, Action Engine, CRM ou Agentes de IA existentes.

---

## 1. Visão Arquitetural Integrada

O Portal YUX já possui uma base sólida para este projeto: o **Action Engine** (`autonomy-grants.ts`, `capability-policy.ts`, `kill-switch-controls.ts`, `autonomous-preflight.ts`), o **Marketing Studio** (`content_items`, `editorial_calendar_items`, `publishing_connections`, `publishing_runs`), o módulo de **Campaigns** (`ad_provider_connections`, `campaigns`, `campaign_creatives`, `campaign_metric_snapshots`, `adsProvider.ts`), o fluxo/tabelas de OAuth e segredos (`providerOAuth.ts`, `provider_oauth_sessions`, `provider_integration_secrets`) e o **Harness de Agentes Python** (`ReadOnlyToolRuntime`).

Este plano conecta e completa essas engrenagens sem duplicar tabelas, chaves de capacidade ou motores de governança:

```mermaid
flowchart TB
    subgraph UI["Portal YUX (Frontend React)"]
        UI_CONN["Integrações da Empresa\n(Conectar Meta Ads + FB + IG)"]
        UI_ORG["Social Orgânico & Calendário\n(Compositor + Simulador Multi-Dispositivo)"]
        UI_ADS["Campanhas Meta Ads\n(Wizard 6 Etapas + Estatísticas Reais)"]
        UI_GOV["Central de Autonomia IA\n(Níveis L0-L4 + Matriz + Kill Switch)"]
        UI_APR["Central de Aprovações\n(Individual / Lote + Preview Fiel)"]
    end

    subgraph AI["Camada de Inteligência (Python Harness)"]
        PY_RT["ReadOnlyToolRuntime\n(Estritamente Somente-Leitura)"]
        LLM_ROUTER["LLM Router\n(Modelos YUX configurados)"]
    end

    subgraph GOV["Action Engine Governance (Backend TS)"]
        CAP_REG["CapabilityRegistry\n(campaign.* existentes + social.* novos)"]
        POLICY["resolveCapabilityDecision\n+ MarketingAutonomyProfile\n+ AccountAutonomyOverrides"]
        PREFLIGHT["evaluateAutonomousPreflight\n(Limites Financeiros, Marca, Horário)"]
        APPROVAL["action_approvals & AutonomyGrants\n(SHA-256 Hash Pinning)"]
        KILL["action_engine_kill_switches\n(Global / Org / Pack / Capability)\n+ Pausa por Conta em Overrides"]
    end

    subgraph WORKERS["Workers & Adaptadores (BullMQ + Vault)"]
        OAUTH["Meta Marketing OAuth Service\n(META_MARKETING_APP_ID + config_id\nreaproveitando provider_oauth_sessions)"]
        VAULT["provider_integration_secrets (AES-256-GCM)\n+ Monitoramento Proativo de Expiração"]
        W_SOC["Social Publishing & Insights Worker\n(FB Feed/Reels + IG Feed/Carrossel/Reels/Stories)"]
        W_ADS["Meta Ads Worker\n(Marketing API v25+ & Advantage+ Creative)"]
    end

    subgraph ISOLATED["Produção Isolada (Intocada)"]
        WPP["WhatsApp Tech Provider & Inbox\n(META_APP_ID 28325415990443440\n+ META_MARKETING_OAUTH_REDIRECT_URI\n+ meta-channel-oauth.ts + omnichannel.*)"]
    end

    UI_CONN --> OAUTH --> VAULT
    UI_ORG --> CAP_REG
    UI_ADS --> CAP_REG
    UI_GOV --> POLICY
    UI_GOV --> KILL
    UI_APR --> APPROVAL

    PY_RT --> LLM_ROUTER
    PY_RT -. "Propõe planos/rascunhos\n(nunca escreve direto)" .-> CAP_REG

    CAP_REG --> POLICY --> PREFLIGHT
    KILL --> POLICY
    PREFLIGHT -->|"Exige permissão"| APPROVAL
    APPROVAL -->|"Aprovado + Hash válido"| W_SOC
    APPROVAL -->|"Aprovado + Hash válido"| W_ADS
    PREFLIGHT -->|"Autônomo dentro dos guardrails"| W_SOC
    PREFLIGHT -->|"Autônomo dentro dos guardrails"| W_ADS

    VAULT --> W_SOC
    VAULT --> W_ADS
```

---

## 2. Blindagem contra Regressão e Contratos Imutáveis

Antes de escrever qualquer linha de código, ficam estabelecidas as seguintes **regras de preservação obrigatória**:

### 2.1. O que NÃO será alterado ou renomeado (Inventário Protegido)
| Área | Arquivos / Símbolos / Variáveis Protegidos | Regra de Segurança |
| :--- | :--- | :--- |
| **WhatsApp & Omnichannel Produção** | `META_APP_ID`, `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN`, `META_WHATSAPP_EMBEDDED_SIGNUP_CONFIG_ID`, **`META_MARKETING_OAUTH_REDIRECT_URI`** (usada em `backend/src/lib/meta-channel-oauth.ts:37` por `startMetaChannelOAuth`), `start-meta-channel-connect`, `meta-channel-oauth.ts`, `omnichannel.dispatchOutbound`, `omnichannel.retryOutbound`, `backend/src/jobs/handlers/omnichannel.ts` | **100% Intocáveis.** Nenhuma alteração de credencial, redirect URI, versão de API (`meta-channel-oauth.ts:91` permanece intocado para IG/Messenger inbox), escopo ou fluxo de envio/webhook do WhatsApp e Inbox. |
| **Action Engine Core** | `MissionMode` (`'shadow' \| 'prepare' \| 'assisted' \| 'autonomous'`), `AutonomyEnvelope`, `AutonomyGrant`, `CapabilityRegistry`, `resolveCapabilityDecision` (`capability-policy.ts`), `evaluateAutonomousPreflight` (`autonomous-preflight.ts`), `requestAutonomyGrant` (`autonomy-grants.ts`), `action_engine_kill_switches` (incluindo seu `CHECK (scope IN ('global','organization','pack','capability'))`) | **Sem quebra de tipos nem alteração de `CHECK` constraints existentes.** Novos controles entram de forma aditiva em tabelas próprias (`marketing_autonomy_profiles`, `marketing_account_autonomy_overrides`) consultadas pela camada de política. |
| **Capacidades Existentes** | `campaign.state.inspect`, `campaign.create_draft`, `marketing.creative.generate_draft`, `campaign.creative.attach_draft`, `marketing.creative.optimization_draft`, `campaign.provider.create_paused`, `campaign.provider.activate`, `campaign.provider.pause`, `campaign.metrics.snapshot`, `campaign.optimization.evaluate`, `campaign.budget.decrease_bounded`, `campaign.budget.increase` | **Reaproveitamento exato das chaves atuais.** Nenhuma duplicação de chave para ações já existentes; políticas e kill switches continuam apontando para uma única fonte da verdade. |
| **Tabelas Existentes Reaproveitadas** | `provider_oauth_sessions`, `provider_integration_secrets`, `editorial_calendar_items.status` (`planned\|ready\|scheduled\|published\|missed\|cancelled`), `campaign_ad_sets`, `campaign_ads`, `campaign_creatives`, `campaign_metric_snapshots`, `ad_provider_mutation_runs`, `publishing_runs` | **Zero tabelas duplicadas e zero `DROP`/`RENAME`.** Reuso direto da hierarquia `campaigns -> campaign_ad_sets -> campaign_ads -> campaign_creatives`, de `ad_provider_mutation_runs`, `provider_oauth_sessions`, `provider_integration_secrets` e `editorial_calendar_items.status`. |
| **Adaptadores Existentes** | `executeProviderAdapter` (`adsProvider.ts`), `executeSocialPublishingAction` (`socialPublishingProvider.ts`), `buildMarketingOAuthUrl` / `exchangeMarketingOAuthCode` (`providerOAuth.ts`) | **Manter assinaturas e retornos existentes.** Novas capacidades entram via campos opcionais ou novas funções exportadas. |
| **Agentes Python** | `ReadOnlyToolRuntime`, `ToolExecutionContext` (`workers/marketing-studio-agent-runtime/yux_agent_runtime/tool_runtime.py`) | **Preservar invariante estritamente somente-leitura.** Nenhuma ferramenta de escrita no harness Python; toda ação mutável passa obrigatoriamente pelo Action Engine TypeScript. |
| **Jobs BullMQ** | Payloads de `provider.functionInvoke`, `provider.syncMetrics`, `omnichannel.*` (`backend/src/jobs/registry.ts`) | **Manter schemas existentes.** Novas rotinas entram como novos `JobName`s aditivos. |
| **Rotas & Props Frontend** | Rotas existentes em `frontend/src/App.tsx` e props de `PortalCampaignsWorkspace.tsx`, `MetaCampaignBuilder.tsx`, `PortalMarketingStudioWorkspace.tsx` | **Props novas sempre opcionais (`?`).** Nenhum componente consumidor quebra. |

### 2.2. Controle de Branch, Numeração de Migrations e Feature Flags
1. **Gate Obrigatório de Consolidação de Migrations (Fase 0):**
   - As branches paralelas (`codex/agentes-yux-piloto`, `codex/company-strategy-portfolio`) já utilizam a faixa `0179`–`0189`, e a branch local `codex/whatsapp-saas-task2` possui migrations locais ainda não commitadas em `0179`–`0182` (com colisão já existente em `0179_crm_record_types`).
   - **Regra:** Este plano **não fixa números absolutos de migration**. As migrations estão identificadas por nomes lógicos (`M1` a `M4`) e **só receberão numeração sequencial definitiva após a consolidação da `main`**, sempre acima do maior número já existente na `main` consolidada.
2. **Feature Flags Aditivas (Default `false` em produção até validação):**
   - `META_MARKETING_OAUTH_ENABLED` — habilita OAuth de Meta Ads + FB/IG no Portal.
   - `META_ORGANIC_PUBLISHING_ENABLED` — habilita agendamento/publicação orgânica FB/IG e sincronização de insights.
   - `META_ADS_LIVE_MUTATIONS_ENABLED` — habilita criação/mutação real na Marketing API (quando `false`, mantém modo simulação/preparação seguro).
   - `MARKETING_AUTONOMY_V2_ENABLED` — habilita a Matriz Granular `L0`–`L4` e guardrails avançados na UI e no Action Engine.

---

## 3. Estratégia de App Meta, Permissões, Tokens e App Review

### 3.1. Arquitetura de Aplicativo Meta (Aprovada) e Convivência com Inbox Omnichannel
Criar **1 novo App Meta dedicado** — **`YUX Hub Marketing & Ads`** — dentro do **mesmo Portfólio Empresarial já verificado** (`908069556385083`):
- **Isolamento do `YUX Hub Atendimento` (`28325415990443440`):** A fila de App Review de Ads/Social jamais coloca em risco ou força re-revisão do WhatsApp Tech Provider em produção.
- **Nota operacional sobre Páginas Facebook (Inbox vs Marketing):** Como o inbox de **Instagram e Messenger** já roda no app `YUX Hub Atendimento` (usando `pages_messaging`, `instagram_manage_messages`, `pages_show_list`), clientes que utilizarem **tanto Atendimento Omnichannel quanto Publicação Orgânica/Ads** autorizarão **dois Apps distintos** na mesma Página do Facebook. A Meta suporta isso nativamente sem conflito, e a interface de *Integrações da Empresa* deixará clara a separação entre **"Canais de Atendimento"** e **"Marketing & Anúncios"**.
- **Credenciais 100% isoladas em `backend/src/config/env.ts` (sem tocar nas variáveis atuais):**
  - `META_MARKETING_APP_ID`
  - `META_MARKETING_APP_SECRET`
  - `META_MARKETING_ADS_REDIRECT_URI` *(nova variável dedicada; deve ser incluída em `OAUTH_ALLOWED_REDIRECT_URIS` — **nunca** reutilizar `META_MARKETING_OAUTH_REDIRECT_URI`, que pertence ao fluxo `start-meta-channel-connect` do WhatsApp/Inbox!)*
  - `META_MARKETING_LOGIN_CONFIG_ID` *(opcional/recomendado para **Facebook Login for Business** via `config_id`, mesmo padrão já adotado no WhatsApp)*
  - `META_GRAPH_VERSION` *(já existe em `env.ts` com `v25.0`; padronizar leitura em `adsProvider.ts`, `providerOAuth.ts` e `socialPublishingProvider.ts` para `env.META_GRAPH_VERSION || 'v25.0'`, removendo o fallback legado `'v20.0'` sem mexer em `meta-channel-oauth.ts`)*.

### 3.2. Fluxo de Login (`config_id`) e Ciclo de Vida Real dos Tokens Meta
1. **Facebook Login for Business (`config_id`):**
   - No fluxo de produção do Facebook Login for Business, a autorização na URL utiliza `config_id=<META_MARKETING_LOGIN_CONFIG_ID>` (configuração criada no painel do App Meta contendo os escopos desejados), em vez de apenas concatenar `scope=...` na URL.
   - O builder OAuth de `meta-marketing` suportará **`config_id` como modo principal** (e fallback para `scope` explícito apenas quando `META_MARKETING_LOGIN_CONFIG_ID` não estiver definido em ambiente de desenvolvimento).
2. **Realidade sobre Expiração e Renovação de Tokens:**
   - **Page Access Tokens (Orgânico FB/IG):** Quando obtidos a partir de um User Access Token de longa duração (`fb_exchange_token`), os Page Tokens **não expiram por tempo** (permanecem válidos até revogação explícita ou troca de senha/permissão da Página).
   - **User Long-Lived Tokens (~60 dias — usado em Meta Ads):** A Meta **não permite renovação silenciosa** via API sem que o usuário refaça o login OAuth.
   - **Consequência prática no design:**
     - O job periódico chama-se **`maintenance.monitorMetaTokens`** (e não "refresh mágico"): ele consulta `/debug_token`, detecta revogação ou expiração iminente (14, 7 e 3 dias antes), atualiza o status usando os valores já aceitos pelo `CHECK` existente (`stale` / `needs_reauth` + `reauth_required_at`), pausa com segurança execuções autônomas dependentes daquele token e dispara alerta com botão **"Reconectar Meta em 1 clique"**.
     - **Suporte opcional a System User Token (Business Integration):** Para contas corporativas/agências que desejarem acesso de longa duração sem expiração de 60 dias em Meta Ads, o serviço de credenciais suportará armazenar um **Business Integration System User Token** (via `provider_integration_secrets`) vinculado ao Business Manager do cliente.

### 3.3. Mapa de Permissões Meta e Estratégia de App Review
| Módulo | Permissões Meta (Scopes / `config_id`) | Finalidade Exata | Requer App Review (Acesso Avançado) |
| :--- | :--- | :--- | :--- |
| **Mídia Paga (Meta Ads)** | `ads_management` | Criar/editar/pausar/ativar campanhas, conjuntos, criativos, anúncios e orçamentos | **Sim** (Standard -> Advanced) |
| **Mídia Paga (Meta Ads)** | `ads_read` | Ler contas de anúncio (`act_...`), campanhas existentes e Insights (`spend`, `impressions`, `clicks`, `leads`, `ROAS`) | **Sim** |
| **Mídia Paga (Meta Ads)** | `business_management` | Listar Business Managers, Pixels/Datasets e ativos compartilhados | **Sim** (se gerenciar ativos via BM) |
| **Orgânico — Facebook** | `pages_show_list` | Listar Páginas do Facebook administradas pelo cliente | **Sim** |
| **Orgânico — Facebook** | `pages_manage_posts` | Publicar e agendar posts (texto, foto, vídeo, carrossel) na Página | **Sim** |
| **Orgânico — Facebook** | `pages_read_engagement` + `read_insights` | Ler engajamento, comentários agregados e métricas de alcance/visualizações dos posts | **Sim** |
| **Orgânico — Instagram** | `instagram_basic` | Identificar a conta Instagram Business vinculada à Página e listar mídias publicadas | **Sim** |
| **Orgânico — Instagram** | `instagram_content_publish` | Publicar imagens, carrosséis, Reels e Stories no Instagram Business via Content Publishing API | **Sim** |
| **Orgânico — Instagram** | `instagram_manage_insights` | Ler métricas ativas v25 de posts e conta (`views`, `reach`, `accounts_engaged`, `total_interactions`, `likes`, `comments`, `shares`, `saved`, `follows_and_unfollows`) | **Sim** |

### 3.4. Advantage+ Creative e Roadmap de IA (Meta Muse Spark em Etapa Posterior)
- **Nesta implantação:** Utilizamos os modelos já configurados no roteador LLM da YUX (`model_routing_rules` / `llm_routing.py`) somados ao **Advantage+ Creative** nativo da Meta Marketing API (`degrees_of_freedom_spec.creative_features_spec` no `adcreative`, controlado por toggle no wizard).
- **Etapa posterior:** A integração opcional com **Meta Muse Spark** (via adaptador OpenAI-compatible no `llm_routing.py`) fica fora deste escopo inicial.

---

## 4. Frente 1 — OAuth Unificado Meta Marketing & Social + Seletor de Ativos

Aproveita integralmente `backend/src/lib/edge-compat/providerOAuth.ts` e as tabelas já existentes **`public.provider_oauth_sessions`** e **`public.provider_integration_secrets`** (zero tabela duplicada!).

### 4.1. Novos Endpoints Backend (Aditivos)
Novo módulo dedicado `backend/src/modules/meta-marketing/` registrado em `backend/src/server.ts` sob `/api/meta-marketing/*` (mantendo `/api/functions/*` e `/api/campaigns/*` intocados):
1. `POST /api/meta-marketing/oauth/start`
   - Recebe `{ contractId, bundle: 'organic' | 'ads' | 'full', returnPath }`.
   - Reaproveita **`public.provider_oauth_sessions`** (sem alterar constraints existentes!): grava `provider = bundle === 'organic' ? 'meta_social' : 'meta_ads'`, `target_kind = bundle === 'organic' ? 'publishing' : 'ads'`, `state_hash` (SHA-256), `redirect_uri = env.META_MARKETING_ADS_REDIRECT_URI`, `expires_at` (15 min) e `protected_payload = { flow: 'meta_marketing', bundle, returnPath }`.
   - Retorna `{ authorizeUrl }` usando `META_MARKETING_APP_ID` + `META_MARKETING_LOGIN_CONFIG_ID` (quando configurado).
2. `POST /api/meta-marketing/oauth/callback`
   - Valida `state_hash` em `provider_oauth_sessions` (uso único, `status = 'processing'`) e **recusa obrigatoriamente qualquer sessão sem `protected_payload.flow === 'meta_marketing'`** (blindagem essencial porque o fluxo de Inbox de Instagram/Messenger em `meta-channel-oauth.ts` também grava `provider = 'meta_social'` e `target_kind = 'publishing'` na mesma tabela).
   - Troca `code` por short-lived -> long-lived token (`fb_exchange_token`) usando `META_MARKETING_APP_ID` / `META_MARKETING_APP_SECRET` e `META_MARKETING_ADS_REDIRECT_URI`.
   - Descobre automaticamente:
     - **Contas de Anúncio** (`GET /me/adaccounts?fields=id,account_id,name,currency,timezone_name,account_status,business`)
     - **Páginas do Facebook** (`GET /me/accounts?fields=id,name,access_token,category,picture,tasks,instagram_business_account{id,username,name,profile_picture_url,followers_count}`)
     - **Pixels / Datasets** por conta selecionada (`GET /{act_id}/adspixels?fields=id,name,last_fired_time`)
   - Salva o token temporário criptografado em `provider_oauth_sessions.protected_payload` (mesmo padrão da migration `0175`) e retorna apenas a lista sanitizada de ativos elegíveis para seleção no modal.
3. `POST /api/meta-marketing/connections/bind`
   - Cliente seleciona exatamente quais ativos deseja vincular ao contrato:
     - Conta(s) de Anúncio + Página padrão + Instagram Actor + Pixel padrão -> salva/atualiza `ad_provider_connections` com **`provider = 'meta'`** *(valor exigido pelo `CHECK` existente de `ad_provider_connections`, mantendo `provider = 'meta_ads'` apenas em `provider_oauth_sessions` e `provider_integration_secrets`)* + segredo criptografado em **`provider_integration_secrets`** (AES-256-GCM), gravando escopos em `provider_scopes` e expiração em `token_expires_at` (colunas já existentes).
     - Página(s) FB e Conta(s) Instagram Business -> salva/atualiza `publishing_connections` (`provider='meta_facebook'` e `provider='meta_instagram'`) com o Page Access Token dedicado em **`provider_integration_secrets`**, preenchendo as colunas já existentes `provider_asset_id`, `provider_asset_name`, `provider_parent_asset_id`, `username`, `provider_scopes`, `token_expires_at` e a nova coluna `avatar_url`.
   - Marca `provider_oauth_sessions.status = 'completed'` e limpa o token temporário da sessão.
4. `GET /api/meta-marketing/connections` / `POST /api/meta-marketing/connections/:id/health` / `DELETE /api/meta-marketing/connections/:id`
   - Executa `/debug_token`, expõe escopos concedidos, data de expiração (ou "sem expiração" para Page Token / System User Token) e permite reconectar ou desvincular sem perder histórico.
5. **Job de Monitoramento (`maintenance.monitorMetaTokens`):**
   - Registrado em `backend/src/jobs/registry.ts`: monitora validade via `/debug_token`, alerta em 14/7/3 dias antes da expiração do token de usuário de Meta Ads e sinaliza reconexão necessária.

### 4.2. Experiência no Frontend
- Novo componente `MetaAssetConnectModal.tsx` integrado de forma aditiva em:
  - `frontend/src/pages/client-portal/company/PortalCompanyIntegrationsPage.tsx` (seção **"Marketing & Anúncios — Meta"** claramente separada de **"Canais de Atendimento"**).
  - Banner contextual em `PortalCampaignsPage.tsx` e `PortalEditorialCalendarPage.tsx` caso ainda não haja conta conectada.

---

## 5. Frente 2 — Gestão de Redes Sociais Orgânicas (Facebook + Instagram)

Transforma `PortalEditorialCalendarPage.tsx` e `PortalOrganicContentPage.tsx` em uma central completa de gestão orgânica multi-rede, **mantendo `editorial_calendar_items.status` como fonte única da verdade**.

### 5.1. Extensão Aditiva do Publicador (`socialPublishingProvider.ts`)
Preservando intacta a função `executeSocialPublishingAction`, adicionamos suporte completo aos formatos reais da Meta Graph API `v25.0`:

| Rede | Formato | Fluxo Graph API `v25.0` | Observações Técnicas |
| :--- | :--- | :--- | :--- |
| **Facebook Page** | Texto / Link | `POST /{pageId}/feed` | Mantém fluxo atual + opção de agendamento orquestrado ou nativo |
| **Facebook Page** | Foto Única | `POST /{pageId}/photos` | Upload por URL pública assinada do storage YUX |
| **Facebook Page** | Carrossel / Multi-foto | `POST /{pageId}/photos` (`published=false`) -> `POST /{pageId}/feed` (`attached_media[]`) | Até 10 imagens por post |
| **Facebook Page** | Vídeo / Reels | `POST /{pageId}/videos` ou `/video_reels` (resumable upload) | Polling de status de processamento antes de concluir |
| **Instagram Business** | Imagem Única (Feed) | `POST /{igUserId}/media` -> `POST /{igUserId}/media_publish` | Aspect ratio validado (`4:5` a `1.91:1`), JPEG/PNG |
| **Instagram Business** | Carrossel (2 a 10 itens) | `POST /{igUserId}/media` (`is_carousel_item=true` por item) -> Container `media_type=CAROUSEL` (`children=...`) -> `POST /{igUserId}/media_publish` | Polling de `status_code=FINISHED` em todos os filhos + container pai |
| **Instagram Business** | Reels (Vídeo 9:16) | `POST /{igUserId}/media` (`media_type=REELS`, `video_url`, `share_to_feed`, `cover_url` ou `thumb_offset`) -> polling `GET /{containerId}?fields=status_code,status` -> `media_publish` | Timeout seguro e backoff exponencial no worker BullMQ |
| **Instagram Business** | Stories (Foto/Vídeo 9:16) | `POST /{igUserId}/media` (`media_type=STORIES`) -> polling -> `media_publish` | Validação 9:16 e duração máxima 60s |
| **Instagram Business** | Primeiro Comentário | `POST /{publishedMediaId}/comments` | Opcional (hashtags fora da legenda) |

### 5.2. Motor de Agendamento Confiável (Fonte Única de Estado)
- **Fonte única da verdade para status:**
  - `editorial_calendar_items.status` (já existente com `CHECK IN ('planned','ready','scheduled','published','missed','cancelled')`) continua sendo o **único estado de ciclo de vida do agendamento**. **Não** será criada uma coluna duplicada `publish_status`.
  - O estado transitório de execução (enfileirado, enviando container, erro recuperável, tentativas, payload de resposta) fica exclusivamente em **`publishing_runs`** (tabela já existente), referenciada via coluna aditiva opcional `latest_publishing_run_id`.
- **Jobs Aditivos em `backend/src/jobs/registry.ts`:**
  - `social.dispatchScheduled` (maintenance a cada 1 min): busca `editorial_calendar_items` com `status = 'scheduled'`, `starts_at <= NOW()` e sem `publishing_run` ativa em andamento, trava com `FOR UPDATE SKIP LOCKED`, valida Kill Switch + override de conta + `content_hash` + conexão saudável, cria `publishing_run` (`running`) e enfileira `social.publishPost`.
  - `social.publishPost` (queue `external`, timeout `180_000ms`): executa publicação/polling, grava `provider_post_id`, `published_url`, `external_asset_id` e `external_parent_id` em **`publishing_runs`** (e `published_url` em `content_items`, reaproveitando colunas já existentes), vincula `latest_publishing_run_id`, atualiza `publishing_runs.status = 'succeeded'` e transiciona `editorial_calendar_items.status = 'published'`.
  - `social.syncInsights` (maintenance a cada 6h + botão sob demanda): coleta métricas compatíveis com **Meta Graph API `v25.0`**!

> **Conformidade Graph API v22–v25 (Pré-requisito de validação live na Fase 3):** A Meta descontinuou `profile_views`, `website_clicks`, `impressions` e `plays` no Instagram Insights (v22+) e descontinuou `post_impressions`, `post_impressions_unique`, `page_impressions` e `page_fans` no Facebook Insights (a partir de nov/2025). O conjunto alvo para `social.syncInsights` (sujeito a confirmação final contra o endpoint live v25 da conta de teste no início da Fase 3) é:
> - **Instagram Account Insights:** `views`, `reach`, `accounts_engaged`, `total_interactions`, `follower_count`, `follows_and_unfollows` (e `profile_links_taps` com `metric_type=total_value` quando aplicável).
> - **Instagram Media Insights (Feed, Carrossel, Reels, Stories):** `views`, `reach`, `likes`, `comments`, `shares`, `saved`, `total_interactions` (e `ig_reels_avg_watch_time` / `ig_reels_video_view_total_time` para Reels).
> - **Facebook Page / Post Insights:** `post_media_view`, `post_total_media_view_unique`, `post_reactions_by_type_total`, `post_clicks`, `page_media_view`, `page_follows`, `page_views_total`, `page_post_engagements`.

### 5.3. Simulador Visual Multi-Dispositivo (`SocialPostPreviewSimulator.tsx`)
Componente reutilizável no Compositor Orgânico, Calendário Editorial, Central de Aprovações e no Criador de Anúncios (Fase 4):
- **Superfícies:** Instagram Mobile Feed (carrossel swipeável `1/N`, truncamento `...mais` ~125 chars, 1º comentário), Instagram Reels 9:16 (**toggle Safe Zones**), Instagram Stories 9:16 (barra superior + safe zones), Facebook Mobile Feed, Facebook Desktop Feed (680px), e **Modo Anúncio** (rótulo `"Patrocinado"`, headline, descrição e CTA).
- **Controles:** Molduras **iPhone (390px)**, **Android Compacto (360px)** e **Desktop Web** + alternador **Modo Claro / Modo Escuro**.
- **Validador Preflight em Tempo Real:** Proporção de mídia por superfície, resolução mínima, peso do arquivo, duração de Reels/Stories, limite de caracteres (2.200 IG / 63.206 FB) e alerta de hashtags (> 10 aviso / > 30 bloqueio IG).

### 5.4. Dashboard de Métricas Orgânicas
- Nova aba **"Desempenho Orgânico"** dentro de `PortalOrganicContentPage` / `PortalReportsPage` com KPIs (`7d`, `30d`, `90d`): Alcance, Visualizações (`views`), Contas Engajadas, Taxa de Engajamento, Salvamentos, Compartilhamentos, Crescimento de Seguidores, ranking de posts e mapa de calor de melhores horários.

---

## 6. Frente 3 — Mídia Paga (Meta Ads — Marketing API v25+)

Completa o ciclo de ponta a ponta sobre o módulo `campaigns` já existente, eliminando mocks e preservando a compatibilidade com `campaign_metric_snapshots`.

### 6.1. Evolução Aditiva de `adsProvider.ts`
Mantendo todas as assinaturas atuais (`create_campaign`, `activate_campaign`, `pause_campaign`, `update_budget`, `sync_metrics`), adicionamos:
1. **Upload de Mídia:** `uploadMetaAdImage` (`POST /{act_id}/adimages` -> `image_hash`) e `uploadMetaAdVideo` (`POST /{act_id}/advideos` -> `video_id` com polling `ready`).
2. **Criação Completa respeitando a hierarquia relacional existente (`campaigns -> campaign_ad_sets -> campaign_ads -> campaign_creatives`) + registro em `ad_provider_mutation_runs`:**
   - `Campaign` (`public.campaigns`): ODAX restrito aos **4 objetivos já aceitos pelo `CHECK` existente de `campaigns.objective`** (`lead_generation -> OUTCOME_LEADS`, `traffic -> OUTCOME_TRAFFIC`, `conversions -> OUTCOME_SALES`, `awareness -> OUTCOME_AWARENESS`, conforme `adsProvider.ts:161`), mantendo zero alteração de constraint `CHECK` (`OUTCOME_ENGAGEMENT` fica fora do escopo inicial), `special_ad_categories`, **sempre criado `PAUSED`**.
   - `AdSet` (`public.campaign_ad_sets`): usa `targeting` (JSONB já existente), `daily_budget`, `external_id` e a coluna aditiva `promoted_object_json` (Pixel/Dataset + evento, Lead Form ou Click-to-WhatsApp), com `optimization_goal`, `billing_event`, orçamento em centavos e cronograma.
   - `AdCreative` (`public.campaign_creatives`, ligado via `ad_id` já existente): usa `meta_image_hash`, `meta_video_id` e `advantage_plus_creative` (`object_story_spec` com `page_id` + `instagram_user_id`, imagem/vídeo/carrossel, `url_tags` UTM YUX e `degrees_of_freedom_spec`).
   - `Ad` (`public.campaign_ads`): usa `external_id` já existente + coluna aditiva `review_feedback` (pois a Meta revisa cada anúncio individualmente); criado `PAUSED`; ativação somente via `campaign.provider.activate` autorizado.
   - **Auditoria e Idempotência:** todas as mutações reais na Meta são gravadas em **`public.ad_provider_mutation_runs`** (aproveitando `idempotency_key`, `request_hash`, `approved_subject_hash`, `provider_reference`, `response_payload` e as colunas `external_account_id`, `external_ad_set_id` e `external_ad_id` — criadas na `0100_portal_schema.sql:8774–8779` e garantidas via `ADD COLUMN IF NOT EXISTS` na `M3` caso algum ambiente legado ainda não as possua).
3. **Novas Ações Aditivas:** `sync_account_campaigns` (importação de campanhas já existentes na conta `act_...`), `update_adset_targeting`, `pause_ad` / `activate_ad`, `duplicate_ad_creative`.
4. **Arquitetura Clara de Métricas de Anúncios (Sem Duplicação Conflitante):**
   - **`campaign_metric_snapshots` (já existente — mantida como tabela canônica de campanha):** Continua recebendo o resumo consolidado por campanha (`spend`, `impressions`, `clicks`, `leads`, `attributed_revenue`, `raw_metrics`), preservando 100% de compatibilidade com `campaign.metrics.snapshot`, `campaigns` e relatórios atuais.
   - **`ad_insights_snapshots` (nova tabela complementar de detalhamento):** Armazena exclusivamente **quebras por janela de data (`date_start`/`date_stop`) e granularidade fina (`account`, `adset`, `ad`)** com métricas estendidas (`ctr`, `cpc`, `cpm`, `frequency`, `purchase_roas`, `actions_json`, `cost_per_action_json`). Nunca substitui nem conflita com `campaign_metric_snapshots`.

### 6.2. Evolução Real do Frontend de Campanhas
- **`PortalCampaignsWorkspace.tsx`:** Remove `demoRows` hardcoded, conecta à API real (`Hoje / 7d / 30d`), exibe conta `act_...` + Pixel + saúde do token, e aciona ações reais de Pausar/Ativar/Ajustar Orçamento/Sincronizar respeitando governança.
- **`MetaCampaignBuilder.tsx`:** Substitui chips estáticos por seletores reais e implementa os **6 passos reais** do wizard (Estratégia & Objetivo, Conta/Orçamento/Cronograma, Público/Segmentação, Criativos + `SocialPostPreviewSimulator` em modo Anúncio + Advantage+ Creative, Rastreamento Pixel/UTM/WhatsApp, Revisão/Preflight/Publicação).

---

## 7. Frente 4 — Governança Granular e Matriz de Autonomia dos Agentes de IA

Construída **100% sobre o Action Engine existente** (`action_capability_policies`, `action_autonomy_grants`, `action_engine_kill_switches`, `resolveCapabilityDecision`, `evaluateAutonomousPreflight`, `AutonomyEnvelope`, `MissionMode`), sem criar motor paralelo, sem alterar `MissionMode` e sem alterar o `CHECK` de `action_engine_kill_switches`.

### 7.1. Arquitetura em 4 Camadas de Decisão (Precedência Estrita)

```mermaid
flowchart LR
    A["Proposta do Agente IA\n(Capability + Payload)"] --> B{"1. Kill Switch\nGlobal / Org / Pack / Cap\n(action_engine_kill_switches)\n+ Pausa da Conta\n(account_autonomy_overrides)?"}
    B -->|"Ativo"| DENY1["BLOQUEADO\n(Log + Alerta)"]
    B -->|"Livre"| C{"2. Nível & Matriz Granular\n(Escopo mais restritivo:\nCampanha > Conta > Contrato)"}
    C -->|"blocked"| DENY2["BLOQUEADO"]
    C -->|"draft_only"| DRAFT["SALVA RASCUNHO\n(Humano executa)"]
    C -->|"requires_approval"| APR["FILA DE APROVAÇÃO\n(Hash SHA-256 travado)"]
    C -->|"auto_with_guardrails"| D{"3. Preflight & Guardrails\n(Verba, Frequência, Horário,\nMarca/Compliance, Tracking,\nAutonomyGrant ativo)"}
    D -->|"Violou guardrail leve\n(ex: tom de voz / teto %)"| APR
    D -->|"Violou limite rígido\n(ex: teto mensal BRL)"| PAUSE["PAUSA & NOTIFICA\n(Auto-Contenção)"]
    D -->|"100% Aprovado"| EXEC["EXECUTA NA META\n+ Auditoria Imutável\n+ Digest ao Cliente"]
```

- **Sem alterar `action_engine_kill_switches`:** Os escopos `global`, `organization`, `pack` e `capability` continuam usando `action_engine_kill_switches` intacto. A pausa/bloqueio específico de uma **Conta de Anúncio ou Perfil Social** é armazenada em `marketing_account_autonomy_overrides` (`paused: boolean`, `pause_reason`, `capability_overrides_json`) e avaliada imediatamente junto ao `loadKillSwitchState`.
- **Regra de Precedência:** Sempre vence a regra mais restritiva (`kill switch / pausa de conta > blocked > draft_only > requires_approval > auto_with_guardrails`).

### 7.2. Os 5 Níveis de Autonomia (Mapeados sobre o `capability-policy.ts` Real, sem Alterar o Núcleo)
`MissionMode` permanece estritamente `'shadow' | 'prepare' | 'assisted' | 'autonomous'`, e respeitamos integralmente as duas regras imutáveis do núcleo (`capability-policy.ts:60,75,96` e `campaigns.ts:13`):
- Capacidades externas (`supportsModes: ['assisted', 'autonomous']`) **não rodam em `prepare`** (retornam `unavailable('capability_mode_unsupported')`) — logo, **L2 precisa rodar em `assisted`** para gerar propostas reais na fila de aprovação.
- Em `assisted`, `resolveExecutionMode` **sempre força `requiresApproval = true`** para efeitos `external` (independentemente de `approvalOverride`) — logo, **L3 precisa rodar em `autonomous` com um `AutonomyGrant` restrito** apenas às capacidades liberadas para execução automática, enquanto as demais permanecem travadas com `approvalOverride = 'always'` e `alwaysRequireApprovalFor`.

| Preset do Cliente (`autonomy_preset`) | `MissionMode` Mapeado | Diferença na Matriz de Capacidades & `AutonomyGrant` | O que o Agente Faz |
| :--- | :---: | :--- | :--- |
| **L0 — Observador** | `shadow` | Somente leitura (`inspect`/`snapshot`/`evaluate`); **todas** as capacidades de planejamento, rascunho e mutação em `blocked`. | Apenas analisa dados, diagnósticos e gera alertas. |
| **L1 — Estrategista** | `prepare` | Somente `social.strategy.plan` e `campaign.strategy.plan` em `draft_only`; criação de posts/campanhas e todas as mutações em `blocked`. | Gera estratégia completa (pauta editorial, funil, ângulos, sugestão de verba); cliente executa tudo manualmente. |
| **L2 — Copiloto (Rascunhos + Aprovação)** | **`assisted`** | Rascunhos (`effect: 'draft'`) executam diretamente sem bloqueio; todas as capacidades externas em `requires_approval` (o modo `assisted` aceita `supportsModes: ['assisted','autonomous']` e exige aprovação em todo `effect: 'external'`). | Monta calendário e campanhas prontas com preview fiel e envia propostas reais para a fila de aprovação; **nada sai sem aprovação explícita** (individual ou em lote). *(Padrão recomendado)* |
| **L3 — Execução Híbrida Supervisionada** | **`autonomous`** + `AutonomyGrant` restrito | **Regra crítica (`autonomy-grants.ts:36–38` + `autonomous-preflight.ts:51–55`):** o `mission.autonomyEnvelope.allowedCapabilityKeys` lista **todas** as capacidades não bloqueadas (incluindo `activate`, `budget.increase`, `publish_now` para não serem negadas como `capability_outside_autonomy_envelope`), enquanto o `AutonomyGrant` lista em `allowedCapabilityKeys` **apenas** as capacidades `auto_with_guardrails` (ex.: agendar orgânico, pausar campanha ruim, reduzir verba). As sensíveis caem automaticamente em `outcome: 'approval'` no preflight (reforçado por `approvalOverride = 'always'` e `alwaysRequireApprovalFor`). | Executa autonomamente apenas o subconjunto escolhido dentro das regras de marca e contenção; todo o resto cai automaticamente na fila de aprovação. |
| **L4 — Piloto Automático com Guardrails** | **`autonomous`** + `AutonomyGrant` amplo | Todas as capacidades não destrutivas em `auto_with_guardrails`, sujeitas a `AutonomyGrant` assinado (hash + expiração) e tetos rígidos. | Execução contínua com guardrails financeiros, editoriais, de marca e circuit breakers automáticos. |

### 7.3. Matriz Granular de Capacidades (Reaproveitando 100% das Chaves Existentes)
Os **4 únicos estados válidos** na matriz são:
- `blocked` (Proibido)
- `draft_only` (Somente Rascunho)
- `requires_approval` (Pede Permissão com Hash Pinning)
- `auto_with_guardrails` (Autônomo sob Limites — para leitura pura significa execução automática autorizada)

| Domínio | Capability Key | Origem | Risco | L0 | L1 | L2 | L3 | L4 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Orgânico** | `social.insights.sync` | Nova | Leitura | `auto_with_guardrails` | `auto_with_guardrails` | `auto_with_guardrails` | `auto_with_guardrails` | `auto_with_guardrails` |
| **Orgânico** | `social.strategy.plan` | Nova | Baixo | `blocked` | `draft_only` | `draft_only` | `auto_with_guardrails` | `auto_with_guardrails` |
| **Orgânico** | `social.post.create_draft` | Nova | Baixo | `blocked` | `blocked` | `draft_only` | `auto_with_guardrails` | `auto_with_guardrails` |
| **Orgânico** | `social.post.schedule` | Nova | Médio | `blocked` | `blocked` | `requires_approval` | `auto_with_guardrails` | `auto_with_guardrails` |
| **Orgânico** | `social.post.publish_now` | Nova | Médio | `blocked` | `blocked` | `requires_approval` | `requires_approval` | `auto_with_guardrails` |
| **Orgânico** | `social.post.reschedule_or_cancel` | Nova | Baixo | `blocked` | `blocked` | `requires_approval` | `auto_with_guardrails` | `auto_with_guardrails` |
| **Orgânico** | `social.post.delete_published` | Nova | **Destrutivo** | `blocked` | `blocked` | `blocked` | `blocked` | `blocked`* |
| **Mídia Paga** | `campaign.state.inspect` | **Existente** | Leitura | `auto_with_guardrails` | `auto_with_guardrails` | `auto_with_guardrails` | `auto_with_guardrails` | `auto_with_guardrails` |
| **Mídia Paga** | `campaign.metrics.snapshot` | **Existente** | Leitura | `auto_with_guardrails` | `auto_with_guardrails` | `auto_with_guardrails` | `auto_with_guardrails` | `auto_with_guardrails` |
| **Mídia Paga** | `campaign.optimization.evaluate` | **Existente** | Leitura | `auto_with_guardrails` | `auto_with_guardrails` | `auto_with_guardrails` | `auto_with_guardrails` | `auto_with_guardrails` |
| **Mídia Paga** | `campaign.strategy.plan` | Nova | Baixo | `blocked` | `draft_only` | `draft_only` | `auto_with_guardrails` | `auto_with_guardrails` |
| **Mídia Paga** | `campaign.create_draft` | **Existente** | Baixo | `blocked` | `blocked` | `draft_only` | `auto_with_guardrails` | `auto_with_guardrails` |
| **Mídia Paga** | `marketing.creative.generate_draft` | **Existente** | Baixo | `blocked` | `blocked` | `draft_only` | `auto_with_guardrails` | `auto_with_guardrails` |
| **Mídia Paga** | `campaign.creative.attach_draft` | **Existente** | Baixo | `blocked` | `blocked` | `draft_only` | `auto_with_guardrails` | `auto_with_guardrails` |
| **Mídia Paga** | `marketing.creative.optimization_draft` | **Existente** | Baixo | `blocked` | `blocked` | `draft_only` | `auto_with_guardrails` | `auto_with_guardrails` |
| **Mídia Paga** | `campaign.provider.create_paused` | **Existente** | Médio | `blocked` | `blocked` | `requires_approval` | `auto_with_guardrails` | `auto_with_guardrails` |
| **Mídia Paga** | `campaign.provider.activate` | **Existente** | **Alto** | `blocked` | `blocked` | `requires_approval` | `requires_approval` | `auto_with_guardrails` |
| **Mídia Paga** | `campaign.provider.pause` | **Existente** | Médio | `blocked` | `blocked` | `requires_approval` | `auto_with_guardrails` | `auto_with_guardrails` |
| **Mídia Paga** | `campaign.budget.decrease_bounded` | **Existente** | Médio | `blocked` | `blocked` | `requires_approval` | `auto_with_guardrails` | `auto_with_guardrails` |
| **Mídia Paga** | `campaign.budget.increase` | **Existente** | **Alto** | `blocked` | `blocked` | `requires_approval` | `requires_approval` | `auto_with_guardrails` |
| **Mídia Paga** | `campaign.audience.edit` | Nova | Médio | `blocked` | `blocked` | `requires_approval` | `requires_approval` | `auto_with_guardrails` |
| **Mídia Paga** | `campaign.ab_test.launch` | Nova | Médio | `blocked` | `blocked` | `requires_approval` | `requires_approval` | `auto_with_guardrails` |

*\*Por invariante já implementada em `autonomy-grants.ts:41` (`autonomy_grant_destructive_capability_forbidden`), ações destrutivas irreversíveis **nunca** entram em autonomia.*

#### Mapeamento Formal: 4 Estados da Matriz -> `resolveCapabilityDecision` (`capability-policy.ts`)
No início da Fase 2, o adaptador `marketingAutonomyPolicy.ts` traduz cada estado efetivo (já resolvido pela precedência mais restritiva entre contrato, conta e missão) diretamente para os parâmetros existentes de `CapabilityPolicyInput` -> `CapabilityDecision`, sem alterar a assinatura ou a lógica central de `resolveCapabilityDecision`:

| Estado Efetivo na Matriz | Tradução para `CapabilityPolicyInput` | `CapabilityDecision` Esperada | Comportamento Operacional |
| :--- | :--- | :--- | :--- |
| **`blocked`** | `policy.enabled = false` (ou `capabilityKillSwitch = true` se conta pausada em `marketing_account_autonomy_overrides`) | `{ outcome: 'deny', dryRun: false, allowedEffect: 'none', requiresApproval: false }` | Execução recusada; agente não pode nem propor ou persistir a ação. |
| **`draft_only`** | Aplicável a capacidades `effect: 'draft' \| 'none'` com `policy.enabled = true` (em `prepare`, `assisted` ou `autonomous`). **Nota:** capacidades externas (`supportsModes: ['assisted','autonomous']`) não aceitam `draft_only` (se avaliadas em `prepare`, `capability-policy.ts:60` retorna `unavailable('capability_mode_unsupported')`; a UI/validador permite apenas `blocked`, `requires_approval` ou `auto_with_guardrails` para efeitos externos). | Para `draft`: `{ outcome: 'allow', dryRun: false, allowedEffect: 'draft', requiresApproval: false }` (em `prepare`, capacidades externas retornam `unavailable('capability_mode_unsupported')`) | Salva rascunho/planejamento local com hash; humano agenda ou ativa manualmente. |
| **`requires_approval`** | Requer `missionMode` compatível (`assisted` em L2 ou `autonomous` em L3/L4), `policy.enabled = true`, `policy.approvalOverride = 'always'` e inclusão da `capabilityKey` em `alwaysRequireApprovalFor` | `{ outcome: 'allow', dryRun: false, allowedEffect: capability.effect, requiresApproval: true }` | Cria proposta com hash SHA-256 travado na Central de Aprovações; só executa após aprovação explícita. |
| **`auto_with_guardrails`** | Exige `missionMode = 'autonomous'` + `AutonomyGrant` ativo contendo a `capabilityKey`, `policy.enabled = true`, `policy.approvalOverride = 'never'` (apenas para `effect !== 'destructive'`), sujeito ao `evaluateAutonomousPreflight` + Brand Guardrail | Se passar 100% dos guardrails: `{ outcome: 'allow', dryRun: false, allowedEffect: capability.effect, requiresApproval: false }`; se disparar Brand Guardrail `warning` ou `dual_approval_threshold_brl`: rebaixa para `approvalOverride = 'always'` (`requiresApproval: true`); se estourar teto rígido: pausa/contenção | Executa automaticamente com auditoria; qualquer desvio leve cai na fila de aprovação e desvio crítico pausa autonomia. |

> **Observação explícita sobre relaxamento de `approval: 'always'` (L3/L4):** Por padrão no código (`campaigns.ts:24–25`, `campaign-optimization.ts:132`), `campaign.provider.create_paused`, `campaign.provider.activate` e `campaign.budget.increase` declaram `approval: 'always'`. Usar `policy.approvalOverride = 'never'` (em L4 — ou em L3 apenas se o cliente marcar explicitamente `campaign.provider.create_paused` como automática) é o **único caso em que a matriz afrouxa uma regra padrão da própria capacidade**, e isso só tem efeito quando respaldado por um **`AutonomyGrant` ativo e assinado** + tetos financeiros + `dual_approval_threshold_brl` + Brand Guardrails (nunca aplicável a ações `destructive`).

### 7.4. Guardrails Hard-Coded (Limites Financeiros, Editoriais, Marca e Contenção)
1. **Financeiros (Mídia Paga):** `max_daily_spend_brl`, `max_monthly_spend_brl`, `max_single_campaign_daily_brl`, `max_budget_increase_pct_24h` (padrão `<= 15%`, sempre respeitando o teto estrutural de `<= 20%` em `campaigns/commands.ts:71` e `campaign-optimization.ts:74`), `dual_approval_threshold_brl` e `require_valid_tracking`.
2. **Editoriais & Cadência (Social Orgânico):** `max_posts_per_day`, `max_posts_per_week`, `min_hours_between_posts`, `allowed_publish_windows` + *Quiet Hours* (`America/Sao_Paulo`) e `allowed_formats` por perfil.
3. **Brand Guardrails (Rebaixamento Inteligente):** Validação automática contra `brand_profile` (palavras proibidas, promessas sensíveis, disclaimers obrigatórios, links e aspect ratio). Qualquer `warning` rebaixa automaticamente de `auto_with_guardrails` para `requires_approval` destacando o motivo ao cliente.
4. **Integridade por Hash (`Hash Pinning`) & Aprovação em Lote:** Reutiliza o hash SHA-256 de `action_approvals` / `approval_requests` (qualquer edição invalida a aprovação anterior) + revisão/aprovação em lote de calendários com o Simulador Multi-Dispositivo.
5. **Auto-Contenção (Circuit Breakers) & Kill Switch Instantâneo:** Pausa automática de autonomia se: perda de tracking > 6h, 3 erros consecutivos de API/permissão Meta, anúncio reprovado pela Meta (`DISAPPROVED`), ou CPA/CPL acima do limite crítico (`cpa_circuit_breaker_pct`). Botão **"Pausar Agentes IA Agora"** no topo do Portal acionando `action_engine_kill_switches` (org/capability) ou `marketing_account_autonomy_overrides.paused` (conta).

### 7.5. Integração Segura com os Agentes Python (`yux_agent_runtime`)
- Em `workers/marketing-studio-agent-runtime/yux_agent_runtime/tool_runtime.py` (mantido **100% read-only**):
  - Adicionar `inspect_social_metrics` (performance dos posts orgânicos e melhores horários, sem PII) e `inspect_marketing_autonomy_policy` (nível `L0`–`L4`, matriz e tetos restantes para planejamento realista).
  - Enriquecer `inspect_workspace_assets` com contas Meta conectadas (Páginas FB, IG Business, `act_...`, Pixels).

---

## 8. Plano de Banco de Dados (Migrations Estritamente Aditivas — Numeração Pós-Consolidação)

> **Regra de Numeração:** Os números definitivos (`0190+` ou superior conforme o estado da `main` consolidada na Fase 0) serão atribuídos no momento da criação de cada migration, evitando qualquer colisão com `codex/agentes-yux-piloto`, `codex/company-strategy-portfolio` e `codex/whatsapp-saas-task2`.

Todas as migrations usarão `CREATE TABLE IF NOT EXISTS` / `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`, com **RLS habilitado por `organization_id`** e **zero `DROP`/`RENAME` ou alteração de `CHECK` constraints existentes**:

| ID Lógico | Objetos Criados / Estendidos | Finalidade |
| :--- | :--- | :--- |
| **`M1` — `meta_marketing_assets`** | **Reaproveita** colunas já existentes da migration `0100` (`provider_scopes`, `token_expires_at`, `reauth_required_at`, `last_health_check_at`, `provider_asset_id`, `provider_asset_name`, `provider_parent_asset_id`, `username`, além de `provider_oauth_sessions` e `provider_integration_secrets` intactas). Adiciona **somente** as colunas faltantes: `default_page_id`, `default_instagram_actor_id`, `default_pixel_id`, `token_kind`, `asset_metadata` em `ad_provider_connections` e `avatar_url` em `publishing_connections`. | Suportar seletor de ativos, health check (`/debug_token`), System User Token opcional e monitoramento de expiração sem duplicar colunas nem afetar WhatsApp/Inbox. |
| **`M2` — `social_publishing_formats_and_insights`** | **Reaproveita** `editorial_calendar_items.status` (única fonte de estado), `publishing_runs` (`provider_post_id`, `published_url`, `external_asset_id`, `external_parent_id`) e `content_items.published_url`. Adiciona **somente** `social_format`, `media_assets_json`, `first_comment`, `content_hash` e `latest_publishing_run_id` (FK para `publishing_runs`) em `content_items` / `editorial_calendar_items`; cria as novas tabelas `social_post_metrics_snapshots` e `social_account_metrics_daily` (com RLS). | Suportar Carrossel, Reels, Stories, agendamento idempotente, preview fiel e histórico de métricas orgânicas v25 sem duplicar referências de publicação. |
| **`M3` — `meta_ads_creatives_targeting_and_insights`** | **Reaproveita** a hierarquia já existente (`campaign_ad_sets.targeting`, `campaign_ad_sets.daily_budget`, `campaign_ad_sets.external_id`, `campaign_ads.external_id`, `campaign_creatives.ad_id`, `campaign_metric_snapshots` e `ad_provider_mutation_runs`). Adiciona **somente** o que falta em cada nível: `promoted_object_json` em `campaign_ad_sets`; `review_feedback` em `campaign_ads`; `meta_image_hash`, `meta_video_id` e `advantage_plus_creative` em `campaign_creatives`; garante via `ADD COLUMN IF NOT EXISTS` `external_account_id`, `external_ad_set_id` e `external_ad_id` em `ad_provider_mutation_runs`; e cria a tabela complementar `ad_insights_snapshots` (`level`: `account\|adset\|ad`, `date_start`, `date_stop`, `metrics_json`, RLS). | Suportar campanhas Meta Ads completas respeitando a hierarquia relacional existente (sem achatar em `campaigns`) e quebras multi-período/multi-nível. |
| **`M4` — `marketing_autonomy_governance`** | Novas tabelas `marketing_autonomy_profiles` (preset `L0`–`L4`, matriz de capacidades JSONB usando chaves canônicas, guardrails financeiros/editoriais/marca/horário, circuit breakers), `marketing_account_autonomy_overrides` (pausa por conta + sobrescritas mais restritivas sem alterar `action_engine_kill_switches`) e `marketing_autonomy_audit_log` (RLS). | Persistir e auditar a governança granular integrada ao `resolveCapabilityDecision` e `AutonomyGrant` do Action Engine. |

---

## 9. Cronograma Faseado de Implantação e Critérios de Aceite

### Fase 0 — Consolidação de Branch, Isolamento e Setup Meta (1–2 dias)
- Consolidar a branch de trabalho sobre `main`, resolver previamente a colisão de migrations locais (`0179`–`0182` vs branches do Radar) e definir a numeração sequencial limpa para `M1`–`M4`.
- Criar o App Meta dedicado **`YUX Hub Marketing & Ads`** no Business Portfolio verificado `908069556385083`, configurar *Marketing API*, *Facebook Login for Business* (`config_id`) e *Instagram Graph API*, e registrar `META_MARKETING_ADS_REDIRECT_URI`, Política de Privacidade (`https://yux.com.br/legal/`) e Exclusão de Dados (`https://yux.com.br/legal/#exclusao`).
- Configurar variáveis isoladas em `env.ts` / `.env` / Dokploy (`META_MARKETING_APP_ID`, `META_MARKETING_APP_SECRET`, `META_MARKETING_ADS_REDIRECT_URI`, `META_MARKETING_LOGIN_CONFIG_ID` + feature flags).
- **Critério de saída:** `META_MARKETING_OAUTH_REDIRECT_URI` e WhatsApp Tech Provider testados e 100% intactos; numeração de migrations livre de conflito.

### Fase 1 — OAuth Unificado Meta Marketing & Social + Seletor de Ativos (3–5 dias)
- Migration `M1`, módulo `backend/src/modules/meta-marketing/` reutilizando `provider_oauth_sessions` e `provider_integration_secrets`, job `maintenance.monitorMetaTokens`, padronização de `META_GRAPH_VERSION` (`v25.0`) em `providerOAuth.ts`.
- UI: `MetaAssetConnectModal.tsx` integrado a `PortalCompanyIntegrationsPage.tsx` com separação clara entre *Canais de Atendimento* e *Marketing & Anúncios*.
- **Critério de saída:** Conectar conta real de teste (Ad Account + Página FB + IG Business + Pixel), persistir segredos criptografados com RLS, testar `/debug_token` e validar isolamento total do WhatsApp/Inbox.

### Fase 2 — Governança Granular de Autonomia IA (4–6 dias)
- Migration `M4`, serviço `marketingAutonomyPolicy.ts` plugado aditivamente ao Action Engine (`resolveCapabilityDecision` + `evaluateAutonomousPreflight` + `AutonomyGrant` + `action_engine_kill_switches`), registro das 7 capacidades `social.*` em `capabilities/social.ts` e das 3 novas capacidades `campaign.*` faltantes (`campaign.strategy.plan`, `campaign.audience.edit`, `campaign.ab_test.launch`).
- UI: Central **"Autonomia e Permissões dos Agentes IA"** com Presets `L0`–`L4`, Matriz Granular (4 estados oficiais), Guardrails, pausa/sobrescrita por conta (`marketing_account_autonomy_overrides`) e Kill Switch em 1 Clique.
- **Critério de saída:** Testes unitários e de integração cobrindo `L0`–`L4`, precedência mais restritiva, rebaixamento automático por Brand Guardrail, hash pinning, bloqueio de ação destrutiva e Kill Switch instantâneo.

### Fase 3 — Redes Sociais Orgânicas + Simulador Multi-Dispositivo (5–7 dias)
- Migration `M2`, extensão aditiva de `socialPublishingProvider.ts` (Graph API `v25.0`: FB Foto/Vídeo/Carrossel + IG Imagem/Carrossel/Reels/Stories + polling + 1º comentário), workers `social.dispatchScheduled`, `social.publishPost` e `social.syncInsights` (somente métricas ativas v25).
- UI: `SocialPostPreviewSimulator.tsx` (IG Feed, Reels 9:16 com Safe Zones, Stories, FB Mobile, FB Desktop, Claro/Escuro + Validador Preflight), evolução de `PortalEditorialCalendarPage.tsx` e `PortalOrganicContentPage.tsx` + Dashboard Orgânico + Aprovação em Lote.
- **Critério de saída:** Agendar e publicar post real (imagem, carrossel e Reels) em conta de teste FB/IG, conferir preview fiel, cancelar antes do horário e sincronizar métricas v25 sem erros `#100`.

### Fase 4 — Meta Ads Completo (Marketing API v25+ & UI Real) (5–7 dias)
- Migration `M3`, extensão aditiva de `adsProvider.ts` (`v25.0`: `/adimages`, `/advideos`, `targeting`, `promoted_object`, Advantage+ Creative, `sync_account_campaigns`, `sync_metrics` alimentando `campaign_metric_snapshots` + `ad_insights_snapshots`).
- UI: Remoção dos mocks em `PortalCampaignsWorkspace.tsx` e implementação real das 6 etapas do `MetaCampaignBuilder.tsx` reutilizando `SocialPostPreviewSimulator` em modo Anúncio.
- **Critério de saída:** Criar campanha real `PAUSED` em conta de teste, validar no Gerenciador de Anúncios da Meta, testar pausa/ativação/ajuste de orçamento respeitando governança da Fase 2 e sincronizar estatísticas reais (`Hoje/7d/30d`).

### Fase 5 — Integração Completa com Agentes de IA (3–5 dias)
- Adicionar `inspect_social_metrics` e `inspect_marketing_autonomy_policy` em `tool_runtime.py` (100% read-only) e atualizar skills de planejamento editorial e mídia paga.
- Validar fluxos E2E: (1) Agente gera calendário em L2 -> revisão no Simulador -> aprovação em lote -> disparo automático; (2) Agente avalia campanha em L3 -> reduz verba/pausa automaticamente dentro do limite (`campaign.budget.decrease_bounded`), pede aprovação para escalar (`campaign.budget.increase`).
- **Critério de saída:** Suítes de teste do backend, frontend e `workers/marketing-studio-agent-runtime/tests/` 100% verdes.

### Fase 6 — Meta App Review (Screencasts + Submissão) e Go-Live (3–5 dias + prazo Meta)
- Gravar os screencasts em 1080p com legendas em inglês via OBS demonstrando no Portal YUX real:
  1. Conexão OAuth (`config_id`) e seleção de Página/Instagram/Conta de Anúncio;
  2. Criação, preview multi-dispositivo, agendamento/publicação orgânica FB/IG + métricas v25;
  3. Criação, pausa/ativação e leitura de insights de campanha na Meta Ads API.
- Submeter App Review no `YUX Hub Marketing & Ads`, ativar feature flags em piloto interno e liberar gradualmente após aprovação.

---

## 10. Plano de Verificação e Regressão Obrigatória

Antes de qualquer merge ou ativação de feature flag:
1. **Regressão WhatsApp & Omnichannel:** Rodar `backend/tests/webhook-routes.test.ts` e testes de envio/recebimento omnichannel, garantindo que `META_APP_ID`, `META_MARKETING_OAUTH_REDIRECT_URI` e `meta-channel-oauth.ts` permanecem inalterados.
2. **Regressão Action Engine & Governança:** Testes automatizados de `capability-policy`, `autonomy-grants`, `autonomous-preflight`, `kill-switch-controls`, mais novos testes de matriz `L0`–`L4` (usando chaves canônicas existentes), Brand Guardrails, pausa por conta e Circuit Breakers.
3. **Regressão Harness Python:** `pytest` em `workers/marketing-studio-agent-runtime/tests/` validando que `ReadOnlyToolRuntime` permanece incapaz de mutar dados ou acessar segredos/PII.
4. **Testes Frontend & Build:** `vitest` nas suítes existentes já commitadas (`AutonomyControlCenter.test.tsx`, `MissionOperationalControls.test.tsx`, `PortalMarketingStudioPage.test.tsx`, `PortalConnectedChannelsPage.test.tsx`) + novos testes de `SocialPostPreviewSimulator`, `MetaCampaignBuilder` e Matriz de Autonomia + `tsc --noEmit` / `vite build`.
5. **Isolamento Multi-Tenant (RLS):** Teste de integração garantindo que um tenant nunca lista, agenda, publica ou consulta métricas de conexões `ad_provider_connections`, `publishing_connections`, `provider_oauth_sessions` ou `provider_integration_secrets` de outra organização.
