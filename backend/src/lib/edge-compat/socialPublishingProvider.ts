export type SocialPublishingProvider = 'wordpress' | 'meta_facebook' | 'meta_instagram' | 'google_business_profile'
import { assertPublicHttpsUrl } from '../ssrf-guard.js'
export type SocialPublishingAction = 'create_draft' | 'update_draft' | 'publish'
export type ProviderBodyMode = 'form' | 'json'
export type SocialMediaFormat = 'feed_image' | 'feed_text' | 'carousel' | 'reels' | 'story'

export interface SocialMediaAssetItem {
  url: string
  mediaType: 'image' | 'video'
  coverUrl?: string
  thumbOffsetMs?: number
  altText?: string
  width?: number
  height?: number
  durationSeconds?: number
}

export interface SocialPostInsightsV25 {
  views: number
  reach: number
  likes: number
  comments: number
  shares: number
  saved: number
  totalInteractions: number
  avgWatchTimeMs: number | null
  rawMetrics: Record<string, unknown>
}

export interface SocialAccountInsightsV25 {
  views: number
  reach: number
  accountsEngaged: number
  totalInteractions: number
  followerCount: number
  followsDelta: number
  rawMetrics: Record<string, unknown>
}

export const DEFAULT_SOCIAL_GRAPH_VERSION = 'v25.0'

export interface ProviderPublishingRequest {
  method: 'POST'
  url: string
  headers?: Record<string, string>
  body: Record<string, unknown>
  bodyMode?: ProviderBodyMode
}

export interface SocialPublishingResult {
  providerPostId: string
  publishedUrl?: string | null
  externalAssetId?: string | null
  externalParentId?: string | null
  responsePayload: Record<string, unknown>
}

export class SocialPublishingProviderError extends Error {
  authFailure: boolean
  status?: number
  payload?: unknown

  constructor(message: string, options: { authFailure?: boolean, status?: number, payload?: unknown } = {}) {
    super(message)
    this.name = 'SocialPublishingProviderError'
    this.authFailure = Boolean(options.authFailure)
    this.status = options.status
    this.payload = options.payload
  }
}

const redactedValue = '[redacted]'

function requireString(value: unknown, label: string) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} is required`)
  return value.trim()
}

function optionalString(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function safeRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function compactBody(body: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(body).filter(([, value]) => value !== undefined && value !== null && value !== ''))
}

function shouldRedactKey(key: string) {
  const normalized = key.toLowerCase()
  return normalized.includes('token')
    || normalized.includes('secret')
    || normalized.includes('authorization')
    || normalized.includes('password')
    || normalized.includes('credential')
}

export function sanitizePublishingPayload(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizePublishingPayload)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
    key,
    shouldRedactKey(key) ? redactedValue : sanitizePublishingPayload(entry),
  ]))
}

export function buildFacebookPagePostRequest(input: {
  pageId: string
  graphVersion: string
  graphBaseUrl?: string
  accessToken: string
  message: string
  link?: string
}): ProviderPublishingRequest {
  return {
    method: 'POST',
    url: `${(input.graphBaseUrl || 'https://graph.facebook.com').replace(/\/$/, '')}/${requireString(input.graphVersion, 'graphVersion')}/${requireString(input.pageId, 'pageId')}/feed`,
    bodyMode: 'form',
    body: compactBody({
      message: requireString(input.message, 'message'),
      link: optionalString(input.link),
      access_token: requireString(input.accessToken, 'accessToken'),
    }),
  }
}

export function buildInstagramMediaContainerRequest(input: {
  instagramAccountId: string
  graphVersion: string
  graphBaseUrl?: string
  accessToken: string
  caption: string
  imageUrl: string
}): ProviderPublishingRequest {
  return {
    method: 'POST',
    url: `${(input.graphBaseUrl || 'https://graph.facebook.com').replace(/\/$/, '')}/${requireString(input.graphVersion, 'graphVersion')}/${requireString(input.instagramAccountId, 'instagramAccountId')}/media`,
    bodyMode: 'form',
    body: {
      image_url: requireString(input.imageUrl, 'imageUrl'),
      caption: requireString(input.caption, 'caption'),
      access_token: requireString(input.accessToken, 'accessToken'),
    },
  }
}

export function buildInstagramPublishRequest(input: {
  instagramAccountId: string
  graphVersion: string
  graphBaseUrl?: string
  accessToken: string
  creationId: string
}): ProviderPublishingRequest {
  return {
    method: 'POST',
    url: `${(input.graphBaseUrl || 'https://graph.facebook.com').replace(/\/$/, '')}/${requireString(input.graphVersion, 'graphVersion')}/${requireString(input.instagramAccountId, 'instagramAccountId')}/media_publish`,
    bodyMode: 'form',
    body: {
      creation_id: requireString(input.creationId, 'creationId'),
      access_token: requireString(input.accessToken, 'accessToken'),
    },
  }
}

export function buildGoogleBusinessProfilePostRequest(input: {
  locationName: string
  accessToken: string
  summary: string
  ctaUrl?: string
}): ProviderPublishingRequest {
  return {
    method: 'POST',
    url: `https://mybusiness.googleapis.com/v4/${requireString(input.locationName, 'locationName')}/localPosts`,
    headers: { Authorization: `Bearer ${requireString(input.accessToken, 'accessToken')}` },
    bodyMode: 'json',
    body: compactBody({
      languageCode: 'pt-BR',
      summary: requireString(input.summary, 'summary'),
      topicType: 'STANDARD',
      callToAction: optionalString(input.ctaUrl) ? { actionType: 'LEARN_MORE', url: optionalString(input.ctaUrl) } : undefined,
    }),
  }
}

