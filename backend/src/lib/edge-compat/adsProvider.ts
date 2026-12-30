export type AdsProviderKey = 'meta' | 'google'
export type AdsProviderConnectionStatus = 'connected' | 'stale' | 'needs_reauth' | 'failed'
export type AdsProviderMutationAction = 'create_campaign' | 'activate_campaign' | 'update_budget' | 'pause_campaign' | 'sync_metrics'
export type AdsProviderMutationStatus = 'pending' | 'running' | 'succeeded' | 'failed'
export type MetaInsightsLevel = 'account' | 'campaign' | 'adset' | 'ad'
export type MetaInsightsDatePreset = 'today' | 'last_7d' | 'last_30d'

export const DEFAULT_META_ADS_GRAPH_VERSION = 'v25.0'

export interface MetaTargetingSpec {
  geo_locations?: {
    countries?: string[]
    regions?: Array<{ key: string }>
    cities?: Array<{ key: string; radius?: number; distance_unit?: 'kilometer' | 'mile' }>
  }
  age_min?: number
  age_max?: number
  genders?: Array<1 | 2>
  flexible_spec?: Array<Record<string, unknown>>
  custom_audiences?: Array<{ id: string }>
  targeting_automation?: { advantage_audience?: 0 | 1 }
}

export interface MetaPromotedObject {
  page_id?: string
  pixel_id?: string
  custom_event_type?: string
  whatsapp_phone_number?: string
}

export interface MetaRemoteCampaignSummary {
  externalCampaignId: string
  name: string
  objective: 'lead_generation' | 'traffic' | 'conversions' | 'awareness'
  rawObjective: string
  status: string
  effectiveStatus: string
  dailyBudgetBrl: number | null
  lifetimeBudgetBrl: number | null
  updatedTime: string | null
}

export interface MetaInsightsBreakdownRow {
  externalObjectId: string
  objectName: string | null
  level: MetaInsightsLevel
  dateStart: string
  dateStop: string
  spend: number
  impressions: number
  clicks: number
  leads: number
  whatsappConversations: number
  purchases: number
  ctr: number
  cpc: number
  cpm: number
  frequency: number
  purchaseRoas: number
  raw: Record<string, unknown>
}

export interface ProviderMutationIdempotencyInput {
  provider: AdsProviderKey
  localMutationId: string
  action: AdsProviderMutationAction
}

export interface ProviderMutationResponseInput extends ProviderMutationIdempotencyInput {
  ok: boolean
  externalCampaignId?: string
  externalAdSetId?: string
  externalAdId?: string
  raw?: Record<string, unknown>
  error?: unknown
}

export interface NormalizedProviderMutationResponse {
  provider: AdsProviderKey
  action: AdsProviderMutationAction
  idempotencyKey: string
  status: AdsProviderMutationStatus
  externalCampaignId?: string
  externalAdSetId?: string
  externalAdId?: string
  payload: Record<string, unknown>
  protectedError?: string
}

export interface ProviderHttpRequest {
  step: string
  method: 'GET' | 'POST'
  url: string
  headers?: Record<string, string>
  body?: Record<string, unknown>
  bodyMode?: 'form' | 'json'
}

const providers = new Set<AdsProviderKey>(['meta', 'google'])
const actions = new Set<AdsProviderMutationAction>(['create_campaign', 'activate_campaign', 'update_budget', 'pause_campaign', 'sync_metrics'])
const redactedValue = '[redacted]'

function assertProvider(provider: string): AdsProviderKey {
  if (!providers.has(provider as AdsProviderKey)) throw new Error(`Unsupported ads provider: ${provider}`)
  return provider as AdsProviderKey
}

function assertAction(action: string): AdsProviderMutationAction {
  if (!actions.has(action as AdsProviderMutationAction)) throw new Error(`Unsupported provider mutation action: ${action}`)
  return action as AdsProviderMutationAction
}

function stringValue(value: unknown, label: string) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} is required`)
  return value.trim()
}

function optionalString(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function numberValue(value: unknown, label: string) {
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number)) throw new Error(`${label} is required`)
  return number
}

function recordValue(value: unknown, label: string) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} is required`)
  return value as Record<string, unknown>
}

function compactBody(body: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(body).filter(([, value]) => value !== undefined && value !== null && value !== ''))
}

function envValue(name: string) {
  return process.env[name]
}

function shouldRedactKey(key: string) {
  const normalized = key.toLowerCase()
  return normalized.includes('token')
    || normalized.includes('secret')
    || normalized.includes('password')
    || normalized.includes('credential')
    || normalized.includes('authorization')
}

export function sanitizeProviderMetadata(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeProviderMetadata)
  if (!value || typeof value !== 'object') return value

  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
    key,
    shouldRedactKey(key) ? redactedValue : sanitizeProviderMetadata(entry),
  ]))
}

export function sanitizeProviderError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error || 'Unknown provider error')
  return message
    .replace(/Bearer\s+[A-Za-z0-9._~-]+/gi, 'Bearer [redacted]')
    .replace(/\b(access_token|refresh_token|token|secret|password|credential|authorization)\s+[^,\s]+/gi, '$1 [redacted]')
    .replace(/\b[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\b/g, '[redacted.jwt]')
    .replace(/\babc[0-9A-Za-z_-]+\b/g, '[redacted]')
}

export function buildProviderMutationIdempotencyKey(input: ProviderMutationIdempotencyInput) {
  const provider = assertProvider(stringValue(input.provider, 'provider'))
  const action = assertAction(stringValue(input.action, 'action'))
  const localMutationId = stringValue(input.localMutationId, 'localMutationId')
  return `${provider}:${action}:${localMutationId}`
}

