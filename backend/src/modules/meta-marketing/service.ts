import { createHash, randomBytes } from 'node:crypto'
import type pg from 'pg'
import type { AppEnv } from '../../config/env.js'
import { ApiError } from '../../http/errors.js'
import {
  DEFAULT_META_MARKETING_GRAPH_VERSION,
  buildMetaMarketingOAuthUrl,
  debugMetaToken,
  exchangeMarketingOAuthCode,
  listMarketingProviderAssets,
  listMetaAdPixels,
  scopesForMetaMarketingBundle,
  type MetaAdPixelAsset,
  type MetaMarketingOAuthBundle,
} from '../../lib/edge-compat/providerOAuth.js'
import {
  decodeProviderSecretEncryptionKey,
  decryptProviderSecretValue,
  encryptProviderSecretValue,
  loadProviderSecretFromPool,
  storeProviderSecretToPool,
  type EncryptedProviderSecret,
} from '../../lib/edge-compat/providerSecrets.js'

type Queryable = Pick<pg.Pool, 'query'>

const OAUTH_STATE_TTL_MS = 15 * 60 * 1000
const STALE_THRESHOLD_DAYS = 14
const NEEDS_REAUTH_THRESHOLD_DAYS = 3
const DAY_MS = 24 * 60 * 60 * 1000

export type MetaMarketingEnv = Pick<
  AppEnv,
  | 'META_MARKETING_APP_ID'
  | 'META_MARKETING_APP_SECRET'
  | 'META_MARKETING_ADS_REDIRECT_URI'
  | 'META_MARKETING_LOGIN_CONFIG_ID'
  | 'META_MARKETING_OAUTH_ENABLED'
  | 'META_GRAPH_VERSION'
  | 'META_GRAPH_BASE_URL'
  | 'OAUTH_ALLOWED_REDIRECT_URIS'
  | 'PROVIDER_SECRET_ENCRYPTION_KEY_B64'
>

export interface MetaDiscoveredAdAccount {
  externalId: string
  name: string
  currency: string
  timeZone: string | null
  status: string | null
  businessId: string | null
  pixels: MetaAdPixelAsset[]
}

export interface MetaDiscoveredPage {
  externalId: string
  name: string
  category: string | null
  avatarUrl: string | null
  tasks: string[]
  instagramBusinessAccount: MetaDiscoveredInstagramAccount | null
}

export interface MetaDiscoveredInstagramAccount {
  externalId: string
  parentPageId: string
  username: string | null
  name: string
  avatarUrl: string | null
  followersCount: number | null
}

export interface MetaOAuthDiscoveryResult {
  sessionId: string
  bundle: MetaMarketingOAuthBundle
  returnPath: string
  expiresAt: string | null
  grantedScopes: string[]
  adAccounts: MetaDiscoveredAdAccount[]
  pages: MetaDiscoveredPage[]
  instagramAccounts: MetaDiscoveredInstagramAccount[]
}

export interface BindMetaMarketingAssetsInput {
  organizationId: string
  clientId: string
  contractId: string
  userId: string
  sessionId: string
  adAccounts?: Array<{
    externalAccountId: string
    defaultPageId?: string | null
    defaultInstagramActorId?: string | null
    defaultPixelId?: string | null
  }>
  facebookPageIds?: string[]
  instagramAccountIds?: string[]
}

type StagedSessionPayload = {
  flow?: string
  bundle?: MetaMarketingOAuthBundle
  returnPath?: string
  stagedUserToken?: EncryptedProviderSecret
  stagedPageTokens?: Record<string, EncryptedProviderSecret>
  tokenExpiresAt?: string | null
  grantedScopes?: string[]
  discovered?: {
    adAccounts: MetaDiscoveredAdAccount[]
    pages: MetaDiscoveredPage[]
    instagramAccounts: MetaDiscoveredInstagramAccount[]
  }
}

function hashState(state: string) {
  return createHash('sha256').update(state).digest('hex')
}

function requiredEnv(value: string | undefined, name: string) {
  if (!value?.trim()) throw new ApiError(503, `${name}_not_configured`)
  return value.trim()
}

function safeRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

function optionalString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function assertOAuthEnabled(env: MetaMarketingEnv) {
  if (env.META_MARKETING_OAUTH_ENABLED !== true) {
    throw new ApiError(503, 'meta_marketing_oauth_disabled')
  }
}

function resolveAllowedRedirectUri(env: MetaMarketingEnv) {
  const redirectUri = requiredEnv(env.META_MARKETING_ADS_REDIRECT_URI, 'META_MARKETING_ADS_REDIRECT_URI')
  const allowlist = (env.OAUTH_ALLOWED_REDIRECT_URIS || '')
    .split(',')
    .map(item => item.trim())
    .filter(Boolean)
  if (allowlist.length > 0 && !allowlist.includes(redirectUri)) {
    throw new ApiError(400, 'oauth_redirect_uri_not_allowed')
  }
  return redirectUri
}

function resolveGraphVersion(env: MetaMarketingEnv) {
  return env.META_GRAPH_VERSION || DEFAULT_META_MARKETING_GRAPH_VERSION
}

function resolveEncryptionKey(env: MetaMarketingEnv) {
  return decodeProviderSecretEncryptionKey(env.PROVIDER_SECRET_ENCRYPTION_KEY_B64 || process.env.PROVIDER_SECRET_ENCRYPTION_KEY_B64 || '')
}

function safeReturnPath(value?: string) {
  if (!value || !value.startsWith('/') || value.startsWith('//')) {
    return '/portal/empresa/integracoes'
  }
  return value
}

