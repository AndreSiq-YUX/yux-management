import { randomUUID } from 'node:crypto'
import type pg from 'pg'
import type { AppEnv } from '../../config/env.js'
import { ApiError } from '../../http/errors.js'
import {
  DEFAULT_META_ADS_GRAPH_VERSION,
  createMetaSplitTest,
  executeProviderAdapter,
  fetchMetaAccountCampaigns,
  fetchMetaInsightsBreakdown,
  type MetaInsightsDatePreset,
  type MetaSplitTestCellInput,
} from '../../lib/edge-compat/adsProvider.js'
import {
  decodeProviderSecretEncryptionKey,
  loadProviderSecretFromPool,
} from '../../lib/edge-compat/providerSecrets.js'

type Queryable = Pick<pg.Pool, 'query'>

type MetaAdsEnv = Pick<
  AppEnv,
  | 'META_ADS_LIVE_MUTATIONS_ENABLED'
  | 'META_GRAPH_VERSION'
  | 'META_GRAPH_BASE_URL'
  | 'PROVIDER_SECRET_ENCRYPTION_KEY_B64'
>

function resolveEncryptionKey(env: MetaAdsEnv) {
  return decodeProviderSecretEncryptionKey(env.PROVIDER_SECRET_ENCRYPTION_KEY_B64 || process.env.PROVIDER_SECRET_ENCRYPTION_KEY_B64 || '')
}

async function loadActiveMetaAdsConnection(
  pool: Queryable,
  input: { organizationId: string; contractId: string; connectionId?: string },
) {
  const res = await pool.query<{
    id: string
    provider_account_id: string | null
    token_reference: string | null
    status: string
    default_page_id: string | null
    default_instagram_actor_id: string | null
    default_pixel_id: string | null
    asset_metadata: Record<string, unknown> | null
  }>(
    `SELECT id, provider_account_id, token_reference, status,
            default_page_id, default_instagram_actor_id, default_pixel_id, asset_metadata
     FROM public.ad_provider_connections
     WHERE organization_id = $1 AND provider = 'meta'
       AND ($2::uuid IS NULL OR contract_id = $2::uuid)
       AND ($3::uuid IS NULL OR id = $3::uuid)
       AND status IN ('connected', 'stale')
       AND token_reference IS NOT NULL
     ORDER BY updated_at DESC
     LIMIT 1`,
    [input.organizationId, input.contractId, input.connectionId ?? null],
  )
  const conn = res.rows[0]
  if (!conn || !conn.token_reference || !conn.provider_account_id) {
    throw new ApiError(400, 'meta_ads_connection_not_ready')
  }
  return conn
}