export function buildWordPressPostRequest(input: {
  siteUrl: string
  username: string
  token: string
  title: string
  content: string
  excerpt?: string
  status: 'draft' | 'publish'
  providerPostId?: string
}): ProviderPublishingRequest {
  const siteUrl = requireString(input.siteUrl, 'siteUrl').replace(/\/$/, '')
  const providerPostId = optionalString(input.providerPostId)
  return {
    method: 'POST',
    url: providerPostId ? `${siteUrl}/wp-json/wp/v2/posts/${providerPostId}` : `${siteUrl}/wp-json/wp/v2/posts`,
    headers: {
      Authorization: `Basic ${btoa(`${requireString(input.username, 'username')}:${requireString(input.token, 'token')}`)}`,
    },
    bodyMode: 'json',
    body: compactBody({
      title: requireString(input.title, 'title'),
      content: requireString(input.content, 'content'),
      excerpt: optionalString(input.excerpt),
      status: input.status,
    }),
  }
}

export async function executeSocialPublishingAction(input: {
  connection: Record<string, unknown>
  content: Record<string, unknown>
  run: Record<string, unknown>
  accessToken: string
  graphVersion?: string
  graphBaseUrl?: string
  intentId?: string
  fetcher?: typeof fetch
}): Promise<SocialPublishingResult> {
  const provider = requireString(input.connection.provider, 'provider') as SocialPublishingProvider
  if (provider === 'wordpress') return executeWordPress(input)
  if (provider === 'meta_facebook') return executeFacebookPage(input)
  if (provider === 'meta_instagram') return executeInstagram(input)
  if (provider === 'google_business_profile') return executeGoogleBusinessProfile(input)
  throw new Error(`unsupported_publishing_provider:${provider}`)
}

