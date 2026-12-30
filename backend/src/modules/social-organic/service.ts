import { createHash } from 'node:crypto'
import type pg from 'pg'
import type { AppEnv } from '../../config/env.js'
import { ApiError } from '../../http/errors.js'
import type { EnqueueJobOptions, JobName, QueueJobData } from '../../jobs/queue.js'
import {
  DEFAULT_SOCIAL_GRAPH_VERSION,
  executeSocialPublishingAction,
  fetchFacebookPageInsightsV25,
  fetchFacebookPostInsightsV25,
  fetchInstagramAccountInsightsV25,
  fetchInstagramMediaInsightsV25,
  type SocialMediaAssetItem,
  type SocialMediaFormat,
} from '../../lib/edge-compat/socialPublishingProvider.js'
import {
  decodeProviderSecretEncryptionKey,
  loadProviderSecretFromPool,
} from '../../lib/edge-compat/providerSecrets.js'

type Queryable = Pick<pg.Pool, 'query'>

type SocialEnv = Pick<
  AppEnv,
  | 'META_ORGANIC_PUBLISHING_ENABLED'
  | 'META_GRAPH_VERSION'
  | 'META_GRAPH_BASE_URL'
  | 'PROVIDER_SECRET_ENCRYPTION_KEY_B64'
>

type JobEnqueuer = {
  add(name: JobName, data: QueueJobData, options?: EnqueueJobOptions): Promise<{ id?: string | number | undefined }>
}

export type SocialChannel = 'meta_facebook' | 'meta_instagram'

export interface SocialPreflightIssue {
  severity: 'error' | 'warning'
  code: string
  message: string
}

export function computeSocialContentHash(input: {
  channel: string
  format: SocialMediaFormat
  caption: string
  firstComment?: string | null
  mediaAssets: SocialMediaAssetItem[]
}): string {
  const normalized = {
    channel: input.channel.trim(),
    format: input.format,
    caption: input.caption.trim(),
    firstComment: (input.firstComment || '').trim(),
    mediaAssets: input.mediaAssets.map(item => ({
      url: item.url.trim(),
      mediaType: item.mediaType,
      coverUrl: item.coverUrl?.trim() || null,
    })),
  }
  return createHash('sha256').update(JSON.stringify(normalized)).digest('hex')
}