export async function syncMetaAccountCampaigns(
  pool: Queryable,
  env: MetaAdsEnv,
  input: {
    organizationId: string
    clientId: string
    contractId: string
    connectionId?: string
    fetcher?: typeof fetch
  },
) {
  const conn = await loadActiveMetaAdsConnection(pool, input)
  const rawKey = resolveEncryptionKey(env)
  const secret = await loadProviderSecretFromPool(pool, conn.token_reference!, rawKey)
  const graphVersion = env.META_GRAPH_VERSION || DEFAULT_META_ADS_GRAPH_VERSION

  const remoteCampaigns = await fetchMetaAccountCampaigns({
    adAccountId: conn.provider_account_id!,
    accessToken: secret.value,
    graphVersion,
    graphBaseUrl: env.META_GRAPH_BASE_URL,
    fetcher: input.fetcher,
  })

  const adAccountRes = await pool.query<{ id: string }>(
    `SELECT id FROM public.ad_accounts WHERE provider = 'meta' AND external_account_id = $1 LIMIT 1`,
    [conn.provider_account_id!.replace(/^act_/, '')],
  )
  const adAccountId = adAccountRes.rows[0]?.id ?? null

  let synced = 0
  for (const remote of remoteCampaigns) {
    const lifecycle = remote.effectiveStatus === 'ACTIVE'
      ? 'active'
      : remote.effectiveStatus === 'ARCHIVED' || remote.effectiveStatus === 'DELETED'
        ? 'archived'
        : 'paused'
    const legacyStatus = lifecycle === 'active' ? 'ACTIVE' : 'PAUSED'

    const existing = await pool.query<{ id: string }>(
      `SELECT id FROM public.campaigns
       WHERE organization_id = $1 AND contract_id = $2 AND provider = 'meta'
         AND (external_id = $3 OR name = $4)
       LIMIT 1`,
      [input.organizationId, input.contractId, remote.externalCampaignId, remote.name],
    )

    if (existing.rows[0]) {
      await pool.query(
        `UPDATE public.campaigns
         SET name = $2,
             objective = $3,
             lifecycle_status = $4,
             status = $5,
             daily_budget = COALESCE($6, daily_budget),
             total_budget = COALESCE($7, total_budget),
             external_id = $8,
             provider_connection_id = COALESCE(provider_connection_id, $9),
             ad_account_id = COALESCE(ad_account_id, $10),
             updated_at = NOW()
         WHERE id = $1`,
        [
          existing.rows[0].id,
          remote.name,
          remote.objective,
          lifecycle,
          legacyStatus,
          remote.dailyBudgetBrl,
          remote.lifetimeBudgetBrl,
          remote.externalCampaignId,
          conn.id,
          adAccountId,
        ],
      )
    } else {
      await pool.query(
        `INSERT INTO public.campaigns (
           organization_id, client_id, contract_id, provider_connection_id, ad_account_id,
           name, platform, provider, objective, status, lifecycle_status,
           daily_budget, total_budget, budget, external_id, start_date
         ) VALUES ($1,$2,$3,$4,$5,$6,'META','meta',$7,$8,$9,$10,$11,$12,$13,CURRENT_DATE)`,
        [
          input.organizationId,
          input.clientId,
          input.contractId,
          conn.id,
          adAccountId,
          remote.name,
          remote.objective,
          legacyStatus,
          lifecycle,
          remote.dailyBudgetBrl ?? 0,
          remote.lifetimeBudgetBrl ?? remote.dailyBudgetBrl ?? 0,
          remote.lifetimeBudgetBrl ?? remote.dailyBudgetBrl ?? 0,
          remote.externalCampaignId,
        ],
      )
    }
    synced += 1
  }

  await pool.query(
    `UPDATE public.ad_provider_connections SET last_sync_at = NOW(), updated_at = NOW() WHERE id = $1`,
    [conn.id],
  )

  return { synced, totalRemote: remoteCampaigns.length, connectionId: conn.id }
}