async function executeFacebookPage(input: {
  connection: Record<string, unknown>
  content: Record<string, unknown>
  run: Record<string, unknown>
  accessToken: string
  graphVersion?: string
  graphBaseUrl?: string
  intentId?: string
  fetcher?: typeof fetch
}): Promise<SocialPublishingResult> {
  const pageId = requireString(input.connection.provider_asset_id || input.connection.provider_account_id, 'provider_asset_id')
  const graphVersion = input.graphVersion || DEFAULT_SOCIAL_GRAPH_VERSION
  const baseUrl = (input.graphBaseUrl || 'https://graph.facebook.com').replace(/\/$/, '')
  const format = resolveSocialFormat(input.content, input.run)
  const mediaAssets = resolveMediaAssets(input.content, input.run)
  const message = contentMessage(input.content)

  let payload: Record<string, unknown>
  if (format === 'reels' || (mediaAssets.length === 1 && mediaAssets[0]?.mediaType === 'video')) {
    const videoUrl = requireString(mediaAssets[0]?.url, 'facebook_video_url')
    payload = await sendProviderRequest({
      method: 'POST',
      url: `${baseUrl}/${graphVersion}/${pageId}/videos`,
      bodyMode: 'form',
      body: compactBody({
        file_url: videoUrl,
        description: message,
        access_token: input.accessToken,
      }),
    }, input.fetcher, input.intentId)
  } else if (format === 'carousel' && mediaAssets.length >= 2) {
    const uploadedIds: string[] = []
    for (const item of mediaAssets.slice(0, 10)) {
      const photoRes = await sendProviderRequest({
        method: 'POST',
        url: `${baseUrl}/${graphVersion}/${pageId}/photos`,
        bodyMode: 'form',
        body: compactBody({
          url: item.url,
          published: 'false',
          access_token: input.accessToken,
        }),
      }, input.fetcher, input.intentId)
      uploadedIds.push(requireString(photoRes.id, 'facebook_photo_id'))
    }
    const attachedFields: Record<string, unknown> = {
      message,
      access_token: input.accessToken,
    }
    uploadedIds.forEach((mediaId, index) => {
      attachedFields[`attached_media[${index}]`] = JSON.stringify({ media_fbid: mediaId })
    })
    payload = await sendProviderRequest({
      method: 'POST',
      url: `${baseUrl}/${graphVersion}/${pageId}/feed`,
      bodyMode: 'form',
      body: attachedFields,
    }, input.fetcher, input.intentId)
  } else if (mediaAssets.length === 1 && mediaAssets[0]?.mediaType === 'image' && format !== 'feed_text') {
    payload = await sendProviderRequest({
      method: 'POST',
      url: `${baseUrl}/${graphVersion}/${pageId}/photos`,
      bodyMode: 'form',
      body: compactBody({
        url: mediaAssets[0].url,
        caption: message,
        access_token: input.accessToken,
      }),
    }, input.fetcher, input.intentId)
  } else {
    payload = await sendProviderRequest(buildFacebookPagePostRequest({
      pageId,
      graphVersion,
      graphBaseUrl: input.graphBaseUrl,
      accessToken: input.accessToken,
      message,
      link: contentLink(input.content, input.run),
    }), input.fetcher, input.intentId)
  }

  return {
    providerPostId: requireString(payload.post_id || payload.id, 'provider post id'),
    publishedUrl: optionalString(payload.permalink_url) || optionalString(payload.link) || null,
    externalAssetId: pageId,
    externalParentId: optionalString(input.connection.provider_parent_asset_id) || null,
    responsePayload: sanitizePublishingPayload(payload) as Record<string, unknown>,
  }
}

async function waitForInstagramContainerReady(input: {
  containerId: string
  graphVersion: string
  graphBaseUrl?: string
  accessToken: string
  fetcher?: typeof fetch
  maxAttempts?: number
  delayMs?: number
}) {
  const baseUrl = (input.graphBaseUrl || 'https://graph.facebook.com').replace(/\/$/, '')
  const maxAttempts = input.maxAttempts ?? 12
  const delayMs = input.delayMs ?? 1_500
  const fetcher = input.fetcher || fetch

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const url = new URL(`${baseUrl}/${input.graphVersion}/${encodeURIComponent(input.containerId)}`)
    url.searchParams.set('fields', 'status_code,status')
    url.searchParams.set('access_token', input.accessToken)
    const response = await fetcher(url.toString())
    const payload = safeRecord(await response.json().catch(() => ({})))
    const statusCode = optionalString(payload.status_code)?.toUpperCase()
    if (!statusCode || statusCode === 'FINISHED' || statusCode === 'PUBLISHED') {
      return payload
    }
    if (statusCode === 'ERROR' || statusCode === 'EXPIRED') {
      throw new SocialPublishingProviderError(
        `instagram_container_${statusCode.toLowerCase()}:${optionalString(payload.status) || 'failed'}`,
        { status: response.status, payload: sanitizePublishingPayload(payload) },
      )
    }
    if (attempt < maxAttempts - 1 && delayMs > 0) {
      await new Promise(resolve => setTimeout(resolve, delayMs))
    }
  }
  throw new SocialPublishingProviderError('instagram_container_poll_timeout', { status: 504 })
}

