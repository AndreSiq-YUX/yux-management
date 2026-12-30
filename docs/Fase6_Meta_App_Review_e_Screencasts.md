# Fase 6 — Setup do App Meta (`YUX Hub Marketing & Ads`), Screencasts OBS e App Review

> **Regra de Isolamento Absoluto:** Nenhuma alteração pode ser feita no App de produção **`YUX Hub Atendimento`** (App ID `28325415990443440`, WhatsApp Tech Provider). Todo o fluxo abaixo pertence exclusivamente ao App dedicado **`YUX Hub Marketing & Ads`** no Business Portfolio verificado `908069556385083`.

---

## 1. Criação e Configuração do App no Meta for Developers

1. Acesse `https://developers.facebook.com/apps/` e clique em **Create App** (**Criar aplicativo**):
   - **App name:** `YUX Hub Marketing & Ads`
   - **App contact email:** e-mail administrativo YUX
   - **Business portfolio:** selecionar o portfólio verificado `908069556385083`
   - **Use cases:**
     - *Create & manage ads with Marketing API* (Marketing API)
     - *Authenticate and request data from users with Facebook Login* (Facebook Login for Business)
     - *Manage everything on your Page* / *Instagram Graph API*
2. **App Settings → Basic:**
   - **App Domains:** `hub.yux.com.br`, `yux.com.br`
   - **Privacy Policy URL:** `https://yux.com.br/legal/`
   - **Terms of Service URL:** `https://yux.com.br/legal/`
   - **User Data Deletion URL:** `https://yux.com.br/legal/#exclusao`
   - **Category:** `Business and Pages`
   - Copiar **App ID** (`META_MARKETING_APP_ID`) e **App Secret** (`META_MARKETING_APP_SECRET`).
3. **Facebook Login for Business → Settings:**
   - **Valid OAuth Redirect URIs:** `https://hub.yux.com.br/oauth/meta-marketing/callback`
   - *(Para homologação local, adicionar também `http://localhost:5173/oauth/meta-marketing/callback` apenas em Modo de Desenvolvimento).*
   - **Login with the JavaScript SDK:** desabilitado (usamos fluxo OAuth server-side com `state` SHA-256).
4. **Facebook Login for Business → Configurations → Create Configuration (`META_MARKETING_LOGIN_CONFIG_ID`):**
   - **Name:** `YUX Hub Marketing & Social Full Connect`
   - **Login variation:** `General` (Business Integration / System User ou User Access Token com ativos selecionáveis)
   - **Access token:** `System user access token` (preferencial, não expira) ou `User access token` (`60d`, monitorado por `maintenance.monitorMetaTokens`)
   - **Assets:** `Ad accounts`, `Pages`, `Instagram accounts`, `Pixels`
   - **Permissions:**
     - `ads_management`
     - `ads_read`
     - `business_management`
     - `pages_show_list`
     - `pages_read_engagement`
     - `pages_manage_posts`
     - `instagram_basic`
     - `instagram_content_publish`
     - `instagram_manage_insights`
   - Copiar o **Configuration ID** gerado para `META_MARKETING_LOGIN_CONFIG_ID`.

---

## 2. Variáveis de Ambiente Isoladas (`.env` / Dokploy)

> **Não alterar** `META_APP_ID`, `META_APP_SECRET`, `META_MARKETING_OAUTH_REDIRECT_URI` nem `META_WHATSAPP_EMBEDDED_SIGNUP_CONFIG_ID`.

```env
# App dedicado YUX Hub Marketing & Ads (Business Portfolio 908069556385083)
META_MARKETING_APP_ID=1264857182868253
META_MARKETING_APP_SECRET=<COPIAR_DA_ABA_BASICO_NO_META_FOR_DEVELOPERS>
META_MARKETING_ADS_REDIRECT_URI=https://hub.yux.com.br/oauth/meta-marketing/callback
META_MARKETING_LOGIN_CONFIG_ID=1488955716640096

# Manter META_GRAPH_VERSION=v25.0
META_GRAPH_VERSION=v25.0

# Incluir novo callback na allowlist (preservando /oauth/meta/callback do WhatsApp!)
OAUTH_ALLOWED_REDIRECT_URIS=https://hub.yux.com.br/oauth/meta/callback,https://hub.yux.com.br/oauth/meta-marketing/callback

# Feature flags — habilitar gradualmente após migrations 0274–0278
META_MARKETING_OAUTH_ENABLED=true
META_ORGANIC_PUBLISHING_ENABLED=true
META_ADS_LIVE_MUTATIONS_ENABLED=true
MARKETING_AUTONOMY_V2_ENABLED=true
```

---

## 3. Justificativas Prontas para o Meta App Review (em Inglês)