export function buildProviderMutationResponse(input: ProviderMutationResponseInput): NormalizedProviderMutationResponse {
  const provider = assertProvider(input.provider)
  const action = assertAction(input.action)
  const payload = sanitizeProviderMetadata(input.raw || {}) as Record<string, unknown>

  return {
    provider,
    action,
    idempotencyKey: buildProviderMutationIdempotencyKey(input),
    status: input.ok ? 'succeeded' : 'failed',
    externalCampaignId: input.externalCampaignId,
    externalAdSetId: input.externalAdSetId,
    externalAdId: input.externalAdId,
    payload,
    protectedError: input.ok ? undefined : sanitizeProviderError(input.error),
  }
}

export function rejectNeedsReauthConnection(connection: { status?: string }) {
  return connection.status === 'needs_reauth'
}

export function buildMetaCampaignRequests(input: {
  graphVersion: string
  graphBaseUrl?: string
  intentId?: string
  accessToken: string
  adAccountId: string
  campaign: {
    name: string
    objective: 'lead_generation' | 'traffic' | 'conversions' | 'awareness'
    dailyBudget: number
    landingPageUrl: string
    headline: string
    body: string
    pageId?: string
    instagramActorId?: string
    specialAdCategories?: string[]
    targeting?: MetaTargetingSpec
    promotedObject?: MetaPromotedObject
    imageHash?: string
    videoId?: string
    ctaType?: string
    utmTags?: string
    advantagePlusCreative?: boolean
    startTime?: string
    endTime?: string
  }
}): ProviderHttpRequest[] {
  const graphBaseUrl = optionalString(input.graphBaseUrl) || 'https://graph.facebook.com'
  const baseUrl = `${graphBaseUrl.replace(/\/$/, '')}/${stringValue(input.graphVersion, 'graphVersion')}/${stringValue(input.adAccountId, 'adAccountId')}`
  const headers = providerIntentHeaders(input.intentId)
  const objectiveMap = {
    lead_generation: 'OUTCOME_LEADS',
    traffic: 'OUTCOME_TRAFFIC',
    conversions: 'OUTCOME_SALES',
    awareness: 'OUTCOME_AWARENESS',
  } as const
  const optimizationGoalMap = {
    lead_generation: 'LEAD_GENERATION',
    traffic: 'LINK_CLICKS',
    conversions: 'OFFSITE_CONVERSIONS',
    awareness: 'REACH',
  } as const
  const optimizationGoal = optimizationGoalMap[input.campaign.objective]
  const defaultTargeting: MetaTargetingSpec = input.campaign.targeting && Object.keys(input.campaign.targeting).length > 0
    ? input.campaign.targeting
    : {
        geo_locations: { countries: ['BR'] },
        age_min: 18,
        age_max: 65,
        targeting_automation: { advantage_audience: 1 },
      }

  const linkData: Record<string, unknown> = {
    link: stringValue(input.campaign.landingPageUrl, 'campaign.landingPageUrl'),
    message: stringValue(input.campaign.body, 'campaign.body'),
    name: stringValue(input.campaign.headline, 'campaign.headline'),
    ...(input.campaign.imageHash ? { image_hash: input.campaign.imageHash } : {}),
    ...(input.campaign.ctaType
      ? { call_to_action: { type: input.campaign.ctaType, value: { link: stringValue(input.campaign.landingPageUrl, 'campaign.landingPageUrl') } } }
      : {}),
  }

  const objectStorySpec: Record<string, unknown> = {
    page_id: optionalString(input.campaign.pageId),
    ...(optionalString(input.campaign.instagramActorId) ? { instagram_user_id: optionalString(input.campaign.instagramActorId) } : {}),
    ...(input.campaign.videoId
      ? {
          video_data: {
            video_id: input.campaign.videoId,
            title: stringValue(input.campaign.headline, 'campaign.headline'),
            message: stringValue(input.campaign.body, 'campaign.body'),
            call_to_action: {
              type: input.campaign.ctaType || 'LEARN_MORE',
              value: { link: stringValue(input.campaign.landingPageUrl, 'campaign.landingPageUrl') },
            },
          },
        }
      : { link_data: linkData }),
  }

  const degreesOfFreedomSpec = input.campaign.advantagePlusCreative
    ? JSON.stringify({
        creative_features_spec: {
          standard_enhancements: { enroll_status: 'OPT_IN' },
        },
      })
    : undefined

  return [
    {
      step: 'campaign',
      method: 'POST',
      url: `${baseUrl}/campaigns`,
      headers,
      bodyMode: 'form',
      body: {
        name: stringValue(input.campaign.name, 'campaign.name'),
        objective: objectiveMap[input.campaign.objective],
        status: 'PAUSED',
        special_ad_categories: JSON.stringify(input.campaign.specialAdCategories ?? []),
        access_token: stringValue(input.accessToken, 'accessToken'),
      },
    },
    {
      step: 'adset',
      method: 'POST',
      url: `${baseUrl}/adsets`,
      headers,
      bodyMode: 'form',
      body: compactBody({
        name: `${stringValue(input.campaign.name, 'campaign.name')} - Ad Set`,
        daily_budget: Math.round(numberValue(input.campaign.dailyBudget, 'campaign.dailyBudget') * 100),
        billing_event: 'IMPRESSIONS',
        optimization_goal: optimizationGoal,
        targeting: JSON.stringify(defaultTargeting),
        promoted_object: input.campaign.promotedObject && Object.keys(input.campaign.promotedObject).length > 0
          ? JSON.stringify(input.campaign.promotedObject)
          : undefined,
        start_time: optionalString(input.campaign.startTime),
        end_time: optionalString(input.campaign.endTime),
        status: 'PAUSED',
        access_token: stringValue(input.accessToken, 'accessToken'),
      }),
    },
    {
      step: 'creative',
      method: 'POST',
      url: `${baseUrl}/adcreatives`,
      headers,
      bodyMode: 'form',
      body: compactBody({
        name: `${stringValue(input.campaign.name, 'campaign.name')} - Creative`,
        object_story_spec: JSON.stringify(objectStorySpec),
        url_tags: optionalString(input.campaign.utmTags),
        degrees_of_freedom_spec: degreesOfFreedomSpec,
        access_token: stringValue(input.accessToken, 'accessToken'),
      }),
    },
    {
      step: 'ad',
      method: 'POST',
      url: `${baseUrl}/ads`,
      headers,
      bodyMode: 'form',
      body: {
        name: `${stringValue(input.campaign.name, 'campaign.name')} - Ad`,
        status: 'PAUSED',
        access_token: stringValue(input.accessToken, 'accessToken'),
      },
    },
  ]
}