async function executeInstagram(input: {
  connection: Record<string, unknown>
  content: Record<string, unknown>
  run: Record<string, unknown>
  accessToken: string
  graphVersion?: string
  graphBaseUrl?: string
  intentId?: string
  fetcher?: typeof fetch
}): Promise<SocialPublishingResult> {
  const instagramAccountId = requireString(input.connection.provider_asset_id || input.connection.provider_account_id, 'provider_asset_id')
  const graphVersion = input.graphVersion || DEFAULT_SOCIAL_GRAPH_VERSION
  const baseUrl = (input.graphBaseUrl || 'https://graph.facebook.com').replace(/\/$/, '')
  const format = resolveSocialFormat(input.content, input.run)
  const mediaAssets = resolveMediaAssets(input.content, input.run)
  const caption = contentMessage(input.content)
  const firstComment = resolveFirstComment(input.content, input.run)
  const pollDelayMs = input.fetcher ? 0 : 1_500

  let containerPayload: Record<string, unknown>
  let needsPoll = false

  if (format === 'carousel' && mediaAssets.length >= 2) {
    const childIds: string[] = []
    for (const item of mediaAssets.slice(0, 10)) {
      const childBody: Record<string, unknown> = {
        is_carousel_item: 'true',
        access_token: input.accessToken,
      }
      if (item.mediaType === 'video') {
        childBody.media_type = 'VIDEO'
        childBody.video_url = item.url
      } else {
        childBody.image_url = item.url
      }
      const childRes = await sendProviderRequest({
        method: 'POST',
        url: `${baseUrl}/${graphVersion}/${instagramAccountId}/media`,
        bodyMode: 'form',
        body: childBody,
      }, input.fetcher, input.intentId)
      const childId = requireString(childRes.id, 'instagram carousel child id')
      if (item.mediaType === 'video') {
        await waitForInstagramContainerReady({
          containerId: childId,
          graphVersion,
          graphBaseUrl: input.graphBaseUrl,
          accessToken: input.accessToken,
          fetcher: input.fetcher,
          delayMs: pollDelayMs,
        })
      }
      childIds.push(childId)
    }

    containerPayload = await sendProviderRequest({
      method: 'POST',
      url: `${baseUrl}/${graphVersion}/${instagramAccountId}/media`,
      bodyMode: 'form',
      body: compactBody({
        media_type: 'CAROUSEL',
        children: childIds.join(','),
        caption,
        access_token: input.accessToken,
      }),
    }, input.fetcher, input.intentId)
    needsPoll = true
  } else if (format === 'reels') {
    const video = mediaAssets[0]
    const videoUrl = requireString(video?.url, 'instagram_reels_video_url')
    containerPayload = await sendProviderRequest({
      method: 'POST',
      url: `${baseUrl}/${graphVersion}/${instagramAccountId}/media`,
      bodyMode: 'form',
      body: compactBody({
        media_type: 'REELS',
        video_url: videoUrl,
        caption,
        share_to_feed: 'true',
        cover_url: optionalString(video?.coverUrl),
        thumb_offset: typeof video?.thumbOffsetMs === 'number' ? String(video.thumbOffsetMs) : undefined,
        access_token: input.accessToken,
      }),
    }, input.fetcher, input.intentId)
    needsPoll = true
  } else if (format === 'story') {
    const item = mediaAssets[0]
    const mediaUrl = requireString(item?.url || contentImageUrl(input.content, input.run), 'instagram_story_media_url')
    const isVideo = item?.mediaType === 'video'
    containerPayload = await sendProviderRequest({
      method: 'POST',
      url: `${baseUrl}/${graphVersion}/${instagramAccountId}/media`,
      bodyMode: 'form',
      body: compactBody({
        media_type: 'STORIES',
        ...(isVideo ? { video_url: mediaUrl } : { image_url: mediaUrl }),
        access_token: input.accessToken,
      }),
    }, input.fetcher, input.intentId)
    needsPoll = isVideo
  } else {
    containerPayload = await sendProviderRequest(buildInstagramMediaContainerRequest({
      instagramAccountId,
      graphVersion,
      graphBaseUrl: input.graphBaseUrl,
      accessToken: input.accessToken,
      caption,
      imageUrl: mediaAssets[0]?.url || contentImageUrl(input.content, input.run),
    }), input.fetcher, input.intentId)
  }

  const creationId = requireString(containerPayload.id, 'instagram creation id')
  if (needsPoll) {
    await waitForInstagramContainerReady({
      containerId: creationId,
      graphVersion,
      graphBaseUrl: input.graphBaseUrl,
      accessToken: input.accessToken,
      fetcher: input.fetcher,
      delayMs: pollDelayMs,
    })
  }

  const publishPayload = await sendProviderRequest(buildInstagramPublishRequest({
    instagramAccountId,
    graphVersion,
    graphBaseUrl: input.graphBaseUrl,
    accessToken: input.accessToken,
    creationId,
  }), input.fetcher, input.intentId)

  const publishedMediaId = requireString(publishPayload.id || creationId, 'instagram media id')
  let firstCommentPayload: Record<string, unknown> | undefined
  if (firstComment && format !== 'story') {
    try {
      firstCommentPayload = await sendProviderRequest({
        method: 'POST',
        url: `${baseUrl}/${graphVersion}/${publishedMediaId}/comments`,
        bodyMode: 'form',
        body: {
          message: firstComment,
          access_token: input.accessToken,
        },
      }, input.fetcher, input.intentId)
    } catch {
      // Non-fatal: the post itself is already published.
    }
  }

  return {
    providerPostId: publishedMediaId,
    publishedUrl: optionalString(publishPayload.permalink) || null,
    externalAssetId: instagramAccountId,
    externalParentId: optionalString(input.connection.provider_parent_asset_id) || null,
    responsePayload: sanitizePublishingPayload({
      format,
      container: containerPayload,
      publish: publishPayload,
      ...(firstCommentPayload ? { firstComment: firstCommentPayload } : {}),
    }) as Record<string, unknown>,
  }
}