export function getMetaMarketingPublicConfig(env: MetaMarketingEnv) {
  const configured = Boolean(
    env.META_MARKETING_APP_ID?.trim()
    && env.META_MARKETING_APP_SECRET?.trim()
    && env.META_MARKETING_ADS_REDIRECT_URI?.trim(),
  )
  return {
    enabled: env.META_MARKETING_OAUTH_ENABLED === true,
    configured,
    loginConfigConfigured: Boolean(env.META_MARKETING_LOGIN_CONFIG_ID?.trim()),
    graphVersion: resolveGraphVersion(env),
  }
}

export function classifyMetaTokenHealth(input: {
  isValid: boolean
  expiresAt: string | null
  now?: Date
}): { status: 'connected' | 'stale' | 'needs_reauth'; reauthRequiredAt: string | null; daysRemaining: number | null } {
  const now = input.now ?? new Date()
  if (!input.isValid) {
    return { status: 'needs_reauth', reauthRequiredAt: now.toISOString(), daysRemaining: 0 }
  }
  if (!input.expiresAt) {
    // Non-expiring Page Access Token or System User Token.
    return { status: 'connected', reauthRequiredAt: null, daysRemaining: null }
  }
  const expiresMs = Date.parse(input.expiresAt)
  if (!Number.isFinite(expiresMs)) {
    return { status: 'needs_reauth', reauthRequiredAt: now.toISOString(), daysRemaining: 0 }
  }
  const remainingMs = expiresMs - now.getTime()
  const daysRemaining = Math.floor(remainingMs / DAY_MS)
  if (remainingMs <= NEEDS_REAUTH_THRESHOLD_DAYS * DAY_MS) {
    return { status: 'needs_reauth', reauthRequiredAt: now.toISOString(), daysRemaining: Math.max(0, daysRemaining) }
  }
  if (remainingMs <= STALE_THRESHOLD_DAYS * DAY_MS) {
    return { status: 'stale', reauthRequiredAt: input.expiresAt, daysRemaining }
  }
  return { status: 'connected', reauthRequiredAt: null, daysRemaining }
}

export async function startMetaMarketingOAuth(
  pool: Queryable,
  env: MetaMarketingEnv,
  input: {
    organizationId: string
    clientId: string
    contractId: string
    userId: string
    bundle: MetaMarketingOAuthBundle
    returnPath?: string
  },
) {
  assertOAuthEnabled(env)
  const appId = requiredEnv(env.META_MARKETING_APP_ID, 'META_MARKETING_APP_ID')
  requiredEnv(env.META_MARKETING_APP_SECRET, 'META_MARKETING_APP_SECRET')
  const redirectUri = resolveAllowedRedirectUri(env)
  const graphVersion = resolveGraphVersion(env)
  const requestedScopes = scopesForMetaMarketingBundle(input.bundle)
  const state = randomBytes(32).toString('base64url')
  const expiresAt = new Date(Date.now() + OAUTH_STATE_TTL_MS).toISOString()
  const provider = input.bundle === 'organic' ? 'meta_social' : 'meta_ads'
  const targetKind = input.bundle === 'organic' ? 'publishing' : 'ads'
  const protectedPayload: StagedSessionPayload = {
    flow: 'meta_marketing',
    bundle: input.bundle,
    returnPath: safeReturnPath(input.returnPath),
  }

  const inserted = await pool.query<{ id: string }>(
    `INSERT INTO public.provider_oauth_sessions (
       organization_id, client_id, contract_id, user_id, provider, target_kind,
       state_hash, status, requested_scopes, redirect_uri, expires_at, protected_payload
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,'started',$8,$9,$10,$11::jsonb)
     RETURNING id`,
    [
      input.organizationId,
      input.clientId,
      input.contractId,
      input.userId,
      provider,
      targetKind,
      hashState(state),
      requestedScopes,
      redirectUri,
      expiresAt,
      JSON.stringify(protectedPayload),
    ],
  )

  const authorizeUrl = buildMetaMarketingOAuthUrl({
    bundle: input.bundle,
    state,
    redirectUri,
    appId,
    configId: env.META_MARKETING_LOGIN_CONFIG_ID,
    graphVersion,
  })

  return {
    sessionId: inserted.rows[0]?.id,
    authorizeUrl,
    state,
    bundle: input.bundle,
    expiresAt,
    usesLoginConfig: Boolean(env.META_MARKETING_LOGIN_CONFIG_ID?.trim()),
    graphVersion,
  }
}

