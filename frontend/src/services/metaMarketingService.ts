import { apiRequest } from '@/lib/apiClient'

export type MetaMarketingOAuthBundle = 'organic' | 'ads' | 'full'

export interface MetaMarketingPublicConfig {
  enabled: boolean
  configured: boolean
  loginConfigConfigured: boolean
  graphVersion: string
}

export interface MetaAdPixelAsset {
  id: string
  name: string
  lastFiredTime?: string | null
}

export interface MetaDiscoveredAdAccount {
  externalId: string
  name: string
  currency: string
  timeZone: string | null
  status: string | null
  businessId: string | null
  pixels: MetaAdPixelAsset[]
}

export interface MetaDiscoveredInstagramAccount {
  externalId: string
  parentPageId: string
  username: string | null
  name: string
  avatarUrl: string | null
  followersCount: number | null
}

export interface MetaDiscoveredPage {
  externalId: string
  name: string
  category: string | null
  avatarUrl: string | null
  tasks: string[]
  instagramBusinessAccount: MetaDiscoveredInstagramAccount | null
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

export interface MetaMarketingAdConnection {
  id: string
  kind: 'ads'
  provider: string
  name: string
  status: 'connected' | 'stale' | 'needs_reauth' | 'failed'
  externalAccountId: string | null
  scopes: string[]
  tokenKind: 'user_long_lived' | 'system_user'
  tokenExpiresAt: string | null
  reauthRequiredAt: string | null
  lastHealthCheckAt: string | null
  defaultPageId: string | null
  defaultInstagramActorId: string | null
  defaultPixelId: string | null
  assetMetadata: Record<string, unknown>
  protectedError: string | null
  updatedAt: string | null
}

export interface MetaMarketingPublishingConnection {
  id: string
  kind: 'publishing'
  provider: 'meta_facebook' | 'meta_instagram'
  name: string
  status: 'needs_setup' | 'connected' | 'stale' | 'needs_reauth' | 'failed' | 'disabled'
  username: string | null
  externalAssetId: string | null
  externalAssetName: string | null
  parentAssetId: string | null
  avatarUrl: string | null
  scopes: string[]
  tokenExpiresAt: string | null
  reauthRequiredAt: string | null
  lastVerifiedAt: string | null
  lastHealthCheckAt: string | null
  publicConfig: Record<string, unknown>
  protectedError: string | null
  updatedAt: string | null
}

export interface MetaMarketingConnectionsResponse {
  adConnections: MetaMarketingAdConnection[]
  publishingConnections: MetaMarketingPublishingConnection[]
}

export interface MetaConnectionHealthResult {
  connectionId: string
  kind: 'ads' | 'publishing'
  status: 'connected' | 'stale' | 'needs_reauth'
  isValid: boolean
  expiresAt: string | null
  scopes: string[]
  daysRemaining: number | null
  errorMessage?: string | null
}

export const META_MARKETING_DISCOVERY_STORAGE_KEY = 'yux_meta_marketing_discovery_v1'

export const metaMarketingService = {
  getConfig() {
    return apiRequest<MetaMarketingPublicConfig>('/meta-marketing/config')
  },

  startOAuth(input: { contractId: string; bundle: MetaMarketingOAuthBundle; returnPath?: string }) {
    return apiRequest<{
      sessionId: string
      authorizeUrl: string
      state: string
      bundle: MetaMarketingOAuthBundle
      expiresAt: string
      usesLoginConfig: boolean
      graphVersion: string
    }>('/meta-marketing/oauth/start', {
      method: 'POST',
      body: input,
    })
  },

  completeOAuth(input: { state: string; code: string; contractId?: string }) {
    return apiRequest<MetaOAuthDiscoveryResult>('/meta-marketing/oauth/callback', {
      method: 'POST',
      body: input,
    })
  },

  bindAssets(input: {
    contractId: string
    sessionId: string
    adAccounts?: Array<{
      externalAccountId: string
      defaultPageId?: string | null
      defaultInstagramActorId?: string | null
      defaultPixelId?: string | null
    }>
    facebookPageIds?: string[]
    instagramAccountIds?: string[]
  }) {
    return apiRequest<{
      boundAds: Array<{ connectionId: string; adAccountId: string; externalAccountId: string; name: string }>
      boundPublishing: Array<{ connectionId: string; provider: 'meta_facebook' | 'meta_instagram'; externalAssetId: string; name: string }>
    }>('/meta-marketing/connections/bind', {
      method: 'POST',
      body: input,
    })
  },

  listConnections(contractId: string) {
    const query = new URLSearchParams({ contractId })
    return apiRequest<MetaMarketingConnectionsResponse>(`/meta-marketing/connections?${query.toString()}`)
  },

  checkHealth(kind: 'ads' | 'publishing', connectionId: string) {
    return apiRequest<MetaConnectionHealthResult>(`/meta-marketing/connections/${kind}/${connectionId}/health`, {
      method: 'POST',
    })
  },

  disconnect(kind: 'ads' | 'publishing', connectionId: string) {
    return apiRequest<{ connectionId: string; kind: 'ads' | 'publishing'; disconnected: boolean }>(
      `/meta-marketing/connections/${kind}/${connectionId}`,
      { method: 'DELETE' },
    )
  },
}