async function executeGoogleBusinessProfile(input: {
  connection: Record<string, unknown>
  content: Record<string, unknown>
  run: Record<string, unknown>
  accessToken: string
  intentId?: string
  fetcher?: typeof fetch
}): Promise<SocialPublishingResult> {
  const locationName = requireString(input.connection.provider_asset_id || input.connection.provider_account_id, 'provider_asset_id')
  const payload = await sendProviderRequest(buildGoogleBusinessProfilePostRequest({
    locationName,
    accessToken: input.accessToken,
    summary: contentMessage(input.content),
    ctaUrl: contentLink(input.content, input.run),
  }), input.fetcher, input.intentId)

  return {
    providerPostId: requireString(payload.name, 'google local post name'),
    publishedUrl: optionalString(payload.searchUrl) || null,
    externalAssetId: locationName,
    externalParentId: optionalString(input.connection.provider_parent_asset_id) || null,
    responsePayload: sanitizePublishingPayload(payload) as Record<string, unknown>,
  }
}

async function executeWordPress(input: {
  connection: Record<string, unknown>
  content: Record<string, unknown>
  run: Record<string, unknown>
  accessToken: string
  intentId?: string
  fetcher?: typeof fetch
}): Promise<SocialPublishingResult> {
  const action = requireString(input.run.action, 'action') as SocialPublishingAction
  const providerPostId = optionalString(safeRecord(input.run.request_payload).providerPostId) || optionalString(input.run.provider_post_id)
  const siteUrl = requireString(input.connection.site_url, 'site_url')
  await assertPublicHttpsUrl(siteUrl)
  const request = buildWordPressPostRequest({
    siteUrl,
    username: requireString(input.connection.username, 'username'),
    token: input.accessToken,
    title: requireString(input.content.title, 'title'),
    content: requireString(input.content.body, 'body'),
    excerpt: optionalString(input.content.cta),
    status: action === 'publish' ? 'publish' : 'draft',
    providerPostId: action === 'create_draft' ? undefined : providerPostId,
  })
  const payload = await sendProviderRequest(request, input.fetcher, input.intentId)

  return {
    providerPostId: String(payload.id || providerPostId || ''),
    publishedUrl: optionalString(payload.link) || null,
    externalAssetId: optionalString(input.connection.provider_asset_id) || null,
    externalParentId: optionalString(input.connection.provider_parent_asset_id) || null,
    responsePayload: sanitizePublishingPayload(payload) as Record<string, unknown>,
  }
}

async function sendProviderRequest(request: ProviderPublishingRequest, fetcher = fetch, intentId?: string) {
  const headers = {
    ...(request.headers || {}),
    ...(intentId ? { 'X-YUX-Intent-ID': intentId } : {}),
  }
  const body = compactBody(request.body)
  const response = await fetcher(request.url, {
    method: request.method,
    headers: request.bodyMode === 'form'
      ? { ...headers, 'Content-Type': 'application/x-www-form-urlencoded' }
      : { ...headers, 'Content-Type': 'application/json' },
    body: request.bodyMode === 'form'
      ? new URLSearchParams(Object.fromEntries(Object.entries(body).map(([key, value]) => [key, String(value)])))
      : JSON.stringify(body),
  })
  const text = await response.text()
  let payload: unknown = text
  try {
    payload = text ? JSON.parse(text) : {}
  } catch {
    payload = { text }
  }
  if (!response.ok) {
    const sanitized = sanitizePublishingPayload(payload)
    throw new SocialPublishingProviderError(
      `provider_http_${response.status}:${JSON.stringify(sanitized).slice(0, 240)}`,
      { authFailure: response.status === 401 || response.status === 403, status: response.status, payload: sanitized },
    )
  }
  return safeRecord(payload)
}