export function buildGoogleAdsCampaignMutateOperations(input: {
  customerId: string
  campaign: {
    name: string
    objective: 'lead_generation' | 'traffic' | 'conversions' | 'awareness'
    dailyBudgetMicros: number
    landingPageUrl: string
    headline: string
    body: string
  }
}) {
  const customerId = stringValue(input.customerId, 'customerId')
  const campaignName = stringValue(input.campaign.name, 'campaign.name')
  const budgetResource = `customers/${customerId}/campaignBudgets/-1`
  const campaignResource = `customers/${customerId}/campaigns/-2`
  const adGroupResource = `customers/${customerId}/adGroups/-3`

  return [
    {
      campaignBudgetOperation: {
        create: {
          resourceName: budgetResource,
          name: `${campaignName} Budget`,
          amountMicros: Math.round(numberValue(input.campaign.dailyBudgetMicros, 'campaign.dailyBudgetMicros')),
          deliveryMethod: 'STANDARD',
        },
      },
    },
    {
      campaignOperation: {
        create: {
          resourceName: campaignResource,
          name: campaignName,
          status: 'PAUSED',
          advertisingChannelType: 'SEARCH',
          campaignBudget: budgetResource,
          manualCpc: {},
        },
      },
    },
    {
      adGroupOperation: {
        create: {
          resourceName: adGroupResource,
          campaign: campaignResource,
          name: `${campaignName} Ad Group`,
          status: 'PAUSED',
        },
      },
    },
    {
      adGroupAdOperation: {
        create: {
          adGroup: adGroupResource,
          status: 'PAUSED',
          ad: {
            finalUrls: [stringValue(input.campaign.landingPageUrl, 'campaign.landingPageUrl')],
            responsiveSearchAd: {
              headlines: [{ text: stringValue(input.campaign.headline, 'campaign.headline') }],
              descriptions: [{ text: stringValue(input.campaign.body, 'campaign.body') }],
            },
          },
        },
      },
    },
  ]
}

export async function executeProviderAdapter(input: {
  provider: AdsProviderKey
  action: AdsProviderMutationAction
  localMutationId: string
  requestPayload?: Record<string, unknown>
  fetcher?: typeof fetch
}) {
  const provider = assertProvider(input.provider)
  const action = assertAction(input.action)
  const requestPayload = input.requestPayload || {}

  try {
    if (provider === 'meta') return await executeMetaAdapter({ ...input, action, requestPayload })
    return await executeGoogleAdapter({ ...input, action, requestPayload })
  } catch (error) {
    return buildProviderMutationResponse({
      provider,
      action,
      localMutationId: input.localMutationId,
      ok: false,
      raw: { provider, action },
      error,
    })
  }
}

async function executeMetaAdapter(input: {
  provider: AdsProviderKey
  action: AdsProviderMutationAction
  localMutationId: string
  requestPayload: Record<string, unknown>
  fetcher?: typeof fetch
}) {
  const accessToken = stringValue(input.requestPayload.accessToken, 'accessToken')
  const graphVersion = optionalString(input.requestPayload.graphVersion) || envValue('META_GRAPH_VERSION') || DEFAULT_META_ADS_GRAPH_VERSION
  const graphBaseUrl = optionalString(input.requestPayload.graphBaseUrl) || 'https://graph.facebook.com'
  const intentHeaders = providerIntentHeaders(input.requestPayload.intentId || input.localMutationId)
  const adAccountId = normalizeMetaAdAccountId(stringValue(input.requestPayload.adAccountId || input.requestPayload.providerAccountId || input.requestPayload.externalAccountId, 'adAccountId'))
  const fetcher = input.fetcher || fetch

  if (input.action === 'create_campaign') {
    const campaign = normalizeCampaignPayload(input.requestPayload.campaign || input.requestPayload)
    if (!campaign.imageHash && campaign.imageUrl) {
      const uploaded = await uploadMetaAdImage({
        adAccountId,
        accessToken,
        imageUrl: campaign.imageUrl,
        graphVersion,
        graphBaseUrl,
        fetcher,
      })
      campaign.imageHash = uploaded.imageHash
    }
    if (!campaign.videoId && campaign.videoUrl) {
      const uploaded = await uploadMetaAdVideo({
        adAccountId,
        accessToken,
        videoUrl: campaign.videoUrl,
        graphVersion,
        graphBaseUrl,
        fetcher,
      })
      campaign.videoId = uploaded.videoId
    }
    const requests = buildMetaCampaignRequests({
      graphVersion,
      graphBaseUrl,
      intentId: optionalString(input.requestPayload.intentId || input.localMutationId),
      accessToken,
      adAccountId,
      campaign,
    })
    const campaignPayload = await sendProviderRequest(requests[0], fetcher)
    const campaignId = stringValue(campaignPayload.id, 'meta campaign id')
    const adsetPayload = await sendProviderRequest({
      ...requests[1],
      body: { ...(requests[1].body || {}), campaign_id: campaignId },
    }, fetcher)
    const adSetId = stringValue(adsetPayload.id, 'meta ad set id')
    const creativePayload = await sendProviderRequest(requests[2], fetcher)
    const creativeId = stringValue(creativePayload.id, 'meta creative id')
    const adPayload = await sendProviderRequest({
      ...requests[3],
      body: { ...(requests[3].body || {}), adset_id: adSetId, creative: JSON.stringify({ creative_id: creativeId }) },
    }, fetcher)

    return buildProviderMutationResponse({
      provider: 'meta',
      action: input.action,
      localMutationId: input.localMutationId,
      ok: true,
      externalCampaignId: campaignId,
      externalAdSetId: adSetId,
      externalAdId: optionalString(adPayload.id),
      raw: { campaign: campaignPayload, adset: adsetPayload, creative: creativePayload, ad: adPayload },
    })
  }

  if (input.action === 'update_budget') {
    const adSetId = stringValue(input.requestPayload.adSetId || input.requestPayload.externalAdSetId, 'adSetId')
    const dailyBudget = numberValue(input.requestPayload.dailyBudget || input.requestPayload.nextDaily, 'dailyBudget')
    const payload = await sendProviderRequest({
      step: 'update_budget',
      method: 'POST',
      url: `${graphBaseUrl.replace(/\/$/, '')}/${graphVersion}/${adSetId}`,
      headers: intentHeaders,
      bodyMode: 'form',
      body: { daily_budget: Math.round(dailyBudget * 100), access_token: accessToken },
    }, fetcher)
    return buildProviderMutationResponse({ provider: 'meta', action: input.action, localMutationId: input.localMutationId, ok: true, raw: payload })
  }

  if (input.action === 'pause_campaign' || input.action === 'activate_campaign') {
    const campaignId = stringValue(input.requestPayload.campaignId || input.requestPayload.externalCampaignId || input.requestPayload.externalId, 'campaignId')
    const payload = await sendProviderRequest({
      step: input.action,
      method: 'POST',
      url: `${graphBaseUrl.replace(/\/$/, '')}/${graphVersion}/${campaignId}`,
      headers: intentHeaders,
      bodyMode: 'form',
      body: { status: input.action === 'activate_campaign' ? 'ACTIVE' : 'PAUSED', access_token: accessToken },
    }, fetcher)
    return buildProviderMutationResponse({ provider: 'meta', action: input.action, localMutationId: input.localMutationId, ok: true, externalCampaignId: campaignId, raw: payload })
  }

  const campaignId = stringValue(input.requestPayload.campaignId || input.requestPayload.externalCampaignId || input.requestPayload.externalId, 'campaignId')
  const url = new URL(`${graphBaseUrl.replace(/\/$/, '')}/${graphVersion}/${campaignId}/insights`)
  url.searchParams.set('fields', 'spend,impressions,clicks,actions')
  url.searchParams.set('access_token', accessToken)
  const payload = await sendProviderRequest({ step: 'sync_metrics', method: 'GET', url: url.toString(), headers: intentHeaders }, fetcher)
  return buildProviderMutationResponse({ provider: 'meta', action: input.action, localMutationId: input.localMutationId, ok: true, externalCampaignId: campaignId, raw: normalizeMetaMetrics(payload) })
}