export function validateSocialPostPreflight(input: {
  channel: SocialChannel
  format: SocialMediaFormat
  caption: string
  firstComment?: string | null
  mediaAssets: SocialMediaAssetItem[]
}): { valid: boolean; issues: SocialPreflightIssue[] } {
  const issues: SocialPreflightIssue[] = []
  const caption = input.caption || ''
  const hashtags = caption.match(/#[\p{L}\p{N}_]+/gu) ?? []

  if (input.channel === 'meta_instagram') {
    if (caption.length > 2200) {
      issues.push({ severity: 'error', code: 'ig_caption_too_long', message: 'A legenda no Instagram excede o limite de 2.200 caracteres.' })
    }
    if (hashtags.length > 30) {
      issues.push({ severity: 'error', code: 'ig_hashtags_limit', message: 'O Instagram permite no máximo 30 hashtags por publicação.' })
    } else if (hashtags.length > 10) {
      issues.push({ severity: 'warning', code: 'ig_hashtags_recommended', message: 'Mais de 10 hashtags pode reduzir o alcance orgânico no Instagram.' })
    }
    if (input.format === 'feed_text') {
      issues.push({ severity: 'error', code: 'ig_requires_media', message: 'O Instagram exige ao menos uma imagem ou vídeo (não suporta post só de texto).' })
    }
    if (input.mediaAssets.length === 0 && input.format !== 'feed_text') {
      issues.push({ severity: 'error', code: 'ig_missing_media', message: 'Adicione ao menos uma mídia para publicar no Instagram.' })
    }
    if (input.format === 'reels') {
      const video = input.mediaAssets[0]
      if (!video || video.mediaType !== 'video') {
        issues.push({ severity: 'error', code: 'ig_reels_requires_video', message: 'Reels exige um arquivo de vídeo vertical (9:16).' })
      }
      if (video?.durationSeconds && video.durationSeconds > 90) {
        issues.push({ severity: 'warning', code: 'ig_reels_duration', message: 'Reels acima de 90s podem ter menor distribuição na aba Reels.' })
      }
    }
    if (input.format === 'carousel' && (input.mediaAssets.length < 2 || input.mediaAssets.length > 10)) {
      issues.push({ severity: 'error', code: 'ig_carousel_count', message: 'Carrossel no Instagram precisa ter entre 2 e 10 itens.' })
    }
    for (const media of input.mediaAssets) {
      if (media.width && media.height) {
        const ratio = media.width / media.height
        if ((input.format === 'feed_image' || input.format === 'carousel') && (ratio < 0.8 || ratio > 1.91)) {
          issues.push({ severity: 'warning', code: 'ig_aspect_ratio', message: 'Proporção fora do padrão do feed do Instagram (recomendado entre 4:5 e 1.91:1).' })
        }
        if ((input.format === 'reels' || input.format === 'story') && Math.abs(ratio - 9 / 16) > 0.12) {
          issues.push({ severity: 'warning', code: 'ig_vertical_ratio', message: 'Para Reels e Stories, recomenda-se proporção vertical 9:16 (1080x1920).' })
        }
      }
    }
  } else {
    if (caption.length > 63206) {
      issues.push({ severity: 'error', code: 'fb_caption_too_long', message: 'O texto excede o limite máximo do Facebook (63.206 caracteres).' })
    }
    if (input.format === 'carousel' && (input.mediaAssets.length < 2 || input.mediaAssets.length > 10)) {
      issues.push({ severity: 'error', code: 'fb_carousel_count', message: 'Post multi-foto no Facebook precisa ter entre 2 e 10 imagens.' })
    }
  }

  return {
    valid: !issues.some(item => item.severity === 'error'),
    issues,
  }
}

export async function createScheduledSocialPost(
  pool: Queryable,
  env: SocialEnv,
  input: {
    organizationId: string
    clientId: string
    contractId: string
    userId: string
    channel: SocialChannel
    publishingConnectionId?: string | null
    format: SocialMediaFormat
    title: string
    caption: string
    firstComment?: string | null
    mediaAssets: SocialMediaAssetItem[]
    startsAt: string
    status: 'planned' | 'ready' | 'scheduled'
  },
) {
  if (input.status === 'scheduled' && env.META_ORGANIC_PUBLISHING_ENABLED !== true) {
    throw new ApiError(503, 'meta_organic_publishing_disabled')
  }

  const preflight = validateSocialPostPreflight({
    channel: input.channel,
    format: input.format,
    caption: input.caption,
    firstComment: input.firstComment,
    mediaAssets: input.mediaAssets,
  })
  if (input.status === 'scheduled' && !preflight.valid) {
    throw new ApiError(400, preflight.issues.find(i => i.severity === 'error')?.code || 'social_preflight_invalid')
  }

  const contentHash = computeSocialContentHash({
    channel: input.channel,
    format: input.format,
    caption: input.caption,
    firstComment: input.firstComment,
    mediaAssets: input.mediaAssets,
  })

  const contentChannel = input.channel === 'meta_instagram' ? 'instagram' : 'facebook'
  const contentType = input.format === 'reels' ? 'video_script' : input.format === 'carousel' ? 'carousel_text' : 'social_post'
  const contentStatus = input.status === 'scheduled' ? 'scheduled' : input.status === 'ready' ? 'approved' : 'draft'

  const contentRes = await pool.query<{ id: string }>(
    `INSERT INTO public.content_items (
       organization_id, client_id, contract_id, title, content_type, channel, status,
       body, social_format, media_assets_json, first_comment, content_hash,
       scheduled_at, metadata
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13,$14::jsonb)
     RETURNING id`,
    [
      input.organizationId,
      input.clientId,
      input.contractId,
      input.title.trim(),
      contentType,
      contentChannel,
      contentStatus,
      input.caption,
      input.format,
      JSON.stringify(input.mediaAssets),
      input.firstComment?.trim() || null,
      contentHash,
      input.startsAt,
      JSON.stringify({ socialChannel: input.channel, createdByUserId: input.userId, preflightIssues: preflight.issues }),
    ],
  )
  const contentItemId = contentRes.rows[0]?.id
  if (!contentItemId) throw new ApiError(500, 'content_item_insert_failed')

  const calendarRes = await pool.query<{ id: string }>(
    `INSERT INTO public.editorial_calendar_items (
       organization_id, client_id, contract_id, content_item_id, title, channel, status,
       starts_at, responsible_user_id, social_format, media_assets_json, first_comment,
       content_hash, publishing_connection_id, metadata
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14,$15::jsonb)
     RETURNING id`,
    [
      input.organizationId,
      input.clientId,
      input.contractId,
      contentItemId,
      input.title.trim(),
      input.channel,
      input.status,
      input.startsAt,
      input.userId,
      input.format,
      JSON.stringify(input.mediaAssets),
      input.firstComment?.trim() || null,
      contentHash,
      input.publishingConnectionId ?? null,
      JSON.stringify({ caption: input.caption, preflightIssues: preflight.issues }),
    ],
  )

  return {
    calendarItemId: calendarRes.rows[0]?.id || '',
    contentItemId,
    status: input.status,
    contentHash,
    preflight,
  }
}

export async function batchApproveAndSchedulePosts(
  pool: Queryable,
  env: SocialEnv,
  input: {
    organizationId: string
    contractId: string
    actorUserId: string
    items: Array<{ calendarItemId: string; expectedContentHash: string; publishingConnectionId?: string }>
  },
) {
  if (env.META_ORGANIC_PUBLISHING_ENABLED !== true) {
    throw new ApiError(503, 'meta_organic_publishing_disabled')
  }

  const approvedIds: string[] = []
  const rejected: Array<{ calendarItemId: string; reason: string }> = []

  for (const item of input.items) {
    const res = await pool.query<{
      id: string
      status: string
      content_hash: string | null
      content_item_id: string | null
    }>(
      `SELECT id, status, content_hash, content_item_id
       FROM public.editorial_calendar_items
       WHERE id = $1 AND organization_id = $2 AND contract_id = $3
       LIMIT 1`,
      [item.calendarItemId, input.organizationId, input.contractId],
    )
    const row = res.rows[0]
    if (!row) {
      rejected.push({ calendarItemId: item.calendarItemId, reason: 'calendar_item_not_found' })
      continue
    }
    if (row.status === 'published' || row.status === 'cancelled') {
      rejected.push({ calendarItemId: item.calendarItemId, reason: `invalid_status:${row.status}` })
      continue
    }
    if (row.content_hash && row.content_hash !== item.expectedContentHash) {
      rejected.push({ calendarItemId: item.calendarItemId, reason: 'content_hash_mismatch' })
      continue
    }

    await pool.query(
      `UPDATE public.editorial_calendar_items
       SET status = 'scheduled',
           publishing_connection_id = COALESCE($2, publishing_connection_id),
           updated_at = NOW()
       WHERE id = $1`,
      [row.id, item.publishingConnectionId ?? null],
    )
    if (row.content_item_id) {
      await pool.query(
        `UPDATE public.content_items SET status = 'scheduled', updated_at = NOW() WHERE id = $1`,
        [row.content_item_id],
      )
    }
    approvedIds.push(row.id)
  }

  return { approvedCount: approvedIds.length, approvedIds, rejected }
}

export async function cancelOrRescheduleCalendarPost(
  pool: Queryable,
  input: {
    organizationId: string
    calendarItemId: string
    action: 'cancel' | 'reschedule'
    nextStartsAt?: string
  },
) {
  const res = await pool.query<{ id: string; status: string; content_item_id: string | null }>(
    `SELECT id, status, content_item_id
     FROM public.editorial_calendar_items
     WHERE id = $1 AND organization_id = $2
     LIMIT 1`,
    [input.calendarItemId, input.organizationId],
  )
  const row = res.rows[0]
  if (!row) throw new ApiError(404, 'calendar_item_not_found')
  if (row.status === 'published') throw new ApiError(409, 'cannot_modify_published_post')

  if (input.action === 'cancel') {
    await pool.query(
      `UPDATE public.editorial_calendar_items SET status = 'cancelled', updated_at = NOW() WHERE id = $1`,
      [row.id],
    )
    if (row.content_item_id) {
      await pool.query(`UPDATE public.content_items SET status = 'draft', updated_at = NOW() WHERE id = $1`, [row.content_item_id])
    }
    return { calendarItemId: row.id, status: 'cancelled' as const }
  }

  if (!input.nextStartsAt) throw new ApiError(400, 'next_starts_at_required')
  await pool.query(
    `UPDATE public.editorial_calendar_items
     SET starts_at = $2, status = 'scheduled', updated_at = NOW()
     WHERE id = $1`,
    [row.id, input.nextStartsAt],
  )
  if (row.content_item_id) {
    await pool.query(`UPDATE public.content_items SET scheduled_at = $2, status = 'scheduled', updated_at = NOW() WHERE id = $1`, [row.content_item_id, input.nextStartsAt])
  }
  return { calendarItemId: row.id, status: 'scheduled' as const, startsAt: input.nextStartsAt }
}

async function isPublishingBlockedByGovernance(
  pool: Queryable,
  input: { organizationId: string; contractId: string; connectionId: string },
): Promise<{ blocked: boolean; reason?: string }> {
  const killRes = await pool.query<{ id: string }>(
    `SELECT id FROM public.action_engine_kill_switches
     WHERE enabled = TRUE AND (expires_at IS NULL OR expires_at > NOW())
       AND ((scope = 'global' AND organization_id IS NULL) OR (scope = 'organization' AND organization_id = $1))
     LIMIT 1`,
    [input.organizationId],
  )
  if (killRes.rows[0]) return { blocked: true, reason: 'organization_kill_switch_active' }

  const overrideRes = await pool.query<{ paused: boolean; pause_reason: string | null }>(
    `SELECT paused, pause_reason
     FROM public.marketing_account_autonomy_overrides
     WHERE organization_id = $1 AND contract_id = $2 AND account_kind = 'publishing' AND connection_id = $3
     LIMIT 1`,
    [input.organizationId, input.contractId, input.connectionId],
  )
  if (overrideRes.rows[0]?.paused) {
    return { blocked: true, reason: overrideRes.rows[0].pause_reason || 'account_autonomy_paused' }
  }
  return { blocked: false }
}

export async function dispatchDueSocialPosts(
  pool: Queryable,
  env: SocialEnv,
  queue: JobEnqueuer,
  options: { limit?: number } = {},
) {
  if (env.META_ORGANIC_PUBLISHING_ENABLED !== true) {
    return { dispatched: 0, blocked: 0, skipped: 'meta_organic_publishing_disabled' as const }
  }

  const dueRes = await pool.query<{
    id: string
    organization_id: string
    client_id: string
    contract_id: string
    content_item_id: string | null
    channel: string
    publishing_connection_id: string | null
    content_hash: string | null
    starts_at: string | Date
  }>(
    `SELECT e.id, e.organization_id, e.client_id, e.contract_id, e.content_item_id,
            e.channel, e.publishing_connection_id, e.content_hash, e.starts_at
     FROM public.editorial_calendar_items e
     LEFT JOIN public.publishing_runs r ON r.id = e.latest_publishing_run_id
     WHERE e.status = 'scheduled'
       AND e.starts_at <= NOW()
       AND e.publishing_connection_id IS NOT NULL
       AND e.content_item_id IS NOT NULL
       AND (r.id IS NULL OR r.status NOT IN ('queued', 'running', 'succeeded'))
     ORDER BY e.starts_at ASC
     LIMIT $1
     FOR UPDATE OF e SKIP LOCKED`,
    [options.limit ?? 25],
  )

  let dispatched = 0
  let blocked = 0

  for (const row of dueRes.rows) {
    if (!row.publishing_connection_id || !row.content_item_id) continue
    const gov = await isPublishingBlockedByGovernance(pool, {
      organizationId: row.organization_id,
      contractId: row.contract_id,
      connectionId: row.publishing_connection_id,
    })
    if (gov.blocked) {
      blocked += 1
      continue
    }

    const idempotencyKey = `social_schedule:${row.id}:${new Date(row.starts_at).toISOString()}`
    const runRes = await pool.query<{ id: string }>(
      `INSERT INTO public.publishing_runs (
         organization_id, client_id, contract_id, connection_id, content_item_id,
         calendar_item_id, action, status, idempotency_key, request_payload
       ) VALUES ($1,$2,$3,$4,$5,$6,'publish','queued',$7,$8::jsonb)
       ON CONFLICT (connection_id, idempotency_key) DO NOTHING
       RETURNING id`,
      [
        row.organization_id,
        row.client_id,
        row.contract_id,
        row.publishing_connection_id,
        row.content_item_id,
        row.id,
        idempotencyKey,
        JSON.stringify({ expectedContentHash: row.content_hash }),
      ],
    )
    const runId = runRes.rows[0]?.id
    if (!runId) continue

    await pool.query(
      `UPDATE public.editorial_calendar_items SET latest_publishing_run_id = $2, updated_at = NOW() WHERE id = $1`,
      [row.id, runId],
    )

    await queue.add(
      'social.publishPost',
      { organizationId: row.organization_id, publishingRunId: runId, calendarItemId: row.id },
      { jobId: `social-publish-${runId}` },
    )
    dispatched += 1
  }

  return { dispatched, blocked }
}

export async function executeScheduledSocialPost(
  pool: Queryable,
  env: SocialEnv,
  input: {
    organizationId: string
    publishingRunId: string
    calendarItemId: string
    fetcher?: typeof fetch
  },
) {
  if (env.META_ORGANIC_PUBLISHING_ENABLED !== true) {
    return { status: 'skipped' as const, reason: 'meta_organic_publishing_disabled' }
  }

  const runRes = await pool.query<{
    id: string
    organization_id: string
    contract_id: string
    connection_id: string
    content_item_id: string
    status: string
    request_payload: Record<string, unknown>
  }>(
    `SELECT id, organization_id, contract_id, connection_id, content_item_id, status, request_payload
     FROM public.publishing_runs
     WHERE id = $1 AND organization_id = $2
     LIMIT 1`,
    [input.publishingRunId, input.organizationId],
  )
  const run = runRes.rows[0]
  if (!run) throw new ApiError(404, 'publishing_run_not_found')
  if (run.status === 'succeeded') return { status: 'already_succeeded' as const }

  const gov = await isPublishingBlockedByGovernance(pool, {
    organizationId: run.organization_id,
    contractId: run.contract_id,
    connectionId: run.connection_id,
  })
  if (gov.blocked) {
    await pool.query(
      `UPDATE public.publishing_runs SET status = 'blocked', protected_error = $2, updated_at = NOW() WHERE id = $1`,
      [run.id, gov.reason || 'blocked_by_governance'],
    )
    return { status: 'blocked' as const, reason: gov.reason }
  }

  const connRes = await pool.query<Record<string, unknown>>(
    `SELECT * FROM public.publishing_connections WHERE id = $1 AND organization_id = $2 LIMIT 1`,
    [run.connection_id, run.organization_id],
  )
  const connection = connRes.rows[0]
  if (!connection || !connection.token_reference) {
    throw new ApiError(400, 'publishing_connection_missing_token')
  }

  const contentRes = await pool.query<Record<string, unknown>>(
    `SELECT * FROM public.content_items WHERE id = $1 AND organization_id = $2 LIMIT 1`,
    [run.content_item_id, run.organization_id],
  )
  const content = contentRes.rows[0]
  if (!content) throw new ApiError(404, 'content_item_not_found')

  const expectedHash = typeof run.request_payload?.expectedContentHash === 'string'
    ? run.request_payload.expectedContentHash
    : null
  if (expectedHash && typeof content.content_hash === 'string' && content.content_hash !== expectedHash) {
    await pool.query(
      `UPDATE public.publishing_runs SET status = 'blocked', protected_error = 'content_hash_changed_after_approval', updated_at = NOW() WHERE id = $1`,
      [run.id],
    )
    return { status: 'blocked' as const, reason: 'content_hash_changed_after_approval' }
  }

  await pool.query(
    `UPDATE public.publishing_runs SET status = 'running', started_at = NOW(), updated_at = NOW() WHERE id = $1`,
    [run.id],
  )

  try {
    const rawKey = decodeProviderSecretEncryptionKey(env.PROVIDER_SECRET_ENCRYPTION_KEY_B64 || process.env.PROVIDER_SECRET_ENCRYPTION_KEY_B64 || '')
    const secret = await loadProviderSecretFromPool(pool, String(connection.token_reference), rawKey)
    const result = await executeSocialPublishingAction({
      connection,
      content,
      run,
      accessToken: secret.value,
      graphVersion: env.META_GRAPH_VERSION || DEFAULT_SOCIAL_GRAPH_VERSION,
      graphBaseUrl: env.META_GRAPH_BASE_URL,
      intentId: run.id,
      fetcher: input.fetcher,
    })

    await pool.query(
      `UPDATE public.publishing_runs
       SET status = 'succeeded',
           provider_post_id = $2,
           published_url = $3,
           external_asset_id = $4,
           external_parent_id = $5,
           response_payload = $6::jsonb,
           completed_at = NOW(),
           updated_at = NOW()
       WHERE id = $1`,
      [
        run.id,
        result.providerPostId,
        result.publishedUrl ?? null,
        result.externalAssetId ?? null,
        result.externalParentId ?? null,
        JSON.stringify(result.responsePayload),
      ],
    )

    await pool.query(
      `UPDATE public.editorial_calendar_items
       SET status = 'published', latest_publishing_run_id = $2, updated_at = NOW()
       WHERE id = $1`,
      [input.calendarItemId, run.id],
    )

    await pool.query(
      `UPDATE public.content_items
       SET status = 'published',
           published_url = COALESCE($2, published_url),
           published_at = NOW(),
           latest_publishing_run_id = $3,
           updated_at = NOW()
       WHERE id = $1`,
      [run.content_item_id, result.publishedUrl ?? null, run.id],
    )

    await pool.query(
      `UPDATE public.publishing_connections SET last_published_at = NOW(), updated_at = NOW() WHERE id = $1`,
      [run.connection_id],
    )

    return { status: 'succeeded' as const, providerPostId: result.providerPostId, publishedUrl: result.publishedUrl ?? null }
  } catch (error) {
    await pool.query(
      `UPDATE public.publishing_runs
       SET status = 'failed',
           protected_error = $2,
           completed_at = NOW(),
           updated_at = NOW()
       WHERE id = $1`,
      [run.id, error instanceof Error ? error.message.slice(0, 400) : 'social_publish_failed'],
    )
    throw error
  }
}

export async function syncSocialOrganicInsights(
  pool: Queryable,
  env: SocialEnv,
  options: { organizationId?: string; contractId?: string; fetcher?: typeof fetch } = {},
) {
  if (env.META_ORGANIC_PUBLISHING_ENABLED !== true) {
    return { accountsSynced: 0, postsSynced: 0, failed: 0, skipped: 'meta_organic_publishing_disabled' as const }
  }

  const graphVersion = env.META_GRAPH_VERSION || DEFAULT_SOCIAL_GRAPH_VERSION
  const rawKey = decodeProviderSecretEncryptionKey(env.PROVIDER_SECRET_ENCRYPTION_KEY_B64 || process.env.PROVIDER_SECRET_ENCRYPTION_KEY_B64 || '')

  const connRes = await pool.query<{
    id: string
    organization_id: string
    contract_id: string
    provider: 'meta_facebook' | 'meta_instagram'
    provider_asset_id: string | null
    token_reference: string | null
  }>(
    `SELECT id, organization_id, contract_id, provider, provider_asset_id, token_reference
     FROM public.publishing_connections
     WHERE provider IN ('meta_facebook', 'meta_instagram')
       AND status = 'connected'
       AND token_reference IS NOT NULL
       AND provider_asset_id IS NOT NULL
       AND ($1::uuid IS NULL OR organization_id = $1::uuid)
       AND ($2::uuid IS NULL OR contract_id = $2::uuid)
     LIMIT 100`,
    [options.organizationId ?? null, options.contractId ?? null],
  )

  let accountsSynced = 0
  let postsSynced = 0
  let failed = 0
  const metricDate = new Date().toISOString().slice(0, 10)

  for (const conn of connRes.rows) {
    if (!conn.token_reference || !conn.provider_asset_id) continue
    try {
      const secret = await loadProviderSecretFromPool(pool, conn.token_reference, rawKey)
      const acctMetrics = conn.provider === 'meta_instagram'
        ? await fetchInstagramAccountInsightsV25({
            instagramAccountId: conn.provider_asset_id,
            accessToken: secret.value,
            graphVersion,
            graphBaseUrl: env.META_GRAPH_BASE_URL,
            fetcher: options.fetcher,
          })
        : await fetchFacebookPageInsightsV25({
            pageId: conn.provider_asset_id,
            accessToken: secret.value,
            graphVersion,
            graphBaseUrl: env.META_GRAPH_BASE_URL,
            fetcher: options.fetcher,
          })

      await pool.query(
        `INSERT INTO public.social_account_metrics_daily (
           organization_id, contract_id, publishing_connection_id, provider, metric_date,
           views, reach, accounts_engaged, total_interactions, follower_count, follows_delta, raw_metrics
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)
         ON CONFLICT (publishing_connection_id, metric_date) DO UPDATE SET
           views = EXCLUDED.views,
           reach = EXCLUDED.reach,
           accounts_engaged = EXCLUDED.accounts_engaged,
           total_interactions = EXCLUDED.total_interactions,
           follower_count = EXCLUDED.follower_count,
           follows_delta = EXCLUDED.follows_delta,
           raw_metrics = EXCLUDED.raw_metrics,
           updated_at = NOW()`,
        [
          conn.organization_id,
          conn.contract_id,
          conn.id,
          conn.provider,
          metricDate,
          acctMetrics.views,
          acctMetrics.reach,
          acctMetrics.accountsEngaged,
          acctMetrics.totalInteractions,
          acctMetrics.followerCount,
          acctMetrics.followsDelta,
          JSON.stringify(acctMetrics.rawMetrics),
        ],
      )
      accountsSynced += 1

      const runsRes = await pool.query<{
        id: string
        content_item_id: string
        calendar_item_id: string | null
        provider_post_id: string
        social_format: string | null
      }>(
        `SELECT r.id, r.content_item_id, r.calendar_item_id, r.provider_post_id, c.social_format
         FROM public.publishing_runs r
         LEFT JOIN public.content_items c ON c.id = r.content_item_id
         WHERE r.connection_id = $1 AND r.status = 'succeeded'
           AND r.provider_post_id IS NOT NULL
           AND r.completed_at >= NOW() - INTERVAL '90 days'
         ORDER BY r.completed_at DESC
         LIMIT 30`,
        [conn.id],
      )

      for (const run of runsRes.rows) {
        try {
          const postMetrics = conn.provider === 'meta_instagram'
            ? await fetchInstagramMediaInsightsV25({
                mediaId: run.provider_post_id,
                accessToken: secret.value,
                isReels: run.social_format === 'reels',
                graphVersion,
                graphBaseUrl: env.META_GRAPH_BASE_URL,
                fetcher: options.fetcher,
              })
            : await fetchFacebookPostInsightsV25({
                postId: run.provider_post_id,
                accessToken: secret.value,
                graphVersion,
                graphBaseUrl: env.META_GRAPH_BASE_URL,
                fetcher: options.fetcher,
              })

          const denominator = Math.max(1, postMetrics.reach || postMetrics.views)
          const engagementRate = Number(((postMetrics.totalInteractions / denominator) * 100).toFixed(4))

          await pool.query(
            `INSERT INTO public.social_post_metrics_snapshots (
               organization_id, contract_id, publishing_connection_id, publishing_run_id,
               content_item_id, calendar_item_id, provider, external_post_id,
               views, reach, likes, comments, shares, saved, total_interactions,
               engagement_rate, avg_watch_time_ms, raw_metrics
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb)`,
            [
              conn.organization_id,
              conn.contract_id,
              conn.id,
              run.id,
              run.content_item_id,
              run.calendar_item_id,
              conn.provider,
              run.provider_post_id,
              postMetrics.views,
              postMetrics.reach,
              postMetrics.likes,
              postMetrics.comments,
              postMetrics.shares,
              postMetrics.saved,
              postMetrics.totalInteractions,
              engagementRate,
              postMetrics.avgWatchTimeMs,
              JSON.stringify(postMetrics.rawMetrics),
            ],
          )
          postsSynced += 1
        } catch {
          failed += 1
        }
      }
    } catch {
      failed += 1
    }
  }

  return { accountsSynced, postsSynced, failed }
}

export const MIN_TOTAL_POSTS_FOR_BEST_SLOTS = 10
export const MIN_POSTS_PER_SLOT_FOR_RECOMMENDATION = 3

export async function getSocialInsightsDashboard(
  pool: Queryable,
  input: { organizationId: string; contractId: string; days: number },
) {
  const days = Math.min(90, Math.max(7, input.days || 30))

  const accountSummaryRes = await pool.query<{
    total_views: string
    total_reach: string
    total_accounts_engaged: string
    total_interactions: string
    latest_followers: string
    follows_delta: string
  }>(
    `SELECT COALESCE(SUM(views), 0)::TEXT AS total_views,
            COALESCE(SUM(reach), 0)::TEXT AS total_reach,
            COALESCE(SUM(accounts_engaged), 0)::TEXT AS total_accounts_engaged,
            COALESCE(SUM(total_interactions), 0)::TEXT AS total_interactions,
            COALESCE(MAX(follower_count), 0)::TEXT AS latest_followers,
            COALESCE(SUM(follows_delta), 0)::TEXT AS follows_delta
     FROM public.social_account_metrics_daily
     WHERE organization_id = $1 AND contract_id = $2
       AND metric_date >= CURRENT_DATE - ($3::INT - 1)`,
    [input.organizationId, input.contractId, days],
  )

  const topPostsRes = await pool.query<{
    external_post_id: string
    provider: string
    title: string | null
    published_url: string | null
    social_format: string | null
    views: number
    reach: number
    likes: number
    comments: number
    shares: number
    saved: number
    total_interactions: number
    engagement_rate: string
    snapshot_at: string | Date
  }>(
    `SELECT DISTINCT ON (s.external_post_id)
            s.external_post_id, s.provider, c.title, c.published_url, c.social_format,
            s.views, s.reach, s.likes, s.comments, s.shares, s.saved,
            s.total_interactions, s.engagement_rate::TEXT, s.snapshot_at
     FROM public.social_post_metrics_snapshots s
     LEFT JOIN public.content_items c ON c.id = s.content_item_id
     WHERE s.organization_id = $1 AND s.contract_id = $2
       AND s.snapshot_at >= NOW() - make_interval(days => $3)
     ORDER BY s.external_post_id, s.snapshot_at DESC`,
    [input.organizationId, input.contractId, days],
  )

  const heatmapRes = await pool.query<{
    day_of_week: number
    hour_of_day: number
    avg_engagement: string
    post_count: string
  }>(
    `WITH latest_snapshots AS (
       SELECT DISTINCT ON (s.external_post_id)
              s.external_post_id, s.calendar_item_id, s.engagement_rate
       FROM public.social_post_metrics_snapshots s
       WHERE s.organization_id = $1 AND s.contract_id = $2
         AND s.snapshot_at >= NOW() - make_interval(days => $3)
       ORDER BY s.external_post_id, s.snapshot_at DESC
     )
     SELECT EXTRACT(DOW FROM e.starts_at)::INT AS day_of_week,
            EXTRACT(HOUR FROM e.starts_at)::INT AS hour_of_day,
            COALESCE(AVG(ls.engagement_rate), 0)::TEXT AS avg_engagement,
            COUNT(DISTINCT ls.external_post_id)::TEXT AS post_count
     FROM latest_snapshots ls
     JOIN public.editorial_calendar_items e ON e.id = ls.calendar_item_id
     GROUP BY 1, 2
     HAVING COUNT(DISTINCT ls.external_post_id) >= $4
     ORDER BY AVG(ls.engagement_rate) DESC, COUNT(DISTINCT ls.external_post_id) DESC
     LIMIT 12`,
    [input.organizationId, input.contractId, days, MIN_POSTS_PER_SLOT_FOR_RECOMMENDATION],
  )

  const sum = accountSummaryRes.rows[0]
  const topPosts = topPostsRes.rows
    .map(row => ({
      externalPostId: row.external_post_id,
      provider: row.provider,
      title: row.title || 'Post publicado',
      publishedUrl: row.published_url,
      socialFormat: row.social_format || 'feed_image',
      views: Number(row.views),
      reach: Number(row.reach),
      likes: Number(row.likes),
      comments: Number(row.comments),
      shares: Number(row.shares),
      saved: Number(row.saved),
      totalInteractions: Number(row.total_interactions),
      engagementRate: Number(row.engagement_rate),
      snapshotAt: new Date(row.snapshot_at).toISOString(),
    }))
    .sort((a, b) => b.totalInteractions - a.totalInteractions)

  const totalViews = Number(sum?.total_views ?? 0)
  const totalReach = Number(sum?.total_reach ?? 0)
  const totalInteractions = Number(sum?.total_interactions ?? 0)
  const avgEngagementRate = topPosts.length > 0
    ? Number((topPosts.reduce((acc, item) => acc + item.engagementRate, 0) / topPosts.length).toFixed(2))
    : totalReach > 0 ? Number(((totalInteractions / totalReach) * 100).toFixed(2)) : 0

  const totalMeasuredPosts = topPosts.length
  const qualifiedSlots = heatmapRes.rows
    .map(row => ({
      dayOfWeek: Number(row.day_of_week),
      hourOfDay: Number(row.hour_of_day),
      avgEngagementRate: Number(Number(row.avg_engagement).toFixed(2)),
      postCount: Number(row.post_count),
    }))
    .filter(slot => slot.postCount >= MIN_POSTS_PER_SLOT_FOR_RECOMMENDATION)

  const hasSufficientSample =
    totalMeasuredPosts >= MIN_TOTAL_POSTS_FOR_BEST_SLOTS && qualifiedSlots.length > 0

  return {
    days,
    kpis: {
      views: totalViews,
      reach: totalReach,
      accountsEngaged: Number(sum?.total_accounts_engaged ?? 0),
      totalInteractions,
      avgEngagementRate,
      saved: topPosts.reduce((acc, item) => acc + item.saved, 0),
      shares: topPosts.reduce((acc, item) => acc + item.shares, 0),
      followers: Number(sum?.latest_followers ?? 0),
      followsDelta: Number(sum?.follows_delta ?? 0),
    },
    topPosts: topPosts.slice(0, 15),
    bestSlots: hasSufficientSample ? qualifiedSlots : [],
    bestSlotsMeta: {
      totalMeasuredPosts,
      minTotalPostsRequired: MIN_TOTAL_POSTS_FOR_BEST_SLOTS,
      minPostsPerSlotRequired: MIN_POSTS_PER_SLOT_FOR_RECOMMENDATION,
      hasSufficientSample,
    },
  }
}