export async function completeMetaMarketingOAuth(
  pool: Queryable,
  env: MetaMarketingEnv,
  input: {
    organizationId: string
    userId: string
    state: string
    code: string
    fetcher?: typeof fetch
  },
): Promise<MetaOAuthDiscoveryResult> {
  assertOAuthEnabled(env)
  const appId = requiredEnv(env.META_MARKETING_APP_ID, 'META_MARKETING_APP_ID')
  const appSecret = requiredEnv(env.META_MARKETING_APP_SECRET, 'META_MARKETING_APP_SECRET')
  const redirectUri = resolveAllowedRedirectUri(env)
  const graphVersion = resolveGraphVersion(env)
  const rawKey = resolveEncryptionKey(env)

  const stateHash = hashState(input.state.trim())
  const found = await pool.query<{
    id: string
    organization_id: string
    client_id: string | null
    contract_id: string | null
    user_id: string | null
    provider: 'meta_social' | 'meta_ads'
    status: string
    expires_at: string | Date
    protected_payload: StagedSessionPayload | null
  }>(
    `SELECT id, organization_id, client_id, contract_id, user_id, provider, status, expires_at, protected_payload
     FROM public.provider_oauth_sessions
     WHERE state_hash = $1 AND organization_id = $2
     LIMIT 1`,
    [stateHash, input.organizationId],
  )

  const session = found.rows[0]
  if (!session) throw new ApiError(404, 'meta_oauth_session_not_found')

  const payload = safeRecord(session.protected_payload) as StagedSessionPayload
  // Guard: refuse sessions created by omnichannel/inbox flows (meta-channel-oauth.ts).
  if (payload.flow !== 'meta_marketing') {
    throw new ApiError(400, 'meta_oauth_session_flow_mismatch')
  }
  if (session.user_id && session.user_id !== input.userId) {
    throw new ApiError(403, 'meta_oauth_session_user_mismatch')
  }
  if (session.status !== 'started') {
    throw new ApiError(409, 'meta_oauth_session_already_processed')
  }
  const expiresMs = session.expires_at instanceof Date ? session.expires_at.getTime() : Date.parse(String(session.expires_at))
  if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
    await pool.query(
      `UPDATE public.provider_oauth_sessions SET status = 'expired', updated_at = NOW() WHERE id = $1`,
      [session.id],
    )
    throw new ApiError(410, 'meta_oauth_session_expired')
  }

  await pool.query(
    `UPDATE public.provider_oauth_sessions
     SET status = 'processing', processing_stage = 'exchanging_code', updated_at = NOW()
     WHERE id = $1`,
    [session.id],
  )

  const bundle: MetaMarketingOAuthBundle = payload.bundle === 'organic' || payload.bundle === 'ads' ? payload.bundle : 'full'
  const fetcher = input.fetcher || fetch

  try {
    const token = await exchangeMarketingOAuthCode({
      provider: session.provider,
      code: input.code.trim(),
      redirectUri,
      clientId: appId,
      clientSecret: appSecret,
      graphVersion,
      fetcher,
    })

    let grantedScopes = token.scopes
    let tokenExpiresAt = token.expiresAt ?? null
    try {
      const inspected = await debugMetaToken({
        inputToken: token.accessToken,
        appId,
        appSecret,
        graphVersion,
        graphBaseUrl: env.META_GRAPH_BASE_URL,
        fetcher,
      })
      if (inspected.scopes.length > 0) grantedScopes = inspected.scopes
      if (inspected.expiresAt !== undefined) tokenExpiresAt = inspected.expiresAt
    } catch {
      // Non-fatal during discovery; keep scopes/expiry from token exchange.
    }

    const pages: MetaDiscoveredPage[] = []
    const instagramAccounts: MetaDiscoveredInstagramAccount[] = []
    const stagedPageTokens: Record<string, EncryptedProviderSecret> = {}

    if (bundle === 'organic' || bundle === 'full' || bundle === 'ads') {
      try {
        const socialAssets = await listMarketingProviderAssets({
          provider: 'meta_social',
          accessToken: token.accessToken,
          graphVersion,
          includeAccessTokens: true,
          fetcher,
        })
        const igByPageId = new Map<string, MetaDiscoveredInstagramAccount>()
        for (const asset of socialAssets) {
          if (asset.assetKind !== 'instagram_business') continue
          const igMeta = safeRecord(safeRecord(asset.metadata).instagram)
          const ig: MetaDiscoveredInstagramAccount = {
            externalId: asset.externalId,
            parentPageId: asset.parentExternalId || '',
            username: optionalString(igMeta.username) || optionalString(asset.name),
            name: optionalString(igMeta.name) || asset.name,
            avatarUrl: optionalString(igMeta.profile_picture_url),
            followersCount: typeof igMeta.followers_count === 'number' ? igMeta.followers_count : null,
          }
          instagramAccounts.push(ig)
          if (ig.parentPageId) igByPageId.set(ig.parentPageId, ig)
        }

        for (const asset of socialAssets) {
          if (asset.assetKind !== 'facebook_page') continue
          const pageMeta = safeRecord(safeRecord(asset.metadata).page)
          const pictureData = safeRecord(safeRecord(pageMeta.picture).data)
          const rawTasks = Array.isArray(safeRecord(asset.metadata).tasks)
            ? (safeRecord(asset.metadata).tasks as unknown[]).filter((item): item is string => typeof item === 'string')
            : []
          if (asset.accessToken) {
            stagedPageTokens[asset.externalId] = await encryptProviderSecretValue(asset.accessToken, rawKey)
          }
          pages.push({
            externalId: asset.externalId,
            name: asset.name,
            category: optionalString(pageMeta.category),
            avatarUrl: optionalString(pictureData.url),
            tasks: rawTasks,
            instagramBusinessAccount: igByPageId.get(asset.externalId) ?? null,
          })
        }
      } catch (err) {
        if (bundle === 'organic') throw err
      }
    }

    const adAccounts: MetaDiscoveredAdAccount[] = []
    if (bundle === 'ads' || bundle === 'full') {
      const adAssets = await listMarketingProviderAssets({
        provider: 'meta_ads',
        accessToken: token.accessToken,
        graphVersion,
        fetcher,
      })
      for (const account of adAssets) {
        let pixels: MetaAdPixelAsset[] = []
        try {
          pixels = await listMetaAdPixels({
            accessToken: token.accessToken,
            adAccountId: account.externalId,
            graphVersion,
            graphBaseUrl: env.META_GRAPH_BASE_URL,
            fetcher,
          })
        } catch {
          pixels = []
        }
        adAccounts.push({
          externalId: account.externalId,
          name: account.name,
          currency: account.currency && /^[A-Z]{3}$/.test(account.currency) ? account.currency : 'BRL',
          timeZone: account.timeZone ?? null,
          status: account.status ?? null,
          businessId: account.parentExternalId ?? null,
          pixels,
        })
      }
    }

    const stagedUserToken = await encryptProviderSecretValue(token.accessToken, rawKey)
    const nextPayload: StagedSessionPayload = {
      flow: 'meta_marketing',
      bundle,
      returnPath: safeReturnPath(payload.returnPath),
      stagedUserToken,
      stagedPageTokens,
      tokenExpiresAt,
      grantedScopes,
      discovered: { adAccounts, pages, instagramAccounts },
    }

    await pool.query(
      `UPDATE public.provider_oauth_sessions
       SET processing_stage = 'awaiting_asset_selection',
           protected_payload = $2::jsonb,
           sanitized_result = $3::jsonb,
           updated_at = NOW()
       WHERE id = $1`,
      [
        session.id,
        JSON.stringify(nextPayload),
        JSON.stringify({
          bundle,
          adAccountCount: adAccounts.length,
          pageCount: pages.length,
          instagramAccountCount: instagramAccounts.length,
          grantedScopes,
          expiresAt: tokenExpiresAt,
        }),
      ],
    )

    return {
      sessionId: session.id,
      bundle,
      returnPath: safeReturnPath(payload.returnPath),
      expiresAt: tokenExpiresAt,
      grantedScopes,
      adAccounts,
      pages,
      instagramAccounts,
    }
  } catch (error) {
    await pool.query(
      `UPDATE public.provider_oauth_sessions
       SET status = 'failed', protected_error = $2, updated_at = NOW()
       WHERE id = $1`,
      [session.id, error instanceof Error ? error.message.slice(0, 400) : 'meta_oauth_exchange_failed'],
    )
    throw error
  }
}