function contentMessage(content: Record<string, unknown>) {
  return optionalString(content.body) || requireString(content.title, 'title')
}

function contentLink(content: Record<string, unknown>, run: Record<string, unknown>) {
  const requestPayload = safeRecord(run.request_payload)
  const metadata = safeRecord(content.metadata)
  return optionalString(requestPayload.link)
    || optionalString(requestPayload.ctaUrl)
    || optionalString(metadata.link)
    || optionalString(metadata.ctaUrl)
    || optionalString(content.published_url)
}

function contentImageUrl(content: Record<string, unknown>, run: Record<string, unknown>) {
  const requestPayload = safeRecord(run.request_payload)
  const metadata = safeRecord(content.metadata)
  return optionalString(requestPayload.imageUrl)
    || optionalString(requestPayload.mediaUrl)
    || optionalString(metadata.imageUrl)
    || optionalString(metadata.mediaUrl)
    || optionalString(metadata.primaryImageUrl)
    || optionalString(metadata.thumbnailUrl)
    || requireString(undefined, 'instagram_image_url')
}

function resolveSocialFormat(content: Record<string, unknown>, run: Record<string, unknown>): SocialMediaFormat {
  const requestPayload = safeRecord(run.request_payload)
  const raw = optionalString(requestPayload.socialFormat)
    || optionalString(content.social_format)
    || optionalString(safeRecord(content.metadata).socialFormat)
  if (raw === 'feed_image' || raw === 'feed_text' || raw === 'carousel' || raw === 'reels' || raw === 'story') {
    return raw
  }
  return 'feed_image'
}

function resolveMediaAssets(content: Record<string, unknown>, run: Record<string, unknown>): SocialMediaAssetItem[] {
  const requestPayload = safeRecord(run.request_payload)
  const raw = Array.isArray(requestPayload.mediaAssets)
    ? requestPayload.mediaAssets
    : Array.isArray(content.media_assets_json)
      ? content.media_assets_json
      : []
  const parsed: SocialMediaAssetItem[] = []
  for (const item of raw) {
    const rec = safeRecord(item)
    const url = optionalString(rec.url)
    if (!url) continue
    parsed.push({
      url,
      mediaType: rec.mediaType === 'video' ? 'video' : 'image',
      coverUrl: optionalString(rec.coverUrl),
      thumbOffsetMs: typeof rec.thumbOffsetMs === 'number' ? rec.thumbOffsetMs : undefined,
      altText: optionalString(rec.altText),
    })
  }
  return parsed
}

function resolveFirstComment(content: Record<string, unknown>, run: Record<string, unknown>) {
  const requestPayload = safeRecord(run.request_payload)
  return optionalString(requestPayload.firstComment)
    || optionalString(content.first_comment)
    || optionalString(safeRecord(content.metadata).firstComment)
}

function extractInsightMetricValue(entries: Array<Record<string, unknown>>, name: string): number {
  const match = entries.find(item => item.name === name)
  if (!match) return 0
  const totalValue = safeRecord(match.total_value)
  if (typeof totalValue.value === 'number' && Number.isFinite(totalValue.value)) {
    return totalValue.value
  }
  const values = Array.isArray(match.values) ? match.values.map(safeRecord) : []
  const last = values[values.length - 1]
  if (typeof last?.value === 'number' && Number.isFinite(last.value)) return last.value
  if (last?.value && typeof last.value === 'object') {
    return Object.values(last.value as Record<string, unknown>).reduce<number>(
      (sum, entry) => sum + (typeof entry === 'number' && Number.isFinite(entry) ? entry : 0),
      0,
    )
  }
  return 0
}

/**
 * Graph API v25 Instagram Media Insights fetcher.
 * Strictly avoids deprecated metrics (impressions, plays) and uses v25 active metrics.
 */