export async function syncMetaAccountInsights(
  pool: Queryable,
  env: MetaAdsEnv,
  input: {
    organizationId: string
    contractId: string
    datePreset: MetaInsightsDatePreset
    connectionId?: string
    fetcher?: typeof fetch
  },
) {
  const conn = await loadActiveMetaAdsConnection(pool, input)
  const rawKey = resolveEncryptionKey(env)
  const secret = await loadProviderSecretFromPool(pool, conn.token_reference!, rawKey)
  const graphVersion = env.META_GRAPH_VERSION || DEFAULT_META_ADS_GRAPH_VERSION
  const actId = conn.provider_account_id!

  const [accountRows, campaignRows, adsetRows, adRows] = await Promise.all([
    fetchMetaInsightsBreakdown({ objectId: actId, accessToken: secret.value, level: 'account', datePreset: input.datePreset, graphVersion, graphBaseUrl: env.META_GRAPH_BASE_URL, fetcher: input.fetcher }).catch(() => []),
    fetchMetaInsightsBreakdown({ objectId: actId, accessToken: secret.value, level: 'campaign', datePreset: input.datePreset, graphVersion, graphBaseUrl: env.META_GRAPH_BASE_URL, fetcher: input.fetcher }).catch(() => []),
    fetchMetaInsightsBreakdown({ objectId: actId, accessToken: secret.value, level: 'adset', datePreset: input.datePreset, graphVersion, graphBaseUrl: env.META_GRAPH_BASE_URL, fetcher: input.fetcher }).catch(() => []),
    fetchMetaInsightsBreakdown({ objectId: actId, accessToken: secret.value, level: 'ad', datePreset: input.datePreset, graphVersion, graphBaseUrl: env.META_GRAPH_BASE_URL, fetcher: input.fetcher }).catch(() => []),
  ])

  let campaignSnapshotsWritten = 0
  for (const row of campaignRows) {
    const campRes = await pool.query<{ id: string }>(
      `SELECT id FROM public.campaigns WHERE organization_id = $1 AND external_id = $2 LIMIT 1`,
      [input.organizationId, row.externalObjectId],
    )
    const campaignId = campRes.rows[0]?.id
    if (!campaignId) continue

    // Canonical campaign-level snapshot in existing campaign_metric_snapshots.
    await pool.query(
      `INSERT INTO public.campaign_metric_snapshots (
         campaign_id, spend, impressions, clicks, leads, attributed_revenue, raw_metrics
       ) VALUES ($1,$2,$3,$4,$5,0,$6::jsonb)`,
      [campaignId, row.spend, row.impressions, row.clicks, row.leads, JSON.stringify({ datePreset: input.datePreset, ...row.raw })],
    )
    await pool.query(
      `UPDATE public.campaigns
       SET spent = $2, impressions = $3, clicks = $4, leads = $5,
           cpl = CASE WHEN $5 > 0 THEN ROUND(($2::numeric / $5::numeric), 2) ELSE 0 END,
           updated_at = NOW()
       WHERE id = $1`,
      [campaignId, row.spend, row.impressions, row.clicks, row.leads],
    )
    campaignSnapshotsWritten += 1
  }

  let breakdownSnapshotsWritten = 0
  const breakdownRows = [...accountRows, ...adsetRows, ...adRows]
  for (const row of breakdownRows) {
    if (row.level === 'campaign') continue
    await pool.query(
      `INSERT INTO public.ad_insights_snapshots (
         organization_id, contract_id, provider_connection_id, provider, level,
         external_object_id, object_name, date_start, date_stop,
         spend, impressions, clicks, leads, ctr, cpc, cpm, frequency, purchase_roas, metrics_json
       ) VALUES ($1,$2,$3,'meta',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb)
       ON CONFLICT (organization_id, provider, level, external_object_id, date_start, date_stop) DO UPDATE SET
         object_name = EXCLUDED.object_name,
         spend = EXCLUDED.spend,
         impressions = EXCLUDED.impressions,
         clicks = EXCLUDED.clicks,
         leads = EXCLUDED.leads,
         ctr = EXCLUDED.ctr,
         cpc = EXCLUDED.cpc,
         cpm = EXCLUDED.cpm,
         frequency = EXCLUDED.frequency,
         purchase_roas = EXCLUDED.purchase_roas,
         metrics_json = EXCLUDED.metrics_json,
         synced_at = NOW()`,
      [
        input.organizationId,
        input.contractId,
        conn.id,
        row.level,
        row.externalObjectId,
        row.objectName,
        row.dateStart,
        row.dateStop,
        row.spend,
        row.impressions,
        row.clicks,
        row.leads,
        row.ctr,
        row.cpc,
        row.cpm,
        row.frequency,
        row.purchaseRoas,
        JSON.stringify(row.raw),
      ],
    )
    breakdownSnapshotsWritten += 1
  }

  await pool.query(
    `UPDATE public.ad_provider_connections SET last_sync_at = NOW(), updated_at = NOW() WHERE id = $1`,
    [conn.id],
  )

  return {
    datePreset: input.datePreset,
    campaignSnapshotsWritten,
    breakdownSnapshotsWritten,
  }
}