export async function bindMetaMarketingAssets(
  pool: Queryable,
  env: MetaMarketingEnv,
  input: BindMetaMarketingAssetsInput,
) {
  assertOAuthEnabled(env)
  const rawKey = resolveEncryptionKey(env)

  const found = await pool.query<{
    id: string
    organization_id: string
    client_id: string | null
    contract_id: string | null
    user_id: string | null
    status: string
    protected_payload: StagedSessionPayload | null
  }>(
    `SELECT id, organization_id, client_id, contract_id, user_id, status, protected_payload
     FROM public.provider_oauth_sessions
     WHERE id = $1 AND organization_id = $2
     LIMIT 1`,
    [input.sessionId, input.organizationId],
  )

  const session = found.rows[0]
  if (!session) throw new ApiError(404, 'meta_oauth_session_not_found')
  const payload = safeRecord(session.protected_payload) as StagedSessionPayload
  if (payload.flow !== 'meta_marketing') throw new ApiError(400, 'meta_oauth_session_flow_mismatch')
  if (session.user_id && session.user_id !== input.userId) throw new ApiError(403, 'meta_oauth_session_user_mismatch')
  if (session.status !== 'processing') throw new ApiError(409, 'meta_oauth_session_not_ready_for_binding')
  if (!payload.stagedUserToken || !payload.discovered) throw new ApiError(400, 'meta_oauth_session_missing_staged_assets')

  const userToken = await decryptProviderSecretValue(payload.stagedUserToken, rawKey)
  const grantedScopes = Array.isArray(payload.grantedScopes) ? payload.grantedScopes : []
  const tokenExpiresAt = payload.tokenExpiresAt ?? null
  const discoveredAdAccounts = new Map(payload.discovered.adAccounts.map(item => [item.externalId, item]))
  const discoveredPages = new Map(payload.discovered.pages.map(item => [item.externalId, item]))
  const discoveredIgs = new Map(payload.discovered.instagramAccounts.map(item => [item.externalId, item]))

  const boundAds: Array<{ connectionId: string; adAccountId: string; externalAccountId: string; name: string }> = []
  const boundPublishing: Array<{ connectionId: string; provider: 'meta_facebook' | 'meta_instagram'; externalAssetId: string; name: string }> = []

  for (const selection of input.adAccounts ?? []) {
    const account = discoveredAdAccounts.get(selection.externalAccountId)
    if (!account) throw new ApiError(400, `unknown_meta_ad_account:${selection.externalAccountId}`)
    const connectionName = `Meta Ads - ${account.name}`
    const assetMetadata = {
      businessId: account.businessId,
      currency: account.currency,
      timeZone: account.timeZone,
      pixels: account.pixels,
    }

    const tokenKind = tokenExpiresAt ? 'user_long_lived' : 'system_user'
    const connRes = await pool.query<{ id: string }>(
      `INSERT INTO public.ad_provider_connections (
         organization_id, client_id, contract_id, provider, name, status,
         provider_account_id, provider_scopes, token_expires_at, reauth_required_at,
         last_health_check_at, default_page_id, default_instagram_actor_id,
         default_pixel_id, token_kind, asset_metadata, protected_error
       ) VALUES ($1,$2,$3,'meta',$4,'connected',$5,$6,$7,NULL,NOW(),$8,$9,$10,$11,$12::jsonb,NULL)
       ON CONFLICT (organization_id, provider, name) DO UPDATE SET
         client_id = EXCLUDED.client_id,
         contract_id = EXCLUDED.contract_id,
         status = 'connected',
         provider_account_id = EXCLUDED.provider_account_id,
         provider_scopes = EXCLUDED.provider_scopes,
         token_expires_at = EXCLUDED.token_expires_at,
         reauth_required_at = NULL,
         last_health_check_at = NOW(),
         default_page_id = EXCLUDED.default_page_id,
         default_instagram_actor_id = EXCLUDED.default_instagram_actor_id,
         default_pixel_id = EXCLUDED.default_pixel_id,
         token_kind = EXCLUDED.token_kind,
         asset_metadata = EXCLUDED.asset_metadata,
         protected_error = NULL,
         updated_at = NOW()
       RETURNING id`,
      [
        input.organizationId,
        input.clientId,
        input.contractId,
        connectionName,
        account.externalId,
        grantedScopes,
        tokenExpiresAt,
        selection.defaultPageId ?? null,
        selection.defaultInstagramActorId ?? null,
        selection.defaultPixelId ?? null,
        tokenKind,
        JSON.stringify(assetMetadata),
      ],
    )
    const connectionId = connRes.rows[0]?.id
    if (!connectionId) throw new ApiError(500, 'ad_provider_connection_upsert_failed')

    const stored = await storeProviderSecretToPool(
      pool,
      {
        organizationId: input.organizationId,
        clientId: input.clientId,
        contractId: input.contractId,
        provider: 'meta_ads',
        targetKind: 'ads',
        connectionTable: 'ad_provider_connections',
        connectionId,
        secretKind: 'access_token',
        value: userToken,
        expiresAt: tokenExpiresAt,
        metadata: { tokenKind: 'user_long_lived', externalAccountId: account.externalId },
      },
      rawKey,
    )

    await pool.query(
      `UPDATE public.ad_provider_connections SET token_reference = $2, updated_at = NOW() WHERE id = $1`,
      [connectionId, stored.reference],
    )

    const adAccountRes = await pool.query<{ id: string }>(
      `INSERT INTO public.ad_accounts (
         provider_connection_id, provider, external_account_id, name, currency, status,
         parent_external_account_id, time_zone, can_manage_campaigns, metadata
       ) VALUES ($1,'meta',$2,$3,$4,'active',$5,$6,TRUE,$7::jsonb)
       ON CONFLICT (provider, external_account_id) DO UPDATE SET
         provider_connection_id = EXCLUDED.provider_connection_id,
         name = EXCLUDED.name,
         currency = EXCLUDED.currency,
         status = 'active',
         parent_external_account_id = EXCLUDED.parent_external_account_id,
         time_zone = EXCLUDED.time_zone,
         can_manage_campaigns = TRUE,
         metadata = EXCLUDED.metadata,
         updated_at = NOW()
       RETURNING id`,
      [
        connectionId,
        account.externalId,
        account.name,
        account.currency,
        account.businessId,
        account.timeZone,
        JSON.stringify({ pixels: account.pixels }),
      ],
    )

    boundAds.push({
      connectionId,
      adAccountId: adAccountRes.rows[0]?.id || '',
      externalAccountId: account.externalId,
      name: account.name,
    })
  }

  for (const pageId of input.facebookPageIds ?? []) {
    const page = discoveredPages.get(pageId)
    if (!page) throw new ApiError(400, `unknown_meta_facebook_page:${pageId}`)
    const encryptedPageToken = payload.stagedPageTokens?.[pageId]
    const pageToken = encryptedPageToken
      ? await decryptProviderSecretValue(encryptedPageToken, rawKey)
      : userToken
    // Page tokens derived from a long-lived user token do not carry a 60d expiry.
    const pageTokenExpiresAt = encryptedPageToken ? null : tokenExpiresAt

    const connRes = await pool.query<{ id: string }>(
      `INSERT INTO public.publishing_connections (
         organization_id, client_id, contract_id, provider, name, status,
         auth_type, provider_asset_id, provider_asset_name, provider_scopes,
         token_expires_at, reauth_required_at, last_verified_at, last_health_check_at,
         avatar_url, public_config, metadata, created_by, protected_error
       ) VALUES ($1,$2,$3,'meta_facebook',$4,'connected','token_reference',$5,$6,$7,$8,NULL,NOW(),NOW(),$9,$10::jsonb,$11::jsonb,$12,NULL)
       ON CONFLICT (contract_id, provider, name) DO UPDATE SET
         status = 'connected',
         auth_type = 'token_reference',
         provider_asset_id = EXCLUDED.provider_asset_id,
         provider_asset_name = EXCLUDED.provider_asset_name,
         provider_scopes = EXCLUDED.provider_scopes,
         token_expires_at = EXCLUDED.token_expires_at,
         reauth_required_at = NULL,
         last_verified_at = NOW(),
         last_health_check_at = NOW(),
         avatar_url = EXCLUDED.avatar_url,
         public_config = EXCLUDED.public_config,
         metadata = EXCLUDED.metadata,
         protected_error = NULL,
         updated_at = NOW()
       RETURNING id`,
      [
        input.organizationId,
        input.clientId,
        input.contractId,
        page.name,
        page.externalId,
        page.name,
        grantedScopes,
        pageTokenExpiresAt,
        page.avatarUrl,
        JSON.stringify({ category: page.category }),
        JSON.stringify({ tasks: page.tasks }),
        input.userId,
      ],
    )
    const connectionId = connRes.rows[0]?.id
    if (!connectionId) throw new ApiError(500, 'publishing_connection_upsert_failed')

    const stored = await storeProviderSecretToPool(
      pool,
      {
        organizationId: input.organizationId,
        clientId: input.clientId,
        contractId: input.contractId,
        provider: 'meta_social',
        targetKind: 'publishing',
        connectionTable: 'publishing_connections',
        connectionId,
        secretKind: 'access_token',
        value: pageToken,
        expiresAt: pageTokenExpiresAt,
        metadata: { assetKind: 'facebook_page', pageId: page.externalId },
      },
      rawKey,
    )

    await pool.query(
      `UPDATE public.publishing_connections SET token_reference = $2, updated_at = NOW() WHERE id = $1`,
      [connectionId, stored.reference],
    )

    boundPublishing.push({
      connectionId,
      provider: 'meta_facebook',
      externalAssetId: page.externalId,
      name: page.name,
    })
  }

  for (const igId of input.instagramAccountIds ?? []) {
    const ig = discoveredIgs.get(igId)
    if (!ig) throw new ApiError(400, `unknown_meta_instagram_account:${igId}`)
    const encryptedPageToken = ig.parentPageId ? payload.stagedPageTokens?.[ig.parentPageId] : undefined
    const pageToken = encryptedPageToken
      ? await decryptProviderSecretValue(encryptedPageToken, rawKey)
      : userToken
    const igTokenExpiresAt = encryptedPageToken ? null : tokenExpiresAt
    const displayName = ig.username ? `@${ig.username}` : ig.name

    const connRes = await pool.query<{ id: string }>(
      `INSERT INTO public.publishing_connections (
         organization_id, client_id, contract_id, provider, name, status,
         username, auth_type, provider_asset_id, provider_asset_name,
         provider_parent_asset_id, provider_scopes, token_expires_at,
         reauth_required_at, last_verified_at, last_health_check_at,
         avatar_url, public_config, metadata, created_by, protected_error
       ) VALUES ($1,$2,$3,'meta_instagram',$4,'connected',$5,'token_reference',$6,$7,$8,$9,$10,NULL,NOW(),NOW(),$11,$12::jsonb,$13::jsonb,$14,NULL)
       ON CONFLICT (contract_id, provider, name) DO UPDATE SET
         status = 'connected',
         username = EXCLUDED.username,
         auth_type = 'token_reference',
         provider_asset_id = EXCLUDED.provider_asset_id,
         provider_asset_name = EXCLUDED.provider_asset_name,
         provider_parent_asset_id = EXCLUDED.provider_parent_asset_id,
         provider_scopes = EXCLUDED.provider_scopes,
         token_expires_at = EXCLUDED.token_expires_at,
         reauth_required_at = NULL,
         last_verified_at = NOW(),
         last_health_check_at = NOW(),
         avatar_url = EXCLUDED.avatar_url,
         public_config = EXCLUDED.public_config,
         metadata = EXCLUDED.metadata,
         protected_error = NULL,
         updated_at = NOW()
       RETURNING id`,
      [
        input.organizationId,
        input.clientId,
        input.contractId,
        displayName,
        ig.username,
        ig.externalId,
        ig.name,
        ig.parentPageId || null,
        grantedScopes,
        igTokenExpiresAt,
        ig.avatarUrl,
        JSON.stringify({ followersCount: ig.followersCount }),
        JSON.stringify({ parentPageId: ig.parentPageId }),
        input.userId,
      ],
    )
    const connectionId = connRes.rows[0]?.id
    if (!connectionId) throw new ApiError(500, 'publishing_connection_upsert_failed')

    const stored = await storeProviderSecretToPool(
      pool,
      {
        organizationId: input.organizationId,
        clientId: input.clientId,
        contractId: input.contractId,
        provider: 'meta_social',
        targetKind: 'publishing',
        connectionTable: 'publishing_connections',
        connectionId,
        secretKind: 'access_token',
        value: pageToken,
        expiresAt: igTokenExpiresAt,
        metadata: { assetKind: 'instagram_business', instagramAccountId: ig.externalId, parentPageId: ig.parentPageId },
      },
      rawKey,
    )

    await pool.query(
      `UPDATE public.publishing_connections SET token_reference = $2, updated_at = NOW() WHERE id = $1`,
      [connectionId, stored.reference],
    )

    boundPublishing.push({
      connectionId,
      provider: 'meta_instagram',
      externalAssetId: ig.externalId,
      name: displayName,
    })
  }

  // Scrub staged encrypted tokens from provider_oauth_sessions upon completion.
  await pool.query(
    `UPDATE public.provider_oauth_sessions
     SET status = 'completed',
         processing_stage = 'completed',
         completed_at = NOW(),
         protected_payload = $2::jsonb,
         updated_at = NOW()
     WHERE id = $1`,
    [
      session.id,
      JSON.stringify({
        flow: 'meta_marketing',
        bundle: payload.bundle ?? 'full',
        completedBoundAds: boundAds.length,
        completedBoundPublishing: boundPublishing.length,
      }),
    ],
  )

  return { boundAds, boundPublishing }
}