async function executeGoogleAdapter(input: {
  provider: AdsProviderKey
  action: AdsProviderMutationAction
  localMutationId: string
  requestPayload: Record<string, unknown>
  fetcher?: typeof fetch
}) {
  const accessToken = stringValue(input.requestPayload.accessToken, 'accessToken')
  const customerId = normalizeGoogleCustomerId(stringValue(input.requestPayload.customerId || input.requestPayload.providerCustomerId || input.requestPayload.providerAccountId, 'customerId'))
  const developerToken = stringValue(input.requestPayload.developerToken || envValue('GOOGLE_ADS_DEVELOPER_TOKEN'), 'GOOGLE_ADS_DEVELOPER_TOKEN')
  const apiVersion = optionalString(input.requestPayload.apiVersion) || envValue('GOOGLE_ADS_API_VERSION') || 'v22'
  const fetcher = input.fetcher || fetch
  const intentHeaders = providerIntentHeaders(input.requestPayload.intentId || input.localMutationId)

  if (input.action === 'create_campaign') {
    const campaign = normalizeCampaignPayload(input.requestPayload.campaign || input.requestPayload)
    const payload = await sendProviderRequest({
      step: 'create_campaign',
      method: 'POST',
      url: `https://googleads.googleapis.com/${apiVersion}/customers/${customerId}/googleAds:mutate`,
      headers: { ...googleAdsHeaders(accessToken, developerToken, optionalString(input.requestPayload.loginCustomerId)), ...intentHeaders },
      bodyMode: 'json',
      body: {
        mutateOperations: buildGoogleAdsCampaignMutateOperations({
          customerId,
          campaign: {
            ...campaign,
            dailyBudgetMicros: Math.round(numberValue(campaign.dailyBudgetMicros || campaign.dailyBudget * 1_000_000, 'dailyBudgetMicros')),
          },
        }),
        partialFailure: false,
        validateOnly: false,
      },
    }, fetcher)

    return buildProviderMutationResponse({
      provider: 'google',
      action: input.action,
      localMutationId: input.localMutationId,
      ok: true,
      externalCampaignId: extractGoogleResourceId(payload, 'campaigns'),
      raw: payload,
    })
  }

  if (input.action === 'update_budget') {
    const budgetResourceName = stringValue(input.requestPayload.budgetResourceName || input.requestPayload.campaignBudgetResourceName, 'budgetResourceName')
    const amountMicros = Math.round(numberValue(input.requestPayload.amountMicros || numberValue(input.requestPayload.nextDaily, 'nextDaily') * 1_000_000, 'amountMicros'))
    const payload = await sendProviderRequest({
      step: 'update_budget',
      method: 'POST',
      url: `https://googleads.googleapis.com/${apiVersion}/customers/${customerId}/googleAds:mutate`,
      headers: { ...googleAdsHeaders(accessToken, developerToken, optionalString(input.requestPayload.loginCustomerId)), ...intentHeaders },
      bodyMode: 'json',
      body: {
        mutateOperations: [{
          campaignBudgetOperation: {
            update: { resourceName: budgetResourceName, amountMicros },
            updateMask: 'amount_micros',
          },
        }],
      },
    }, fetcher)
    return buildProviderMutationResponse({ provider: 'google', action: input.action, localMutationId: input.localMutationId, ok: true, raw: payload })
  }

  if (input.action === 'pause_campaign' || input.action === 'activate_campaign') {
    const campaignResourceName = stringValue(input.requestPayload.campaignResourceName || input.requestPayload.externalCampaignId, 'campaignResourceName')
    const payload = await sendProviderRequest({
      step: input.action,
      method: 'POST',
      url: `https://googleads.googleapis.com/${apiVersion}/customers/${customerId}/googleAds:mutate`,
      headers: { ...googleAdsHeaders(accessToken, developerToken, optionalString(input.requestPayload.loginCustomerId)), ...intentHeaders },
      bodyMode: 'json',
      body: {
        mutateOperations: [{
          campaignOperation: {
            update: { resourceName: campaignResourceName, status: input.action === 'activate_campaign' ? 'ENABLED' : 'PAUSED' },
            updateMask: 'status',
          },
        }],
      },
    }, fetcher)
    return buildProviderMutationResponse({ provider: 'google', action: input.action, localMutationId: input.localMutationId, ok: true, externalCampaignId: campaignResourceName, raw: payload })
  }

  const campaignResourceName = stringValue(input.requestPayload.campaignResourceName || input.requestPayload.externalCampaignId, 'campaignResourceName')
  const payload = await sendProviderRequest({
    step: 'sync_metrics',
    method: 'POST',
    url: `https://googleads.googleapis.com/${apiVersion}/customers/${customerId}/googleAds:searchStream`,
    headers: { ...googleAdsHeaders(accessToken, developerToken, optionalString(input.requestPayload.loginCustomerId)), ...intentHeaders },
    bodyMode: 'json',
    body: {
      query: `SELECT campaign.id, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions FROM campaign WHERE campaign.resource_name = '${campaignResourceName}'`,
    },
  }, fetcher)
  return buildProviderMutationResponse({ provider: 'google', action: input.action, localMutationId: input.localMutationId, ok: true, externalCampaignId: campaignResourceName, raw: normalizeGoogleMetrics(payload) })
}