| Permissão | Justificativa para o formulário da Meta |
| :--- | :--- |
| **`ads_read`** | YUX Hub imports the client's authorized Meta Ad Accounts, campaigns, ad sets, ads, and multi-level performance insights (spend, impressions, clicks, leads, CTR, CPC, CPM, ROAS) so clients can monitor campaign results inside their unified marketing dashboard. |
| **`ads_management`** | YUX Hub allows authorized business users to create new Meta Ads campaigns (always created in `PAUSED` state by default), upload ad images/videos, configure targeting and Advantage+ Creative, launch mutually exclusive A/B Split Tests (`ad_studies`), pause/activate campaigns, and adjust daily budgets within explicit user-configured guardrails and approval workflows. |
| **`business_management`** | Used to list the client's Business Portfolio assets (Ad Accounts, Pixels, Pages, Instagram Business Accounts) during asset selection and to create A/B Split Tests (`/{business_id}/ad_studies`) on the client's authorized business. |
| **`pages_show_list`** | Lists the Facebook Pages managed by the authenticated user so they can explicitly choose which Page to connect to their YUX Hub workspace for organic publishing and paid ads identity (`page_id`). |
| **`pages_manage_posts`** | Publishes and schedules organic Facebook Page posts (text, single photo, multi-photo carousel, and video) authored and approved by the client inside the YUX Hub Editorial Calendar. |
| **`pages_read_engagement`** | Reads organic Facebook Page and post engagement metrics (v25 `post_media_view`, `post_total_media_view_unique`, reactions, clicks, and Page followers) to display performance dashboards to the Page owner. |
| **`instagram_basic`** | Identifies the Instagram Business Account linked to the selected Facebook Page (username, profile picture, IG Business ID) for asset selection, accurate multi-device post preview, and Ad `instagram_user_id` identity. |
| **`instagram_content_publish`** | Publishes and schedules organic Instagram Business content (Feed images, Carousels, Reels with async container polling, Stories, and optional first comment) explicitly approved by the client in YUX Hub. |
| **`instagram_manage_insights`** | Retrieves Instagram Business Account and Media insights (v25 `views`, `reach`, `accounts_engaged`, `total_interactions`, `likes`, `comments`, `shares`, `saved`, `follower_count`) to power the client's organic analytics dashboard. |
| **`instagram_manage_comments`** | Publishes the optional client-authored first comment (e.g., hashtags or call-to-action link) immediately after publishing an organic Instagram Feed, Carousel, or Reels post via the YUX Hub Editorial Calendar. |

---

## 4. Roteiro dos 3 Screencasts OBS (1080p com Legendas em Inglês)

### Vídeo 1 — OAuth Unificado (`config_id`) + Seletor de Ativos (`pages_show_list`, `instagram_basic`, `business_management`)
1. Abrir **Portal YUX → Integrações → Marketing & Anúncios**.
2. Mostrar legenda: `"Step 1: User clicks Connect Meta Marketing & Social to start Facebook Login for Business (config_id)."`
3. Completar o consentimento da Meta na conta de teste e retornar para `/oauth/meta-marketing/callback`.
4. No modal `MetaAssetConnectModal`, selecionar **Conta de Anúncio (`act_...`)**, **Pixel**, **Página do Facebook** e **Instagram Business** e salvar.
5. Mostrar os ativos conectados com badge `Conectado` e token health OK.

### Vídeo 2 — Social Orgânico + Simulador Multi-Dispositivo + Métricas v25 (`pages_manage_posts`, `pages_read_engagement`, `instagram_content_publish`, `instagram_manage_insights`)
1. Abrir **Portal YUX → Marketing → Calendário Editorial** e clicar em **Novo Post Social**.
2. Alternar o **Simulador Multi-Dispositivo** (`IG Feed`, `IG Reels 9:16 Safe Zones`, `FB Desktop`, `Claro/Escuro`) mostrando o validador preflight ao vivo.
3. Publicar/agendar um post real na Página de teste e/ou Instagram Business de teste e abrir o link publicado no Facebook/Instagram comprovando a publicação real.
4. Voltar à aba **Desempenho Orgânico** e clicar em **Sincronizar métricas v25**, exibindo visualizações, alcance, interações e ranking de posts.

### Vídeo 3 — Meta Ads Completo + Governança IA (`ads_read`, `ads_management`)
1. Abrir **Portal YUX → Marketing → Autonomia IA (`/portal/marketing/autonomia`)** e mostrar rapidamente o nível `L2 — Copiloto`, tetos financeiros e botão de Kill Switch.
2. Abrir **Portal YUX → Campanhas → Nova Campanha Meta** (Wizard de 6 etapas), selecionar objetivo ODAX válido, público, orçamento, criativo (com preview em modo Anúncio) e criar a campanha em estado **`PAUSED`**.
3. Abrir o **Meta Ads Manager** lado a lado mostrando a campanha recém-criada em `PAUSED`, pausar/ativar e clicar em **Sincronizar com Meta** no Portal YUX exibindo os insights reais importados.

---

## 5. Checklist de Rollout Seguro Pós-Aprovação

- [ ] Migrations `0274`, `0275`, `0276`, `0277` e `0278` aplicadas no banco de homologação/produção via `MIGRATOR_DATABASE_URL`.
- [ ] Regressão de WhatsApp validada (envio e recebimento no `YUX Hub Atendimento` 100% operacional).
- [ ] Piloto interno com 1 organização (conta YUX) rodando 72h em `L2 (Copiloto)` monitorando `maintenance.monitorMetaTokens`, `social.dispatchScheduled` e `social.syncInsights`.
- [ ] App Review aprovado em **Live Mode** pela Meta para todas as permissões acima.
- [ ] Liberação gradual para clientes com padrão inicial **`L2 — Copiloto`** (nunca `L4` por padrão).