export async function listMetaMarketingConnections(
  pool: Queryable,
  input: { organizationId: string; contractId?: string },
) {
  const adsRes = await pool.query<{
    id: string
    organization_id: string
    client_id: string | null
    contract_id: string | null
    provider: string
    name: string
    status: string
    provider_account_id: string | null
    provider_scopes: string[] | null
    token_expires_at: string | Date | null
    reauth_required_at: string | Date | null
    last_health_check_at: string | Date | null
    default_page_id: string | null
    default_instagram_actor_id: string | null
    default_pixel_id: string | null
    token_kind: string | null
    asset_metadata: Record<string, unknown> | null
    protected_error: string | null
    updated_at: string | Date
  }>(
    `SELECT id, organization_id, client_id, contract_id, provider, name, status,
            provider_account_id, provider_scopes, token_expires_at, reauth_required_at,
            last_health_check_at, default_page_id, default_instagram_actor_id,
            default_pixel_id, token_kind, asset_metadata, protected_error, updated_at
     FROM public.ad_provider_connections
     WHERE organization_id = $1 AND provider = 'meta'
       AND ($2::uuid IS NULL OR contract_id = $2::uuid)
     ORDER BY updated_at DESC`,
    [input.organizationId, input.contractId ?? null],
  )

  const pubRes = await pool.query<{
    id: string
    organization_id: string
    client_id: string
    contract_id: string
    provider: string
    name: string
    status: string
    username: string | null
    provider_asset_id: string | null
    provider_asset_name: string | null
    provider_parent_asset_id: string | null
    provider_scopes: string[] | null
    token_expires_at: string | Date | null
    reauth_required_at: string | Date | null
    last_verified_at: string | Date | null
    last_health_check_at: string | Date | null
    avatar_url: string | null
    public_config: Record<string, unknown> | null
    protected_error: string | null
    updated_at: string | Date
  }>(
    `SELECT id, organization_id, client_id, contract_id, provider, name, status,
            username, provider_asset_id, provider_asset_name, provider_parent_asset_id,
            provider_scopes, token_expires_at, reauth_required_at, last_verified_at,
            last_health_check_at, avatar_url, public_config, protected_error, updated_at
     FROM public.publishing_connections
     WHERE organization_id = $1
       AND provider IN ('meta_facebook', 'meta_instagram')
       AND ($2::uuid IS NULL OR contract_id = $2::uuid)
     ORDER BY updated_at DESC`,
    [input.organizationId, input.contractId ?? null],
  )

  return {
    adConnections: adsRes.rows.map(row => ({
      id: row.id,
      kind: 'ads' as const,
      provider: row.provider,
      name: row.name,
      status: row.status,
      externalAccountId: row.provider_account_id,
      scopes: row.provider_scopes ?? [],
      tokenKind: row.token_kind ?? 'user_long_lived',
      tokenExpiresAt: toIso(row.token_expires_at),
      reauthRequiredAt: toIso(row.reauth_required_at),
      lastHealthCheckAt: toIso(row.last_health_check_at),
      defaultPageId: row.default_page_id,
      defaultInstagramActorId: row.default_instagram_actor_id,
      defaultPixelId: row.default_pixel_id,
      assetMetadata: row.asset_metadata ?? {},
      protectedError: row.protected_error,
      updatedAt: toIso(row.updated_at),
    })),
    publishingConnections: pubRes.rows.map(row => ({
      id: row.id,
      kind: 'publishing' as const,
      provider: row.provider,
      name: row.name,
      status: row.status,
      username: row.username,
      externalAssetId: row.provider_asset_id,
      externalAssetName: row.provider_asset_name,
      parentAssetId: row.provider_parent_asset_id,
      avatarUrl: row.avatar_url,
      scopes: row.provider_scopes ?? [],
      tokenExpiresAt: toIso(row.token_expires_at),
      reauthRequiredAt: toIso(row.reauth_required_at),
      lastVerifiedAt: toIso(row.last_verified_at),
      lastHealthCheckAt: toIso(row.last_health_check_at),
      publicConfig: row.public_config ?? {},
      protectedError: row.protected_error,
      updatedAt: toIso(row.updated_at),
    })),
  }
}