async function sendProviderRequest(request: ProviderHttpRequest, fetcher: typeof fetch) {
  const response = await fetcher(request.url, {
    method: request.method,
    headers: request.method === 'GET'
      ? request.headers
      : request.bodyMode === 'form'
        ? { ...(request.headers || {}), 'Content-Type': 'application/x-www-form-urlencoded' }
        : { ...(request.headers || {}), 'Content-Type': 'application/json' },
    body: request.method === 'GET'
      ? undefined
      : request.bodyMode === 'form'
        ? new URLSearchParams(Object.fromEntries(Object.entries(compactBody(request.body || {})).map(([key, value]) => [key, String(value)])))
        : JSON.stringify(compactBody(request.body || {})),
  })
  const text = await response.text()
  let payload: unknown = text
  try {
    payload = text ? JSON.parse(text) : {}
  } catch {
    payload = { text }
  }
  if (!response.ok) {
    throw new Error(`provider_${request.step}_http_${response.status}:${JSON.stringify(sanitizeProviderMetadata(payload)).slice(0, 240)}`)
  }
  return payload as any
}

function normalizeCampaignPayload(value: unknown) {
  const campaign = recordValue(value, 'campaign')
  return {
    name: stringValue(campaign.name, 'campaign.name'),
    objective: (optionalString(campaign.objective) || 'lead_generation') as 'lead_generation' | 'traffic' | 'conversions' | 'awareness',
    dailyBudget: numberValue(campaign.dailyBudget || campaign.daily_budget || campaign.budget, 'campaign.dailyBudget'),
    dailyBudgetMicros: campaign.dailyBudgetMicros || campaign.daily_budget_micros,
    landingPageUrl: stringValue(campaign.landingPageUrl || campaign.landing_page_url || campaign.finalUrl || campaign.final_url, 'campaign.landingPageUrl'),
    headline: stringValue(campaign.headline || campaign.title || campaign.name, 'campaign.headline'),
    body: stringValue(campaign.body || campaign.description || campaign.copy, 'campaign.body'),
    pageId: optionalString(campaign.pageId || campaign.page_id),
    instagramActorId: optionalString(campaign.instagramActorId || campaign.instagram_actor_id),
    specialAdCategories: Array.isArray(campaign.specialAdCategories) ? campaign.specialAdCategories.map(String) : undefined,
    targeting: campaign.targeting && typeof campaign.targeting === 'object' ? (campaign.targeting as MetaTargetingSpec) : undefined,
    promotedObject: campaign.promotedObject && typeof campaign.promotedObject === 'object'
      ? (campaign.promotedObject as MetaPromotedObject)
      : undefined,
    imageHash: optionalString(campaign.imageHash || campaign.meta_image_hash),
    imageUrl: optionalString(campaign.imageUrl || campaign.media_url),
    videoId: optionalString(campaign.videoId || campaign.meta_video_id),
    videoUrl: optionalString(campaign.videoUrl),
    ctaType: optionalString(campaign.ctaType),
    utmTags: optionalString(campaign.utmTags),
    advantagePlusCreative: Boolean(campaign.advantagePlusCreative || campaign.advantage_plus_creative),
    startTime: optionalString(campaign.startTime || campaign.starts_at),
    endTime: optionalString(campaign.endTime || campaign.ends_at),
  }
}

function normalizeMetaAdAccountId(value: string) {
  return value.startsWith('act_') ? value : `act_${value}`
}