export async function executeMetaCampaignPortalAction(
  pool: Queryable,
  env: MetaAdsEnv,
  input: {
    organizationId: string
    contractId: string
    userId: string
    campaignId: string
    action: 'pause_campaign' | 'activate_campaign' | 'update_budget'
    nextDailyBudgetBrl?: number
    fetcher?: typeof fetch
  },
) {
  if (env.META_ADS_LIVE_MUTATIONS_ENABLED !== true) {
    throw new ApiError(503, 'meta_ads_live_mutations_disabled')
  }

  // Check Org Kill Switch before any live Meta Ads mutation.
  const killRes = await pool.query<{ id: string }>(
    `SELECT id FROM public.action_engine_kill_switches
     WHERE enabled = TRUE AND (expires_at IS NULL OR expires_at > NOW())
       AND ((scope = 'global' AND organization_id IS NULL) OR (scope = 'organization' AND organization_id = $1))
     LIMIT 1`,
    [input.organizationId],
  )
  if (killRes.rows[0]) throw new ApiError(403, 'organization_kill_switch_active')

  const campRes = await pool.query<{
    id: string
    provider_connection_id: string | null
    external_id: string | null
    daily_budget: string | null
  }>(
    `SELECT id, provider_connection_id, external_id, daily_budget::TEXT
     FROM public.campaigns
     WHERE id = $1 AND organization_id = $2 AND contract_id = $3 AND provider = 'meta'
     LIMIT 1`,
    [input.campaignId, input.organizationId, input.contractId],
  )
  const campaign = campRes.rows[0]
  if (!campaign) throw new ApiError(404, 'campaign_not_found')
  if (!campaign.external_id) throw new ApiError(400, 'campaign_not_synced_to_meta')

  const conn = await loadActiveMetaAdsConnection(pool, {
    organizationId: input.organizationId,
    contractId: input.contractId,
    connectionId: campaign.provider_connection_id ?? undefined,
  })

  // Check Account Pause override.
  const overrideRes = await pool.query<{ paused: boolean }>(
    `SELECT paused FROM public.marketing_account_autonomy_overrides
     WHERE organization_id = $1 AND contract_id = $2 AND account_kind = 'ads' AND connection_id = $3
     LIMIT 1`,
    [input.organizationId, input.contractId, conn.id],
  )
  if (overrideRes.rows[0]?.paused) throw new ApiError(403, 'account_autonomy_paused')

  if (input.action === 'update_budget') {
    const current = Number(campaign.daily_budget || 0)
    const next = Number(input.nextDailyBudgetBrl || 0)
    if (!Number.isFinite(next) || next <= 0) throw new ApiError(400, 'invalid_daily_budget')
    if (current > 0 && Math.abs(next - current) / current > 0.200001) {
      throw new ApiError(400, 'campaign_budget_adjustment_exceeds_20pct_ceiling')
    }
  }

  const rawKey = resolveEncryptionKey(env)
  const secret = await loadProviderSecretFromPool(pool, conn.token_reference!, rawKey)
  const localMutationId = randomUUID()
  const graphVersion = env.META_GRAPH_VERSION || DEFAULT_META_ADS_GRAPH_VERSION

  let externalAdSetId: string | undefined
  if (input.action === 'update_budget') {
    const adsetRes = await pool.query<{ external_id: string | null }>(
      `SELECT external_id FROM public.campaign_ad_sets WHERE campaign_id = $1 AND external_id IS NOT NULL ORDER BY updated_at DESC LIMIT 1`,
      [campaign.id],
    )
    externalAdSetId = adsetRes.rows[0]?.external_id ?? undefined
    if (!externalAdSetId) throw new ApiError(400, 'campaign_adset_external_id_missing')
  }

  const adapterRes = await executeProviderAdapter({
    provider: 'meta',
    action: input.action,
    localMutationId,
    requestPayload: {
      accessToken: secret.value,
      adAccountId: conn.provider_account_id!,
      externalCampaignId: campaign.external_id,
      externalAdSetId,
      dailyBudget: input.nextDailyBudgetBrl,
      graphVersion,
      graphBaseUrl: env.META_GRAPH_BASE_URL,
    },
    fetcher: input.fetcher,
  })

  // Record every mutation in ad_provider_mutation_runs using existing 0100 + 0141 columns & action CHECK.
  await pool.query(
    `INSERT INTO public.ad_provider_mutation_runs (
       organization_id, provider_connection_id, campaign_id, provider, action, status,
       idempotency_key, requested_by, external_account_id, external_ad_set_id, external_ad_id,
       provider_reference, request_payload, response_payload, protected_error, started_at, completed_at
     ) VALUES ($1,$2,$3,'meta',$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13::jsonb,$14,NOW(),NOW())
     ON CONFLICT (idempotency_key) DO NOTHING`,
    [
      input.organizationId,
      conn.id,
      campaign.id,
      input.action,
      adapterRes.status,
      adapterRes.idempotencyKey,
      input.userId,
      conn.provider_account_id,
      externalAdSetId ?? adapterRes.externalAdSetId ?? null,
      adapterRes.externalAdId ?? null,
      adapterRes.externalCampaignId ?? campaign.external_id,
      JSON.stringify({ requestedAction: input.action, nextDailyBudgetBrl: input.nextDailyBudgetBrl ?? null }),
      JSON.stringify(adapterRes.payload),
      adapterRes.protectedError ?? null,
    ],
  )

  if (adapterRes.status !== 'succeeded') {
    throw new ApiError(502, adapterRes.protectedError || 'meta_ads_mutation_failed')
  }

  if (input.action === 'pause_campaign') {
    await pool.query(
      `UPDATE public.campaigns SET lifecycle_status = 'paused', status = 'PAUSED', updated_at = NOW() WHERE id = $1`,
      [campaign.id],
    )
  } else if (input.action === 'activate_campaign') {
    await pool.query(
      `UPDATE public.campaigns SET lifecycle_status = 'active', status = 'ACTIVE', updated_at = NOW() WHERE id = $1`,
      [campaign.id],
    )
  } else if (input.action === 'update_budget' && input.nextDailyBudgetBrl) {
    await pool.query(
      `UPDATE public.campaigns SET daily_budget = $2, updated_at = NOW() WHERE id = $1`,
      [campaign.id, input.nextDailyBudgetBrl],
    )
    if (externalAdSetId) {
      await pool.query(
        `UPDATE public.campaign_ad_sets SET daily_budget = $2, updated_at = NOW() WHERE campaign_id = $1 AND external_id = $3`,
        [campaign.id, input.nextDailyBudgetBrl, externalAdSetId],
      )
    }
  }

  return {
    campaignId: campaign.id,
    action: input.action,
    status: adapterRes.status,
  }
}