export async function checkMetaMarketingConnectionHealth(
  pool: Queryable,
  env: MetaMarketingEnv,
  input: {
    organizationId: string
    kind: 'ads' | 'publishing'
    connectionId: string
    fetcher?: typeof fetch
  },
) {
  const appId = requiredEnv(env.META_MARKETING_APP_ID, 'META_MARKETING_APP_ID')
  const appSecret = requiredEnv(env.META_MARKETING_APP_SECRET, 'META_MARKETING_APP_SECRET')
  const graphVersion = resolveGraphVersion(env)
  const rawKey = resolveEncryptionKey(env)
  const table = input.kind === 'ads' ? 'ad_provider_connections' : 'publishing_connections'

  const found = await pool.query<{ id: string; token_reference: string | null }>(
    `SELECT id, token_reference FROM public.${table} WHERE id = $1 AND organization_id = $2 LIMIT 1`,
    [input.connectionId, input.organizationId],
  )
  const row = found.rows[0]
  if (!row) throw new ApiError(404, 'meta_marketing_connection_not_found')
  if (!row.token_reference) {
    await pool.query(
      `UPDATE public.${table}
       SET status = 'needs_reauth', reauth_required_at = COALESCE(reauth_required_at, NOW()),
           last_health_check_at = NOW(), protected_error = 'missing_token_reference', updated_at = NOW()
       WHERE id = $1`,
      [row.id],
    )
    return { connectionId: row.id, kind: input.kind, status: 'needs_reauth' as const, isValid: false, expiresAt: null, scopes: [] as string[], daysRemaining: 0 }
  }

  const secret = await loadProviderSecretFromPool(pool, row.token_reference, rawKey)
  const debug = await debugMetaToken({
    inputToken: secret.value,
    appId,
    appSecret,
    graphVersion,
    graphBaseUrl: env.META_GRAPH_BASE_URL,
    fetcher: input.fetcher,
  })
  const health = classifyMetaTokenHealth({ isValid: debug.isValid, expiresAt: debug.expiresAt ?? null })

  await pool.query(
    `UPDATE public.${table}
     SET status = $2,
         token_expires_at = $3,
         reauth_required_at = $4,
         provider_scopes = CASE WHEN COALESCE(array_length($5::text[], 1), 0) > 0 THEN $5::text[] ELSE provider_scopes END,
         last_health_check_at = NOW(),
         protected_error = $6,
         updated_at = NOW()
     WHERE id = $1`,
    [
      row.id,
      health.status,
      debug.expiresAt ?? null,
      health.reauthRequiredAt,
      debug.scopes,
      debug.isValid ? null : (debug.errorMessage || 'meta_token_invalid'),
    ],
  )

  return {
    connectionId: row.id,
    kind: input.kind,
    status: health.status,
    isValid: debug.isValid,
    expiresAt: debug.expiresAt ?? null,
    scopes: debug.scopes,
    daysRemaining: health.daysRemaining,
    errorMessage: debug.errorMessage ?? null,
  }
}