function normalizeGoogleCustomerId(value: string) {
  return value.replace(/^customers\//, '').replaceAll('-', '')
}

function googleAdsHeaders(accessToken: string, developerToken: string, loginCustomerId?: string) {
  return {
    Authorization: `Bearer ${accessToken}`,
    'developer-token': developerToken,
    ...(loginCustomerId ? { 'login-customer-id': loginCustomerId } : {}),
  }
}

function providerIntentHeaders(value: unknown): Record<string, string> {
  const intentId = optionalString(value)
  return intentId ? { 'X-YUX-Intent-ID': intentId } : {}
}

function extractGoogleResourceId(payload: Record<string, unknown>, resourceKind: string) {
  const mutateOperationResponses = Array.isArray(payload.mutateOperationResponses) ? payload.mutateOperationResponses : []
  const hit = mutateOperationResponses
    .map(recordValueOrEmpty)
    .map(response => Object.values(response).find(value => optionalString(recordValueOrEmpty(value).resourceName)))
    .map(recordValueOrEmpty)
    .find(value => String(value.resourceName || '').includes(`/${resourceKind}/`))
  return optionalString(hit?.resourceName)
}

function recordValueOrEmpty(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function normalizeMetaMetrics(payload: unknown): Record<string, unknown> {
  const root = recordValueOrEmpty(payload)
  const first = Array.isArray(root.data) ? recordValueOrEmpty(root.data[0]) : root
  const actions = Array.isArray(first.actions) ? first.actions.map(recordValueOrEmpty) : []
  const leads = actions
    .filter(action => String(action.action_type || '').includes('lead'))
    .reduce((sum, action) => sum + Number(action.value || 0), 0)
  return {
    spend: Number(first.spend || 0),
    impressions: Number(first.impressions || 0),
    clicks: Number(first.clicks || 0),
    leads,
    raw: sanitizeProviderMetadata(payload),
  }
}

function normalizeGoogleMetrics(payload: unknown): Record<string, unknown> {
  const batches = Array.isArray(payload) ? payload : [payload]
  const rows = batches.flatMap(batch => Array.isArray(recordValueOrEmpty(batch).results) ? recordValueOrEmpty(batch).results as unknown[] : [])
  const metrics = rows.map(recordValueOrEmpty).map(row => recordValueOrEmpty(row.metrics))
  return {
    spend: metrics.reduce((sum, metric) => sum + Number(metric.costMicros || 0), 0) / 1_000_000,
    impressions: metrics.reduce((sum, metric) => sum + Number(metric.impressions || 0), 0),
    clicks: metrics.reduce((sum, metric) => sum + Number(metric.clicks || 0), 0),
    leads: metrics.reduce((sum, metric) => sum + Number(metric.conversions || 0), 0),
    raw: sanitizeProviderMetadata(payload),
  }
}

export async function uploadMetaAdImage(input: {
  adAccountId: string
  accessToken: string
  imageUrl: string
  graphVersion?: string
  graphBaseUrl?: string
  fetcher?: typeof fetch
}): Promise<{ imageHash: string; raw: Record<string, unknown> }> {
  const graphVersion = optionalString(input.graphVersion) || envValue('META_GRAPH_VERSION') || DEFAULT_META_ADS_GRAPH_VERSION
  const graphBaseUrl = (optionalString(input.graphBaseUrl) || 'https://graph.facebook.com').replace(/\/$/, '')
  const actId = normalizeMetaAdAccountId(stringValue(input.adAccountId, 'adAccountId'))
  const payload = await sendProviderRequest({
    step: 'upload_adimage',
    method: 'POST',
    url: `${graphBaseUrl}/${graphVersion}/${actId}/adimages`,
    bodyMode: 'form',
    body: {
      url: stringValue(input.imageUrl, 'imageUrl'),
      access_token: stringValue(input.accessToken, 'accessToken'),
    },
  }, input.fetcher || fetch)

  const images = recordValueOrEmpty(payload.images)
  const firstImage = recordValueOrEmpty(Object.values(images)[0])
  const imageHash = stringValue(firstImage.hash || payload.hash, 'meta image hash')
  return { imageHash, raw: sanitizeProviderMetadata(payload) as Record<string, unknown> }
}

export async function uploadMetaAdVideo(input: {
  adAccountId: string
  accessToken: string
  videoUrl: string
  graphVersion?: string
  graphBaseUrl?: string
  fetcher?: typeof fetch
}): Promise<{ videoId: string; raw: Record<string, unknown> }> {
  const graphVersion = optionalString(input.graphVersion) || envValue('META_GRAPH_VERSION') || DEFAULT_META_ADS_GRAPH_VERSION
  const graphBaseUrl = (optionalString(input.graphBaseUrl) || 'https://graph.facebook.com').replace(/\/$/, '')
  const actId = normalizeMetaAdAccountId(stringValue(input.adAccountId, 'adAccountId'))
  const payload = await sendProviderRequest({
    step: 'upload_advideo',
    method: 'POST',
    url: `${graphBaseUrl}/${graphVersion}/${actId}/advideos`,
    bodyMode: 'form',
    body: {
      file_url: stringValue(input.videoUrl, 'videoUrl'),
      access_token: stringValue(input.accessToken, 'accessToken'),
    },
  }, input.fetcher || fetch)

  const videoId = stringValue(payload.id, 'meta video id')
  return { videoId, raw: sanitizeProviderMetadata(payload) as Record<string, unknown> }
}

function mapOdaxToLocalObjective(raw: string): 'lead_generation' | 'traffic' | 'conversions' | 'awareness' {
  const normalized = raw.toUpperCase()
  if (normalized.includes('TRAFFIC') || normalized.includes('LINK_CLICKS')) return 'traffic'
  if (normalized.includes('SALES') || normalized.includes('CONVERSION')) return 'conversions'
  if (normalized.includes('AWARENESS') || normalized.includes('REACH') || normalized.includes('BRAND')) return 'awareness'
  return 'lead_generation'
}

export async function fetchMetaAccountCampaigns(input: {
  adAccountId: string
  accessToken: string
  graphVersion?: string
  graphBaseUrl?: string
  fetcher?: typeof fetch
}): Promise<MetaRemoteCampaignSummary[]> {
  const graphVersion = optionalString(input.graphVersion) || envValue('META_GRAPH_VERSION') || DEFAULT_META_ADS_GRAPH_VERSION
  const graphBaseUrl = (optionalString(input.graphBaseUrl) || 'https://graph.facebook.com').replace(/\/$/, '')
  const actId = normalizeMetaAdAccountId(stringValue(input.adAccountId, 'adAccountId'))
  const url = new URL(`${graphBaseUrl}/${graphVersion}/${actId}/campaigns`)
  url.searchParams.set('fields', 'id,name,objective,status,effective_status,daily_budget,lifetime_budget,updated_time')
  url.searchParams.set('limit', '100')
  url.searchParams.set('access_token', stringValue(input.accessToken, 'accessToken'))

  const payload = await sendProviderRequest({ step: 'list_campaigns', method: 'GET', url: url.toString() }, input.fetcher || fetch)
  const items: Array<Record<string, unknown>> = Array.isArray(payload.data) ? payload.data.map(recordValueOrEmpty) : []
  return items
    .map((item: Record<string, unknown>): MetaRemoteCampaignSummary => {
      const rawObjective = optionalString(item.objective) || 'OUTCOME_LEADS'
      return {
        externalCampaignId: optionalString(item.id) || '',
        name: optionalString(item.name) || 'Campanha Meta',
        objective: mapOdaxToLocalObjective(rawObjective),
        rawObjective,
        status: optionalString(item.status) || 'PAUSED',
        effectiveStatus: optionalString(item.effective_status) || optionalString(item.status) || 'PAUSED',
        dailyBudgetBrl: item.daily_budget ? Number(item.daily_budget) / 100 : null,
        lifetimeBudgetBrl: item.lifetime_budget ? Number(item.lifetime_budget) / 100 : null,
        updatedTime: optionalString(item.updated_time) || null,
      }
    })
    .filter((item: MetaRemoteCampaignSummary) => Boolean(item.externalCampaignId))
}

export async function fetchMetaInsightsBreakdown(input: {
  objectId: string
  accessToken: string
  level: MetaInsightsLevel
  accountScoped?: boolean
  datePreset?: MetaInsightsDatePreset
  timeRange?: { since: string; until: string }
  graphVersion?: string
  graphBaseUrl?: string
  fetcher?: typeof fetch
}): Promise<MetaInsightsBreakdownRow[]> {
  const graphVersion = optionalString(input.graphVersion) || envValue('META_GRAPH_VERSION') || DEFAULT_META_ADS_GRAPH_VERSION
  const graphBaseUrl = (optionalString(input.graphBaseUrl) || 'https://graph.facebook.com').replace(/\/$/, '')
  const rawObjectId = stringValue(input.objectId, 'objectId')
  const objectId = (input.level === 'account' || input.accountScoped !== false)
    ? normalizeMetaAdAccountId(rawObjectId)
    : rawObjectId

  const url = new URL(`${graphBaseUrl}/${graphVersion}/${encodeURIComponent(objectId)}/insights`)
  url.searchParams.set('level', input.level)
  url.searchParams.set(
    'fields',
    'account_id,account_name,campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,spend,impressions,clicks,ctr,cpc,cpm,frequency,actions,cost_per_action_type,purchase_roas,date_start,date_stop',
  )
  if (input.timeRange) {
    url.searchParams.set('time_range', JSON.stringify(input.timeRange))
  } else {
    url.searchParams.set('date_preset', input.datePreset || 'last_7d')
  }
  url.searchParams.set('limit', '100')
  url.searchParams.set('access_token', stringValue(input.accessToken, 'accessToken'))

  const payload = await sendProviderRequest({ step: 'fetch_insights', method: 'GET', url: url.toString() }, input.fetcher || fetch)
  const items: Array<Record<string, unknown>> = Array.isArray(payload.data) ? payload.data.map(recordValueOrEmpty) : []

  return items.map((row: Record<string, unknown>): MetaInsightsBreakdownRow => {
    const actions: Array<Record<string, unknown>> = Array.isArray(row.actions) ? row.actions.map(recordValueOrEmpty) : []
    const roasList: Array<Record<string, unknown>> = Array.isArray(row.purchase_roas) ? row.purchase_roas.map(recordValueOrEmpty) : []
    const sumAction = (predicate: (type: string) => boolean) =>
      actions
        .filter((a: Record<string, unknown>) => predicate(String(a.action_type || '').toLowerCase()))
        .reduce<number>((sum: number, a: Record<string, unknown>) => sum + Number(a.value || 0), 0)

    const leads = sumAction(t => t === 'lead' || t.endsWith('.lead') || t.includes('lead_grouped'))
    const whatsappConversations = sumAction(t => t.includes('messaging_conversation_started'))
    const purchases = sumAction(t => t === 'purchase' || t.endsWith('.purchase'))
    const purchaseRoas = roasList.length > 0 ? Number(roasList[0]?.value || 0) : 0

    const idField = input.level === 'ad'
      ? optionalString(row.ad_id)
      : input.level === 'adset'
        ? optionalString(row.adset_id)
        : input.level === 'campaign'
          ? optionalString(row.campaign_id)
          : optionalString(row.account_id)
    const nameField = input.level === 'ad'
      ? optionalString(row.ad_name)
      : input.level === 'adset'
        ? optionalString(row.adset_name)
        : input.level === 'campaign'
          ? optionalString(row.campaign_name)
          : optionalString(row.account_name)

    return {
      externalObjectId: idField || objectId,
      objectName: nameField || null,
      level: input.level,
      dateStart: optionalString(row.date_start) || new Date().toISOString().slice(0, 10),
      dateStop: optionalString(row.date_stop) || new Date().toISOString().slice(0, 10),
      spend: Number(row.spend || 0),
      impressions: Number(row.impressions || 0),
      clicks: Number(row.clicks || 0),
      leads: leads + whatsappConversations,
      whatsappConversations,
      purchases,
      ctr: Number(row.ctr || 0),
      cpc: Number(row.cpc || 0),
      cpm: Number(row.cpm || 0),
      frequency: Number(row.frequency || 0),
      purchaseRoas,
      raw: sanitizeProviderMetadata(row) as Record<string, unknown>,
    }
  })
}

export async function updateMetaAdSetTargeting(input: {
  adSetId: string
  accessToken: string
  targeting: MetaTargetingSpec
  graphVersion?: string
  graphBaseUrl?: string
  fetcher?: typeof fetch
}) {
  const graphVersion = optionalString(input.graphVersion) || envValue('META_GRAPH_VERSION') || DEFAULT_META_ADS_GRAPH_VERSION
  const graphBaseUrl = (optionalString(input.graphBaseUrl) || 'https://graph.facebook.com').replace(/\/$/, '')
  return sendProviderRequest({
    step: 'update_adset_targeting',
    method: 'POST',
    url: `${graphBaseUrl}/${graphVersion}/${encodeURIComponent(stringValue(input.adSetId, 'adSetId'))}`,
    bodyMode: 'form',
    body: {
      targeting: JSON.stringify(input.targeting),
      access_token: stringValue(input.accessToken, 'accessToken'),
    },
  }, input.fetcher || fetch)
}

export async function setMetaAdStatus(input: {
  adId: string
  accessToken: string
  status: 'ACTIVE' | 'PAUSED'
  graphVersion?: string
  graphBaseUrl?: string
  fetcher?: typeof fetch
}) {
  const graphVersion = optionalString(input.graphVersion) || envValue('META_GRAPH_VERSION') || DEFAULT_META_ADS_GRAPH_VERSION
  const graphBaseUrl = (optionalString(input.graphBaseUrl) || 'https://graph.facebook.com').replace(/\/$/, '')
  return sendProviderRequest({
    step: 'set_ad_status',
    method: 'POST',
    url: `${graphBaseUrl}/${graphVersion}/${encodeURIComponent(stringValue(input.adId, 'adId'))}`,
    bodyMode: 'form',
    body: {
      status: input.status,
      access_token: stringValue(input.accessToken, 'accessToken'),
    },
  }, input.fetcher || fetch)
}

export interface MetaSplitTestCellInput {
  name: string
  treatmentPercentage: number
  adSetIds?: string[]
  campaignIds?: string[]
}

export async function createMetaSplitTest(input: {
  businessId: string
  name: string
  description?: string
  startTimeUnix: number
  endTimeUnix: number
  cells: MetaSplitTestCellInput[]
  accessToken: string
  graphVersion?: string
  graphBaseUrl?: string
  intentId?: string
  fetcher?: typeof fetch
}): Promise<{
  adStudyId: string
  cells: Array<{ name: string; treatment_percentage: number; adsets?: string[]; campaigns?: string[] }>
  raw: Record<string, unknown>
}> {
  const businessId = stringValue(input.businessId, 'businessId')
  const name = stringValue(input.name, 'name')
  const accessToken = stringValue(input.accessToken, 'accessToken')

  if (!Array.isArray(input.cells) || input.cells.length < 2 || input.cells.length > 5) {
    throw new Error('meta_split_test_requires_2_to_5_cells')
  }
  if (!Number.isFinite(input.startTimeUnix) || !Number.isFinite(input.endTimeUnix) || input.endTimeUnix - input.startTimeUnix < 86400) {
    throw new Error('meta_split_test_window_must_be_at_least_24h')
  }

  let totalPct = 0
  const seenEntities = new Set<string>()
  let entityLevel: 'adsets' | 'campaigns' | null = null

  const formattedCells = input.cells.map((cell, idx) => {
    const pct = Math.round(Number(cell.treatmentPercentage))
    if (!Number.isFinite(pct) || pct < 1 || pct > 99) {
      throw new Error('meta_split_test_invalid_treatment_percentage')
    }
    totalPct += pct

    const adSetIds = (cell.adSetIds || []).map(v => v.trim()).filter(Boolean)
    const campaignIds = (cell.campaignIds || []).map(v => v.trim()).filter(Boolean)
    if (adSetIds.length > 0 && campaignIds.length > 0) {
      throw new Error('meta_split_test_mixed_entity_levels_not_allowed')
    }
    if (adSetIds.length === 0 && campaignIds.length === 0) {
      throw new Error('meta_split_test_cell_requires_entities')
    }

    const level: 'adsets' | 'campaigns' = adSetIds.length > 0 ? 'adsets' : 'campaigns'
    if (entityLevel && entityLevel !== level) {
      throw new Error('meta_split_test_inconsistent_cell_levels')
    }
    entityLevel = level

    const ids = level === 'adsets' ? adSetIds : campaignIds
    for (const id of ids) {
      if (seenEntities.has(id)) {
        throw new Error('meta_split_test_overlapping_entities')
      }
      seenEntities.add(id)
    }

    return {
      name: (cell.name || `Cell ${idx + 1}`).trim(),
      treatment_percentage: pct,
      ...(level === 'adsets' ? { adsets: adSetIds } : { campaigns: campaignIds }),
    }
  })

  if (totalPct !== 100) {
    throw new Error('meta_split_test_percentages_must_sum_to_100')
  }

  const graphVersion = optionalString(input.graphVersion) || envValue('META_GRAPH_VERSION') || DEFAULT_META_ADS_GRAPH_VERSION
  const graphBaseUrl = (optionalString(input.graphBaseUrl) || 'https://graph.facebook.com').replace(/\/$/, '')

  const payload = await sendProviderRequest({
    step: 'create_split_test',
    method: 'POST',
    url: `${graphBaseUrl}/${graphVersion}/${encodeURIComponent(businessId)}/ad_studies`,
    headers: providerIntentHeaders(input.intentId),
    bodyMode: 'form',
    body: {
      name,
      ...(input.description?.trim() ? { description: input.description.trim() } : {}),
      type: 'SPLIT_TEST',
      start_time: Math.floor(input.startTimeUnix),
      end_time: Math.floor(input.endTimeUnix),
      cells: JSON.stringify(formattedCells),
      access_token: accessToken,
    },
  }, input.fetcher || fetch)

  const adStudyId = stringValue(payload.id, 'meta ad_study id')
  return { adStudyId, cells: formattedCells, raw: payload }
}