export async function fetchInstagramMediaInsightsV25(input: {
  mediaId: string
  accessToken: string
  isReels?: boolean
  graphVersion?: string
  graphBaseUrl?: string
  fetcher?: typeof fetch
}): Promise<SocialPostInsightsV25> {
  const graphVersion = input.graphVersion || DEFAULT_SOCIAL_GRAPH_VERSION
  const baseUrl = (input.graphBaseUrl || 'https://graph.facebook.com').replace(/\/$/, '')
  const metrics = input.isReels
    ? ['views', 'reach', 'likes', 'comments', 'shares', 'saved', 'total_interactions', 'ig_reels_avg_watch_time']
    : ['views', 'reach', 'likes', 'comments', 'shares', 'saved', 'total_interactions']
  const url = new URL(`${baseUrl}/${graphVersion}/${encodeURIComponent(requireString(input.mediaId, 'mediaId'))}/insights`)
  url.searchParams.set('metric', metrics.join(','))
  url.searchParams.set('access_token', requireString(input.accessToken, 'accessToken'))

  const response = await (input.fetcher || fetch)(url.toString())
  const payload = safeRecord(await response.json().catch(() => ({})))
  if (!response.ok) {
    throw new SocialPublishingProviderError(`ig_media_insights_${response.status}`, {
      authFailure: response.status === 401 || response.status === 403,
      status: response.status,
      payload: sanitizePublishingPayload(payload),
    })
  }
  const entries = Array.isArray(payload.data) ? payload.data.map(safeRecord) : []
  const likes = extractInsightMetricValue(entries, 'likes')
  const comments = extractInsightMetricValue(entries, 'comments')
  const shares = extractInsightMetricValue(entries, 'shares')
  const saved = extractInsightMetricValue(entries, 'saved')
  const totalInteractions = extractInsightMetricValue(entries, 'total_interactions') || (likes + comments + shares + saved)
  const avgWatch = extractInsightMetricValue(entries, 'ig_reels_avg_watch_time')

  return {
    views: extractInsightMetricValue(entries, 'views'),
    reach: extractInsightMetricValue(entries, 'reach'),
    likes,
    comments,
    shares,
    saved,
    totalInteractions,
    avgWatchTimeMs: avgWatch > 0 ? avgWatch : null,
    rawMetrics: sanitizePublishingPayload(payload) as Record<string, unknown>,
  }
}

/**
 * Graph API v25 Instagram Account Insights fetcher.
 * Strictly avoids deprecated profile_views/website_clicks/impressions.
 */
export async function fetchInstagramAccountInsightsV25(input: {
  instagramAccountId: string
  accessToken: string
  graphVersion?: string
  graphBaseUrl?: string
  fetcher?: typeof fetch
}): Promise<SocialAccountInsightsV25> {
  const graphVersion = input.graphVersion || DEFAULT_SOCIAL_GRAPH_VERSION
  const baseUrl = (input.graphBaseUrl || 'https://graph.facebook.com').replace(/\/$/, '')
  const fetcher = input.fetcher || fetch

  const insightsUrl = new URL(`${baseUrl}/${graphVersion}/${encodeURIComponent(requireString(input.instagramAccountId, 'instagramAccountId'))}/insights`)
  insightsUrl.searchParams.set('metric', 'views,reach,accounts_engaged,total_interactions,follows_and_unfollows')
  insightsUrl.searchParams.set('period', 'day')
  insightsUrl.searchParams.set('metric_type', 'total_value')
  insightsUrl.searchParams.set('access_token', requireString(input.accessToken, 'accessToken'))

  const profileUrl = new URL(`${baseUrl}/${graphVersion}/${encodeURIComponent(input.instagramAccountId)}`)
  profileUrl.searchParams.set('fields', 'followers_count')
  profileUrl.searchParams.set('access_token', input.accessToken)

  const [insightsRes, profileRes] = await Promise.all([fetcher(insightsUrl.toString()), fetcher(profileUrl.toString())])
  const insightsPayload = safeRecord(await insightsRes.json().catch(() => ({})))
  const profilePayload = safeRecord(await profileRes.json().catch(() => ({})))
  if (!insightsRes.ok) {
    throw new SocialPublishingProviderError(`ig_account_insights_${insightsRes.status}`, {
      authFailure: insightsRes.status === 401 || insightsRes.status === 403,
      status: insightsRes.status,
      payload: sanitizePublishingPayload(insightsPayload),
    })
  }
  const entries = Array.isArray(insightsPayload.data) ? insightsPayload.data.map(safeRecord) : []
  return {
    views: extractInsightMetricValue(entries, 'views'),
    reach: extractInsightMetricValue(entries, 'reach'),
    accountsEngaged: extractInsightMetricValue(entries, 'accounts_engaged'),
    totalInteractions: extractInsightMetricValue(entries, 'total_interactions'),
    followerCount: typeof profilePayload.followers_count === 'number' ? profilePayload.followers_count : 0,
    followsDelta: extractInsightMetricValue(entries, 'follows_and_unfollows'),
    rawMetrics: sanitizePublishingPayload({ insights: insightsPayload, profile: profilePayload }) as Record<string, unknown>,
  }
}