export async function disconnectMetaMarketingConnection(
  pool: Queryable,
  input: {
    organizationId: string
    kind: 'ads' | 'publishing'
    connectionId: string
  },
) {
  const table = input.kind === 'ads' ? 'ad_provider_connections' : 'publishing_connections'
  const found = await pool.query<{ id: string; token_reference: string | null }>(
    `SELECT id, token_reference FROM public.${table} WHERE id = $1 AND organization_id = $2 LIMIT 1`,
    [input.connectionId, input.organizationId],
  )
  const row = found.rows[0]
  if (!row) throw new ApiError(404, 'meta_marketing_connection_not_found')

  if (row.token_reference) {
    await pool.query(
      `DELETE FROM public.provider_integration_secrets WHERE reference = $1 AND organization_id = $2`,
      [row.token_reference, input.organizationId],
    )
  }

  // Respect existing CHECK constraints:
  // ad_provider_connections accepts ('connected','stale','needs_reauth','failed')
  // publishing_connections accepts ('needs_setup','connected','stale','needs_reauth','failed','disabled')
  if (input.kind === 'ads') {
    await pool.query(
      `UPDATE public.ad_provider_connections
       SET status = 'needs_reauth', token_reference = NULL, reauth_required_at = NOW(),
           protected_error = 'disconnected_by_user', updated_at = NOW()
       WHERE id = $1 AND organization_id = $2`,
      [row.id, input.organizationId],
    )
  } else {
    await pool.query(
      `UPDATE public.publishing_connections
       SET status = 'disabled', token_reference = NULL,
           protected_error = 'disconnected_by_user', updated_at = NOW()
       WHERE id = $1 AND organization_id = $2`,
      [row.id, input.organizationId],
    )
  }

  return { connectionId: row.id, kind: input.kind, disconnected: true }
}