export async function launchMetaAbSplitTest(
  pool: Queryable,
  env: MetaAdsEnv,
  input: {
    organizationId: string
    contractId: string
    userId: string
    campaignId: string
    businessId?: string
    experimentName: string
    description?: string
    startTimeIso: string
    endTimeIso: string
    cells: MetaSplitTestCellInput[]
    fetcher?: typeof fetch
  },
) {
  if (env.META_ADS_LIVE_MUTATIONS_ENABLED !== true) {
    throw new ApiError(503, 'meta_ads_live_mutations_disabled')
  }

  const killRes = await pool.query<{ id: string }>(
    `SELECT id FROM public.action_engine_kill_switches
     WHERE enabled = TRUE AND (expires_at IS NULL OR expires_at > NOW())
       AND ((scope = 'global' AND organization_id IS NULL) OR (scope = 'organization' AND organization_id = $1))
     LIMIT 1`,
    [input.organizationId],
  )
  if (killRes.rows[0]) throw new ApiError(403, 'organization_kill_switch_active')

  const campRes = await pool.query<{
    id: string
    provider_connection_id: string | null
    external_id: string | null
  }>(
    `SELECT id, provider_connection_id, external_id
     FROM public.campaigns
     WHERE id = $1 AND organization_id = $2 AND contract_id = $3 AND provider = 'meta'
     LIMIT 1`,
    [input.campaignId, input.organizationId, input.contractId],
  )
  const campaign = campRes.rows[0]
  if (!campaign) throw new ApiError(404, 'campaign_not_found')

  const conn = await loadActiveMetaAdsConnection(pool, {
    organizationId: input.organizationId,
    contractId: input.contractId,
    connectionId: campaign.provider_connection_id ?? undefined,
  })

  const overrideRes = await pool.query<{ paused: boolean }>(
    `SELECT paused FROM public.marketing_account_autonomy_overrides
     WHERE organization_id = $1 AND contract_id = $2 AND account_kind = 'ads' AND connection_id = $3
     LIMIT 1`,
    [input.organizationId, input.contractId, conn.id],
  )
  if (overrideRes.rows[0]?.paused) throw new ApiError(403, 'account_autonomy_paused')

  const businessId = input.businessId?.trim() || (typeof conn.asset_metadata?.businessId === 'string' ? conn.asset_metadata.businessId.trim() : '')
  if (!businessId) throw new ApiError(400, 'meta_business_id_required_for_split_test')

  const startMs = Date.parse(input.startTimeIso)
  const endMs = Date.parse(input.endTimeIso)
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs - startMs < 86_400_000) {
    throw new ApiError(400, 'ab_test_window_must_be_at_least_24h')
  }

  const rawKey = resolveEncryptionKey(env)
  const secret = await loadProviderSecretFromPool(pool, conn.token_reference!, rawKey)
  const graphVersion = env.META_GRAPH_VERSION || DEFAULT_META_ADS_GRAPH_VERSION
  const idempotencyKey = `meta_split_test:${campaign.id}:${randomUUID()}`

  const study = await createMetaSplitTest({
    businessId,
    name: input.experimentName,
    description: input.description,
    startTimeUnix: Math.floor(startMs / 1000),
    endTimeUnix: Math.floor(endMs / 1000),
    cells: input.cells,
    accessToken: secret.value,
    graphVersion,
    graphBaseUrl: env.META_GRAPH_BASE_URL,
    intentId: idempotencyKey,
    fetcher: input.fetcher,
  })

  const firstAdSetId = study.cells[0]?.adsets?.[0] ?? null
  await pool.query(
    `INSERT INTO public.ad_provider_mutation_runs (
       organization_id, provider_connection_id, campaign_id, provider, action, status,
       idempotency_key, requested_by, external_account_id, external_ad_set_id,
       provider_reference, request_payload, response_payload, started_at, completed_at
     ) VALUES ($1,$2,$3,'meta','create_campaign','succeeded',$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,NOW(),NOW())
     ON CONFLICT (idempotency_key) DO NOTHING`,
    [
      input.organizationId,
      conn.id,
      campaign.id,
      idempotencyKey,
      input.userId,
      conn.provider_account_id,
      firstAdSetId,
      study.adStudyId,
      JSON.stringify({
        requestedAction: 'launch_split_test',
        businessId,
        experimentName: input.experimentName,
        cells: study.cells,
      }),
      JSON.stringify(study.raw),
    ],
  )

  return {
    campaignId: campaign.id,
    adStudyId: study.adStudyId,
    cells: study.cells,
    status: 'launched' as const,
  }
}