/**
 * Graph API v25 Facebook Post Insights fetcher.
 * Replaces deprecated post_impressions / post_impressions_unique (Nov 2025)
 * with post_media_view / post_total_media_view_unique.
 */
export async function fetchFacebookPostInsightsV25(input: {
  postId: string
  accessToken: string
  graphVersion?: string
  graphBaseUrl?: string
  fetcher?: typeof fetch
}): Promise<SocialPostInsightsV25> {
  const graphVersion = input.graphVersion || DEFAULT_SOCIAL_GRAPH_VERSION
  const baseUrl = (input.graphBaseUrl || 'https://graph.facebook.com').replace(/\/$/, '')
  const url = new URL(`${baseUrl}/${graphVersion}/${encodeURIComponent(requireString(input.postId, 'postId'))}/insights`)
  url.searchParams.set('metric', 'post_media_view,post_total_media_view_unique,post_reactions_by_type_total,post_clicks')
  url.searchParams.set('access_token', requireString(input.accessToken, 'accessToken'))

  const response = await (input.fetcher || fetch)(url.toString())
  const payload = safeRecord(await response.json().catch(() => ({})))
  if (!response.ok) {
    throw new SocialPublishingProviderError(`fb_post_insights_${response.status}`, {
      authFailure: response.status === 401 || response.status === 403,
      status: response.status,
      payload: sanitizePublishingPayload(payload),
    })
  }
  const entries = Array.isArray(payload.data) ? payload.data.map(safeRecord) : []
  const likes = extractInsightMetricValue(entries, 'post_reactions_by_type_total')
  const clicks = extractInsightMetricValue(entries, 'post_clicks')
  return {
    views: extractInsightMetricValue(entries, 'post_media_view'),
    reach: extractInsightMetricValue(entries, 'post_total_media_view_unique'),
    likes,
    comments: 0,
    shares: 0,
    saved: 0,
    totalInteractions: likes + clicks,
    avgWatchTimeMs: null,
    rawMetrics: sanitizePublishingPayload(payload) as Record<string, unknown>,
  }
}

export async function fetchFacebookPageInsightsV25(input: {
  pageId: string
  accessToken: string
  graphVersion?: string
  graphBaseUrl?: string
  fetcher?: typeof fetch
}): Promise<SocialAccountInsightsV25> {
  const graphVersion = input.graphVersion || DEFAULT_SOCIAL_GRAPH_VERSION
  const baseUrl = (input.graphBaseUrl || 'https://graph.facebook.com').replace(/\/$/, '')
  const url = new URL(`${baseUrl}/${graphVersion}/${encodeURIComponent(requireString(input.pageId, 'pageId'))}/insights`)
  url.searchParams.set('metric', 'page_media_view,page_follows,page_post_engagements,page_views_total')
  url.searchParams.set('period', 'day')
  url.searchParams.set('access_token', requireString(input.accessToken, 'accessToken'))

  const response = await (input.fetcher || fetch)(url.toString())
  const payload = safeRecord(await response.json().catch(() => ({})))
  if (!response.ok) {
    throw new SocialPublishingProviderError(`fb_page_insights_${response.status}`, {
      authFailure: response.status === 401 || response.status === 403,
      status: response.status,
      payload: sanitizePublishingPayload(payload),
    })
  }
  const entries = Array.isArray(payload.data) ? payload.data.map(safeRecord) : []
  const engagements = extractInsightMetricValue(entries, 'page_post_engagements')
  return {
    views: extractInsightMetricValue(entries, 'page_media_view') || extractInsightMetricValue(entries, 'page_views_total'),
    reach: extractInsightMetricValue(entries, 'page_media_view'),
    accountsEngaged: engagements,
    totalInteractions: engagements,
    followerCount: extractInsightMetricValue(entries, 'page_follows'),
    followsDelta: 0,
    rawMetrics: sanitizePublishingPayload(payload) as Record<string, unknown>,
  }
}
