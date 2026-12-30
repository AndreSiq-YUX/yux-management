import { randomBytes } from 'node:crypto'
import type pg from 'pg'
import { describe, expect, it } from 'vitest'
import {
  buildMetaMarketingOAuthUrl,
  DEFAULT_META_MARKETING_GRAPH_VERSION,
} from '../src/lib/edge-compat/providerOAuth.js'
import {
  bindMetaMarketingAssets,
  classifyMetaTokenHealth,
  completeMetaMarketingOAuth,
  disconnectMetaMarketingConnection,
  getMetaMarketingPublicConfig,
  startMetaMarketingOAuth,
  type MetaMarketingEnv,
} from '../src/modules/meta-marketing/service.js'

const TEST_ENC_KEY = randomBytes(32).toString('base64')

function makeEnv(overrides: Partial<MetaMarketingEnv> = {}): MetaMarketingEnv {
  return {
    META_MARKETING_APP_ID: '777888999000111',
    META_MARKETING_APP_SECRET: 'marketing-app-secret',
    META_MARKETING_ADS_REDIRECT_URI: 'https://hub.yux.com.br/oauth/meta-marketing/callback',
    META_MARKETING_LOGIN_CONFIG_ID: 'cfg_business_123',
    META_MARKETING_OAUTH_ENABLED: true,
    META_GRAPH_VERSION: 'v25.0',
    META_GRAPH_BASE_URL: 'https://graph.facebook.com',
    OAUTH_ALLOWED_REDIRECT_URIS: 'https://hub.yux.com.br/oauth/meta/callback,https://hub.yux.com.br/oauth/meta-marketing/callback',
    PROVIDER_SECRET_ENCRYPTION_KEY_B64: TEST_ENC_KEY,
    ...overrides,
  }
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function mockPool(query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>): Pick<pg.Pool, 'query'> {
  return { query } as unknown as Pick<pg.Pool, 'query'>
}

describe('Meta Marketing & Organic Social OAuth service (Phase 1)', () => {
  it('blocks OAuth start cleanly when META_MARKETING_OAUTH_ENABLED is false', async () => {
    const pool = mockPool(async () => ({ rows: [] }))
    const env = makeEnv({ META_MARKETING_OAUTH_ENABLED: false })
    expect(getMetaMarketingPublicConfig(env).enabled).toBe(false)

    await expect(startMetaMarketingOAuth(pool, env, {
      organizationId: '11111111-1111-1111-1111-111111111111',
      clientId: '22222222-2222-2222-2222-222222222222',
      contractId: '33333333-3333-3333-3333-333333333333',
      userId: '44444444-4444-4444-4444-444444444444',
      bundle: 'full',
    })).rejects.toThrow('meta_marketing_oauth_disabled')
  })

  it('builds Facebook Login for Business URL with config_id and v25.0 by default, falling back to scopes when config_id is omitted', () => {
    const withConfig = new URL(buildMetaMarketingOAuthUrl({
      bundle: 'full',
      state: 'state_abc',
      redirectUri: 'https://hub.yux.com.br/oauth/meta-marketing/callback',
      appId: '777888999000111',
      configId: 'cfg_business_123',
    }))
    expect(withConfig.pathname).toBe(`/${DEFAULT_META_MARKETING_GRAPH_VERSION}/dialog/oauth`)
    expect(withConfig.searchParams.get('config_id')).toBe('cfg_business_123')
    expect(withConfig.searchParams.get('scope')).toBeNull()

    const withScopes = new URL(buildMetaMarketingOAuthUrl({
      bundle: 'organic',
      state: 'state_xyz',
      redirectUri: 'https://hub.yux.com.br/oauth/meta-marketing/callback',
      appId: '777888999000111',
    }))
    expect(withScopes.searchParams.get('config_id')).toBeNull()
    expect(withScopes.searchParams.get('scope')).toContain('instagram_content_publish')
    expect(withScopes.searchParams.get('scope')).toContain('instagram_manage_insights')
  })

  it('rejects inbox/omnichannel sessions in provider_oauth_sessions lacking protected_payload.flow = meta_marketing', async () => {
    const pool = mockPool(async () => ({
      rows: [{
        id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        organization_id: '11111111-1111-1111-1111-111111111111',
        client_id: '22222222-2222-2222-2222-222222222222',
        contract_id: '33333333-3333-3333-3333-333333333333',
        user_id: '44444444-4444-4444-4444-444444444444',
        provider: 'meta_social',
        status: 'started',
        expires_at: new Date(Date.now() + 60_000).toISOString(),
        protected_payload: {},
      }],
    }))

    await expect(completeMetaMarketingOAuth(pool, makeEnv(), {
      organizationId: '11111111-1111-1111-1111-111111111111',
      userId: '44444444-4444-4444-4444-444444444444',
      state: 'inbox-session-state-1234567890',
      code: 'oauth-code-1234',
    })).rejects.toThrow('meta_oauth_session_flow_mismatch')
  })

  it('runs start -> callback discovery -> bind assets using provider=meta for ad_provider_connections and scrubs staged tokens', async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = []
    let storedSession: {
      id: string
      status: string
      protected_payload: Record<string, unknown>
      [key: string]: unknown
    } | null = null
    const storedSecrets = new Map<string, Record<string, unknown>>()

    const pool = mockPool(async (sql: string, params: unknown[] = []) => {
        queries.push({ sql, params })
        if (sql.includes('INSERT INTO public.provider_oauth_sessions')) {
          storedSession = {
            id: '99999999-9999-9999-9999-999999999999',
            organization_id: params[0],
            client_id: params[1],
            contract_id: params[2],
            user_id: params[3],
            provider: params[4],
            target_kind: params[5],
            state_hash: params[6],
            status: 'started',
            expires_at: params[9],
            protected_payload: JSON.parse(String(params[10])),
          }
          return { rows: [{ id: storedSession.id }] }
        }
        if (sql.includes('FROM public.provider_oauth_sessions')) {
          return { rows: storedSession ? [storedSession] : [] }
        }
        if (sql.includes('UPDATE public.provider_oauth_sessions')) {
          if (storedSession) {
            if (sql.includes("status = 'processing'")) storedSession.status = 'processing'
            if (sql.includes("status = 'completed'")) {
              storedSession.status = 'completed'
              storedSession.protected_payload = JSON.parse(String(params[1]))
            }
            if (sql.includes("processing_stage = 'awaiting_asset_selection'")) {
              storedSession.protected_payload = JSON.parse(String(params[1]))
            }
          }
          return { rows: [] }
        }
        if (sql.includes('INSERT INTO public.ad_provider_connections')) {
          return { rows: [{ id: 'aaaa1111-1111-1111-1111-111111111111' }] }
        }
        if (sql.includes('INSERT INTO public.ad_accounts')) {
          return { rows: [{ id: 'bbbb1111-1111-1111-1111-111111111111' }] }
        }
        if (sql.includes('INSERT INTO public.publishing_connections')) {
          const isIg = sql.includes("'meta_instagram'")
          return { rows: [{ id: isIg ? 'cccc2222-2222-2222-2222-222222222222' : 'cccc1111-1111-1111-1111-111111111111' }] }
        }
        if (sql.includes('INSERT INTO public.provider_integration_secrets')) {
          storedSecrets.set(String(params[8]), { provider: params[3], table: params[5], expiresAt: params[11] })
          return { rows: [{ reference: params[8], expires_at: params[11], metadata: JSON.parse(String(params[12])) }] }
        }
        return { rows: [] }
      })

    const fetcher: typeof fetch = async (input) => {
      const url = String(input)
      if (url.includes('/oauth/access_token') && url.includes('code=')) {
        return jsonResponse({ access_token: 'short-user-token', expires_in: 3600, token_type: 'bearer' })
      }
      if (url.includes('/oauth/access_token') && url.includes('fb_exchange_token=')) {
        return jsonResponse({ access_token: 'long-user-token', expires_in: 5184000, token_type: 'bearer' })
      }
      if (url.includes('/debug_token')) {
        return jsonResponse({
          data: {
            is_valid: true,
            app_id: '777888999000111',
            type: 'USER',
            expires_at: Math.floor(Date.now() / 1000) + 5184000,
            scopes: ['ads_management', 'ads_read', 'pages_manage_posts', 'instagram_content_publish'],
          },
        })
      }
      if (url.includes('/me/accounts')) {
        return jsonResponse({
          data: [{
            id: 'page_101',
            name: 'YUX Clinica',
            access_token: 'page-token-never-expires',
            category: 'Medical',
            picture: { data: { url: 'https://cdn.example.com/page.jpg' } },
            tasks: ['MANAGE', 'CREATE_CONTENT', 'ADVERTISE'],
            instagram_business_account: {
              id: 'ig_202',
              username: 'yuxclinica',
              name: 'YUX Clinica Oficial',
              profile_picture_url: 'https://cdn.example.com/ig.jpg',
              followers_count: 12400,
            },
          }],
        })
      }
      if (url.includes('/me/adaccounts')) {
        return jsonResponse({
          data: [{
            id: 'act_555001',
            account_id: '555001',
            name: 'Conta Ads Principal',
            account_status: 1,
            currency: 'BRL',
            timezone_name: 'America/Sao_Paulo',
            business: { id: '908069556385083', name: 'YUX' },
          }],
        })
      }
      if (url.includes('/act_555001/adspixels')) {
        return jsonResponse({
          data: [{ id: 'px_999', name: 'Pixel Principal', last_fired_time: '2026-12-20T10:00:00Z' }],
        })
      }
      throw new Error(`Unexpected fetch URL: ${url}`)
    }

    const env = makeEnv()
    const started = await startMetaMarketingOAuth(pool, env, {
      organizationId: '11111111-1111-1111-1111-111111111111',
      clientId: '22222222-2222-2222-2222-222222222222',
      contractId: '33333333-3333-3333-3333-333333333333',
      userId: '44444444-4444-4444-4444-444444444444',
      bundle: 'full',
    })
    expect(started.authorizeUrl).toContain('777888999000111')
    expect(started.authorizeUrl).toContain('config_id=cfg_business_123')

    const discovered = await completeMetaMarketingOAuth(pool, env, {
      organizationId: '11111111-1111-1111-1111-111111111111',
      userId: '44444444-4444-4444-4444-444444444444',
      state: started.state,
      code: 'valid-oauth-code',
      fetcher,
    })
    expect(discovered.adAccounts).toHaveLength(1)
    expect(discovered.adAccounts[0]?.pixels[0]?.id).toBe('px_999')
    expect(discovered.pages).toHaveLength(1)
    expect(discovered.instagramAccounts[0]?.username).toBe('yuxclinica')

    const bound = await bindMetaMarketingAssets(pool, env, {
      organizationId: '11111111-1111-1111-1111-111111111111',
      clientId: '22222222-2222-2222-2222-222222222222',
      contractId: '33333333-3333-3333-3333-333333333333',
      userId: '44444444-4444-4444-4444-444444444444',
      sessionId: discovered.sessionId,
      adAccounts: [{
        externalAccountId: '555001',
        defaultPageId: 'page_101',
        defaultInstagramActorId: 'ig_202',
        defaultPixelId: 'px_999',
      }],
      facebookPageIds: ['page_101'],
      instagramAccountIds: ['ig_202'],
    })

    expect(bound.boundAds).toHaveLength(1)
    expect(bound.boundPublishing).toHaveLength(2)

    // Verify ad_provider_connections uses provider = 'meta' (matching DB CHECK constraint).
    const adConnInsert = queries.find(q => q.sql.includes('INSERT INTO public.ad_provider_connections'))
    expect(adConnInsert?.sql).toContain("'meta'")
    expect(adConnInsert?.sql).not.toContain("'meta_ads'")

    // Verify secrets were encrypted & stored in provider_integration_secrets (3 total: ads, fb, ig).
    expect(storedSecrets.size).toBe(3)
    // Verify staged tokens were scrubbed from provider_oauth_sessions.protected_payload.
    const completedSession = storedSession as { status: string; protected_payload: Record<string, unknown> } | null
    expect(completedSession?.protected_payload?.stagedUserToken).toBeUndefined()
    expect(completedSession?.protected_payload?.stagedPageTokens).toBeUndefined()
    expect(completedSession?.status).toBe('completed')
  })

  it('classifies token health strictly into existing CHECK statuses (connected / stale / needs_reauth)', () => {
    const now = new Date('2026-12-21T12:00:00Z')
    expect(classifyMetaTokenHealth({ isValid: true, expiresAt: null, now }).status).toBe('connected')
    expect(classifyMetaTokenHealth({ isValid: true, expiresAt: '2027-02-01T12:00:00Z', now }).status).toBe('connected')
    expect(classifyMetaTokenHealth({ isValid: true, expiresAt: '2026-12-30T12:00:00Z', now }).status).toBe('stale')
    expect(classifyMetaTokenHealth({ isValid: true, expiresAt: '2026-12-23T12:00:00Z', now }).status).toBe('needs_reauth')
    expect(classifyMetaTokenHealth({ isValid: false, expiresAt: '2027-02-01T12:00:00Z', now }).status).toBe('needs_reauth')
  })

  it('disconnects ads with status=needs_reauth and publishing with status=disabled while removing secrets', async () => {
    const executed: string[] = []
    const pool = mockPool(async (sql: string) => {
      executed.push(sql)
      if (sql.startsWith('SELECT id, token_reference')) {
        return { rows: [{ id: 'conn-1', token_reference: 'meta_ads:ads:ad_provider_connections:conn-1:access_token' }] }
      }
      return { rows: [] }
    })

    await disconnectMetaMarketingConnection(pool, {
      organizationId: '11111111-1111-1111-1111-111111111111',
      kind: 'ads',
      connectionId: 'conn-1',
    })
    expect(executed.some(sql => sql.includes('DELETE FROM public.provider_integration_secrets'))).toBe(true)
    expect(executed.some(sql => sql.includes("UPDATE public.ad_provider_connections") && sql.includes("status = 'needs_reauth'"))).toBe(true)

    executed.length = 0
    await disconnectMetaMarketingConnection(pool, {
      organizationId: '11111111-1111-1111-1111-111111111111',
      kind: 'publishing',
      connectionId: 'conn-1',
    })
    expect(executed.some(sql => sql.includes("UPDATE public.publishing_connections") && sql.includes("status = 'disabled'"))).toBe(true)
  })
})