export async function getMetaAdsBreakdown(
  pool: Queryable,
  input: { organizationId: string; contractId: string; days: number },
) {
  const days = Math.min(90, Math.max(1, input.days || 7))
  const res = await pool.query<{
    level: string
    external_object_id: string
    object_name: string | null
    date_start: string
    date_stop: string
    spend: string
    impressions: number
    clicks: number
    leads: number
    ctr: string
    cpc: string
    cpm: string
    frequency: string
    purchase_roas: string
    synced_at: string | Date
  }>(
    `SELECT level, external_object_id, object_name, date_start::TEXT, date_stop::TEXT,
            spend::TEXT, impressions, clicks, leads, ctr::TEXT, cpc::TEXT, cpm::TEXT,
            frequency::TEXT, purchase_roas::TEXT, synced_at
     FROM public.ad_insights_snapshots
     WHERE organization_id = $1 AND contract_id = $2
       AND date_stop >= CURRENT_DATE - ($3::INT - 1)
     ORDER BY synced_at DESC, spend DESC
     LIMIT 100`,
    [input.organizationId, input.contractId, days],
  )

  return res.rows.map(row => ({
    level: row.level,
    externalObjectId: row.external_object_id,
    objectName: row.object_name,
    dateStart: row.date_start,
    dateStop: row.date_stop,
    spend: Number(row.spend),
    impressions: Number(row.impressions),
    clicks: Number(row.clicks),
    leads: Number(row.leads),
    ctr: Number(row.ctr),
    cpc: Number(row.cpc),
    cpm: Number(row.cpm),
    frequency: Number(row.frequency),
    purchaseRoas: Number(row.purchase_roas),
    syncedAt: new Date(row.synced_at).toISOString(),
  }))
}