export async function monitorMetaTokens(
  pool: Queryable,
  env: MetaMarketingEnv,
  options: { fetcher?: typeof fetch; now?: Date } = {},
) {
  if (env.META_MARKETING_OAUTH_ENABLED !== true || !env.META_MARKETING_APP_ID?.trim() || !env.META_MARKETING_APP_SECRET?.trim()) {
    return { checked: 0, healthy: 0, stale: 0, needsReauth: 0, failed: 0, skipped: 'meta_marketing_not_configured' as const }
  }

  const now = options.now ?? new Date()
  const adsRows = await pool.query<{ id: string; organization_id: string }>(
    `SELECT id, organization_id
     FROM public.ad_provider_connections
     WHERE provider = 'meta'
       AND status IN ('connected', 'stale')
       AND token_reference IS NOT NULL
       AND (
         (token_expires_at IS NOT NULL AND token_expires_at <= NOW() + INTERVAL '14 days')
         OR last_health_check_at IS NULL
         OR last_health_check_at <= NOW() - INTERVAL '24 hours'
       )
     LIMIT 100`,
  )

  const pubRows = await pool.query<{ id: string; organization_id: string }>(
    `SELECT id, organization_id
     FROM public.publishing_connections
     WHERE provider IN ('meta_facebook', 'meta_instagram')
       AND status IN ('connected', 'stale')
       AND token_reference IS NOT NULL
       AND (
         (token_expires_at IS NOT NULL AND token_expires_at <= NOW() + INTERVAL '14 days')
         OR last_health_check_at IS NULL
         OR last_health_check_at <= NOW() - INTERVAL '24 hours'
       )
     LIMIT 100`,
  )

  let checked = 0
  let healthy = 0
  let stale = 0
  let needsReauth = 0
  let failed = 0

  const targets: Array<{ kind: 'ads' | 'publishing'; id: string; organizationId: string }> = [
    ...adsRows.rows.map(row => ({ kind: 'ads' as const, id: row.id, organizationId: row.organization_id })),
    ...pubRows.rows.map(row => ({ kind: 'publishing' as const, id: row.id, organizationId: row.organization_id })),
  ]

  for (const target of targets) {
    checked += 1
    try {
      const result = await checkMetaMarketingConnectionHealth(pool, env, {
        organizationId: target.organizationId,
        kind: target.kind,
        connectionId: target.id,
        fetcher: options.fetcher,
      })
      if (result.status === 'connected') healthy += 1
      else if (result.status === 'stale') stale += 1
      else needsReauth += 1
    } catch {
      failed += 1
    }
  }

  return { checked, healthy, stale, needsReauth, failed, checkedAt: now.toISOString() }
}

function toIso(value: string | Date | null | undefined): string | null {
  if (!value) return null
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString()
}
