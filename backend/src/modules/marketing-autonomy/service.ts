import type pg from 'pg'
import {
  DEFAULT_BRAND_GUARDRAILS,
  DEFAULT_CIRCUIT_BREAKERS,
  DEFAULT_EDITORIAL_GUARDRAILS,
  DEFAULT_FINANCIAL_GUARDRAILS,
  MARKETING_CAPABILITY_CATALOG,
  PRESET_METADATA,
  buildDefaultMatrixForPreset,
  sanitizeMatrixForCatalog,
  type AccountAutonomyOverride,
  type AutonomyPreset,
  type BrandGuardrails,
  type CircuitBreakerGuardrails,
  type EditorialGuardrails,
  type FinancialGuardrails,
  type MarketingAutonomyProfile,
  type MatrixState,
} from './catalog.js'

type Queryable = Pick<pg.Pool, 'query'>

function mergeFinancial(raw: Partial<FinancialGuardrails> | null | undefined): FinancialGuardrails {
  const merged = { ...DEFAULT_FINANCIAL_GUARDRAILS, ...(raw ?? {}) }
  return {
    maxDailySpendBrl: Math.max(0, Number(merged.maxDailySpendBrl) || 0),
    maxMonthlySpendBrl: Math.max(0, Number(merged.maxMonthlySpendBrl) || 0),
    maxSingleCampaignDailyBrl: Math.max(0, Number(merged.maxSingleCampaignDailyBrl) || 0),
    // Respect structural 20% ceiling in campaigns/commands.ts:71 and campaign-optimization.ts:74.
    maxBudgetIncreasePct24h: Math.min(20, Math.max(1, Number(merged.maxBudgetIncreasePct24h) || 15)),
    dualApprovalThresholdBrl: Math.max(0, Number(merged.dualApprovalThresholdBrl) || 0),
    requireValidTracking: Boolean(merged.requireValidTracking),
  }
}

function mergeEditorial(raw: Partial<EditorialGuardrails> | null | undefined): EditorialGuardrails {
  const merged = { ...DEFAULT_EDITORIAL_GUARDRAILS, ...(raw ?? {}) }
  return {
    maxPostsPerDay: Math.min(25, Math.max(1, Number(merged.maxPostsPerDay) || 2)),
    maxPostsPerWeek: Math.min(100, Math.max(1, Number(merged.maxPostsPerWeek) || 7)),
    minHoursBetweenPosts: Math.min(72, Math.max(0, Number(merged.minHoursBetweenPosts) || 4)),
    quietHoursStart: typeof merged.quietHoursStart === 'string' && /^\d{2}:\d{2}$/.test(merged.quietHoursStart) ? merged.quietHoursStart : '22:00',
    quietHoursEnd: typeof merged.quietHoursEnd === 'string' && /^\d{2}:\d{2}$/.test(merged.quietHoursEnd) ? merged.quietHoursEnd : '07:00',
    timezone: typeof merged.timezone === 'string' && merged.timezone.trim() ? merged.timezone.trim() : 'America/Sao_Paulo',
    allowedDaysOfWeek: Array.isArray(merged.allowedDaysOfWeek)
      ? merged.allowedDaysOfWeek.filter(d => Number.isInteger(d) && d >= 0 && d <= 6)
      : DEFAULT_EDITORIAL_GUARDRAILS.allowedDaysOfWeek,
    allowedFormats: Array.isArray(merged.allowedFormats) && merged.allowedFormats.length > 0
      ? merged.allowedFormats
      : DEFAULT_EDITORIAL_GUARDRAILS.allowedFormats,
  }
}

function mergeBrand(raw: Partial<BrandGuardrails> | null | undefined): BrandGuardrails {
  const merged = { ...DEFAULT_BRAND_GUARDRAILS, ...(raw ?? {}) }
  const cleanList = (list: unknown) =>
    Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).map(item => item.trim()) : []
  return {
    forbiddenTerms: cleanList(merged.forbiddenTerms),
    sensitiveTopics: cleanList(merged.sensitiveTopics),
    requiredDisclaimers: cleanList(merged.requiredDisclaimers),
    downgradeOnWarning: Boolean(merged.downgradeOnWarning),
    requireValidMediaRatio: Boolean(merged.requireValidMediaRatio),
  }
}

function mergeBreakers(raw: Partial<CircuitBreakerGuardrails> | null | undefined): CircuitBreakerGuardrails {
  const merged = { ...DEFAULT_CIRCUIT_BREAKERS, ...(raw ?? {}) }
  return {
    pauseOnTrackingLossHours: Math.max(1, Number(merged.pauseOnTrackingLossHours) || 6),
    maxConsecutiveApiErrors: Math.max(1, Number(merged.maxConsecutiveApiErrors) || 3),
    pauseOnDisapprovedAd: Boolean(merged.pauseOnDisapprovedAd),
    maxCpaSpikePct: Math.max(5, Number(merged.maxCpaSpikePct) || 50),
    digestFrequency: merged.digestFrequency === 'realtime' || merged.digestFrequency === 'weekly' ? merged.digestFrequency : 'daily',
  }
}

export async function getMarketingAutonomyState(
  pool: Queryable,
  input: { organizationId: string; clientId: string; contractId: string },
) {
  const profileRes = await pool.query<{
    autonomy_preset: AutonomyPreset
    capability_matrix: Record<string, MatrixState>
    financial_guardrails: Partial<FinancialGuardrails>
    editorial_guardrails: Partial<EditorialGuardrails>
    brand_guardrails: Partial<BrandGuardrails>
    circuit_breakers: Partial<CircuitBreakerGuardrails>
    updated_at: string | Date
  }>(
    `SELECT autonomy_preset, capability_matrix, financial_guardrails, editorial_guardrails,
            brand_guardrails, circuit_breakers, updated_at
     FROM public.marketing_autonomy_profiles
     WHERE contract_id = $1 AND organization_id = $2
     LIMIT 1`,
    [input.contractId, input.organizationId],
  )

  const row = profileRes.rows[0]
  const preset: AutonomyPreset = row?.autonomy_preset ?? 'L2'
  const profile: MarketingAutonomyProfile = {
    organizationId: input.organizationId,
    clientId: input.clientId,
    contractId: input.contractId,
    autonomyPreset: preset,
    capabilityMatrix: row
      ? sanitizeMatrixForCatalog(preset, row.capability_matrix)
      : buildDefaultMatrixForPreset(preset),
    financialGuardrails: mergeFinancial(row?.financial_guardrails),
    editorialGuardrails: mergeEditorial(row?.editorial_guardrails),
    brandGuardrails: mergeBrand(row?.brand_guardrails),
    circuitBreakers: mergeBreakers(row?.circuit_breakers),
    updatedAt: row?.updated_at ? new Date(row.updated_at).toISOString() : null,
  }

  const overridesRes = await pool.query<{
    id: string
    account_kind: 'ads' | 'publishing'
    connection_id: string
    paused: boolean
    pause_reason: string | null
    paused_at: string | Date | null
    autonomy_preset_cap: AutonomyPreset | null
    capability_overrides: Record<string, MatrixState>
  }>(
    `SELECT id, account_kind, connection_id, paused, pause_reason, paused_at,
            autonomy_preset_cap, capability_overrides
     FROM public.marketing_account_autonomy_overrides
     WHERE contract_id = $1 AND organization_id = $2
     ORDER BY updated_at DESC`,
    [input.contractId, input.organizationId],
  )

  const killRes = await pool.query<{ id: string; reason: string; activated_at: string | Date }>(
    `SELECT id, reason, activated_at
     FROM public.action_engine_kill_switches
     WHERE organization_id = $1 AND scope = 'organization' AND enabled = TRUE
       AND (expires_at IS NULL OR expires_at > NOW())
     ORDER BY activated_at DESC
     LIMIT 1`,
    [input.organizationId],
  )

  const auditRes = await pool.query<{
    id: string
    event_type: string
    target_scope: string
    target_id: string | null
    reason: string | null
    created_at: string | Date
  }>(
    `SELECT id, event_type, target_scope, target_id, reason, created_at
     FROM public.marketing_autonomy_audit_log
     WHERE organization_id = $1 AND (contract_id = $2 OR contract_id IS NULL)
     ORDER BY created_at DESC
     LIMIT 20`,
    [input.organizationId, input.contractId],
  )

  const activeKill = killRes.rows[0]
  return {
    profile,
    accountOverrides: overridesRes.rows.map((item): AccountAutonomyOverride => ({
      id: item.id,
      accountKind: item.account_kind,
      connectionId: item.connection_id,
      paused: Boolean(item.paused),
      pauseReason: item.pause_reason,
      pausedAt: item.paused_at ? new Date(item.paused_at).toISOString() : null,
      autonomyPresetCap: item.autonomy_preset_cap,
      capabilityOverrides: item.capability_overrides ?? {},
    })),
    organizationKillSwitch: {
      active: Boolean(activeKill),
      reason: activeKill?.reason ?? null,
      activatedAt: activeKill?.activated_at ? new Date(activeKill.activated_at).toISOString() : null,
    },
    presets: PRESET_METADATA,
    catalog: MARKETING_CAPABILITY_CATALOG,
    auditLog: auditRes.rows.map(item => ({
      id: item.id,
      eventType: item.event_type,
      targetScope: item.target_scope,
      targetId: item.target_id,
      reason: item.reason,
      createdAt: new Date(item.created_at).toISOString(),
    })),
  }
}

export async function upsertMarketingAutonomyProfile(
  pool: Queryable,
  input: {
    organizationId: string
    clientId: string
    contractId: string
    actorUserId: string
    autonomyPreset: AutonomyPreset
    capabilityMatrix?: Record<string, MatrixState>
    financialGuardrails?: Partial<FinancialGuardrails>
    editorialGuardrails?: Partial<EditorialGuardrails>
    brandGuardrails?: Partial<BrandGuardrails>
    circuitBreakers?: Partial<CircuitBreakerGuardrails>
    reason?: string
  },
) {
  const before = await getMarketingAutonomyState(pool, {
    organizationId: input.organizationId,
    clientId: input.clientId,
    contractId: input.contractId,
  })

  const capabilityMatrix = sanitizeMatrixForCatalog(input.autonomyPreset, input.capabilityMatrix)
  const financialGuardrails = mergeFinancial(input.financialGuardrails ?? before.profile.financialGuardrails)
  const editorialGuardrails = mergeEditorial(input.editorialGuardrails ?? before.profile.editorialGuardrails)
  const brandGuardrails = mergeBrand(input.brandGuardrails ?? before.profile.brandGuardrails)
  const circuitBreakers = mergeBreakers(input.circuitBreakers ?? before.profile.circuitBreakers)

  await pool.query(
    `INSERT INTO public.marketing_autonomy_profiles (
       organization_id, client_id, contract_id, autonomy_preset, capability_matrix,
       financial_guardrails, editorial_guardrails, brand_guardrails, circuit_breakers, updated_by
     ) VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb,$8::jsonb,$9::jsonb,$10)
     ON CONFLICT (contract_id) DO UPDATE SET
       autonomy_preset = EXCLUDED.autonomy_preset,
       capability_matrix = EXCLUDED.capability_matrix,
       financial_guardrails = EXCLUDED.financial_guardrails,
       editorial_guardrails = EXCLUDED.editorial_guardrails,
       brand_guardrails = EXCLUDED.brand_guardrails,
       circuit_breakers = EXCLUDED.circuit_breakers,
       updated_by = EXCLUDED.updated_by,
       updated_at = NOW()`,
    [
      input.organizationId,
      input.clientId,
      input.contractId,
      input.autonomyPreset,
      JSON.stringify(capabilityMatrix),
      JSON.stringify(financialGuardrails),
      JSON.stringify(editorialGuardrails),
      JSON.stringify(brandGuardrails),
      JSON.stringify(circuitBreakers),
      input.actorUserId,
    ],
  )

  await pool.query(
    `INSERT INTO public.marketing_autonomy_audit_log (
       organization_id, contract_id, actor_user_id, event_type, target_scope,
       target_id, before_state, after_state, reason
     ) VALUES ($1,$2,$3,'profile_updated','contract',$2::text,$4::jsonb,$5::jsonb,$6)`,
    [
      input.organizationId,
      input.contractId,
      input.actorUserId,
      JSON.stringify({ preset: before.profile.autonomyPreset, financial: before.profile.financialGuardrails }),
      JSON.stringify({ preset: input.autonomyPreset, financial: financialGuardrails }),
      input.reason?.trim() || `Perfil atualizado para ${input.autonomyPreset}`,
    ],
  )

  return getMarketingAutonomyState(pool, {
    organizationId: input.organizationId,
    clientId: input.clientId,
    contractId: input.contractId,
  })
}

export async function upsertAccountAutonomyOverride(
  pool: Queryable,
  input: {
    organizationId: string
    contractId: string
    actorUserId: string
    accountKind: 'ads' | 'publishing'
    connectionId: string
    paused: boolean
    pauseReason?: string | null
    autonomyPresetCap?: AutonomyPreset | null
    capabilityOverrides?: Record<string, MatrixState>
  },
) {
  const sanitizedOverrides: Record<string, MatrixState> = {}
  for (const [key, value] of Object.entries(input.capabilityOverrides ?? {})) {
    const cap = MARKETING_CAPABILITY_CATALOG.find(item => item.key === key)
    if (!cap) continue
    if (cap.effect === 'destructive') {
      sanitizedOverrides[key] = 'blocked'
    } else if (cap.allowedStates.includes(value)) {
      sanitizedOverrides[key] = value
    }
  }

  await pool.query(
    `INSERT INTO public.marketing_account_autonomy_overrides (
       organization_id, contract_id, account_kind, connection_id, paused,
       pause_reason, paused_by, paused_at, autonomy_preset_cap, capability_overrides, updated_by
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11)
     ON CONFLICT (contract_id, account_kind, connection_id) DO UPDATE SET
       paused = EXCLUDED.paused,
       pause_reason = EXCLUDED.pause_reason,
       paused_by = EXCLUDED.paused_by,
       paused_at = EXCLUDED.paused_at,
       autonomy_preset_cap = EXCLUDED.autonomy_preset_cap,
       capability_overrides = EXCLUDED.capability_overrides,
       updated_by = EXCLUDED.updated_by,
       updated_at = NOW()`,
    [
      input.organizationId,
      input.contractId,
      input.accountKind,
      input.connectionId,
      input.paused,
      input.paused ? (input.pauseReason?.trim() || 'Pausado pelo cliente') : null,
      input.paused ? input.actorUserId : null,
      input.paused ? new Date().toISOString() : null,
      input.autonomyPresetCap ?? null,
      JSON.stringify(sanitizedOverrides),
      input.actorUserId,
    ],
  )

  await pool.query(
    `INSERT INTO public.marketing_autonomy_audit_log (
       organization_id, contract_id, actor_user_id, event_type, target_scope,
       target_id, before_state, after_state, reason
     ) VALUES ($1,$2,$3,$4,'account',$5,'{}'::jsonb,$6::jsonb,$7)`,
    [
      input.organizationId,
      input.contractId,
      input.actorUserId,
      input.paused ? 'account_paused' : 'account_override_updated',
      `${input.accountKind}:${input.connectionId}`,
      JSON.stringify({ paused: input.paused, autonomyPresetCap: input.autonomyPresetCap ?? null }),
      input.pauseReason?.trim() || (input.paused ? 'Conta pausada manualmente' : 'Override de conta atualizado'),
    ],
  )

  return {
    accountKind: input.accountKind,
    connectionId: input.connectionId,
    paused: input.paused,
    autonomyPresetCap: input.autonomyPresetCap ?? null,
    capabilityOverrides: sanitizedOverrides,
  }
}

export async function setOrganizationMarketingKillSwitch(
  pool: Queryable,
  input: {
    organizationId: string
    contractId?: string
    actorUserId: string
    enabled: boolean
    reason: string
  },
) {
  const cleanReason = input.reason.trim() || (input.enabled ? 'Kill switch acionado pelo cliente' : 'Agentes IA retomados pelo cliente')

  // Deactivate any currently active organization kill switch rows first.
  await pool.query(
    `UPDATE public.action_engine_kill_switches
     SET enabled = FALSE, deactivated_by = $2, deactivated_at = NOW(), deactivation_reason = $3
     WHERE organization_id = $1 AND scope = 'organization' AND enabled = TRUE`,
    [input.organizationId, input.actorUserId, cleanReason],
  )

  if (input.enabled) {
    // Strictly uses existing scope = 'organization' CHECK value in action_engine_kill_switches.
    await pool.query(
      `INSERT INTO public.action_engine_kill_switches (
         organization_id, scope, enabled, reason, activated_by
       ) VALUES ($1, 'organization', TRUE, $2, $3)`,
      [input.organizationId, cleanReason, input.actorUserId],
    )
  }

  await pool.query(
    `INSERT INTO public.marketing_autonomy_audit_log (
       organization_id, contract_id, actor_user_id, event_type, target_scope,
       target_id, before_state, after_state, reason
     ) VALUES ($1,$2,$3,$4,'organization',$1::text,'{}'::jsonb,$5::jsonb,$6)`,
    [
      input.organizationId,
      input.contractId ?? null,
      input.actorUserId,
      input.enabled ? 'organization_kill_switch_activated' : 'organization_kill_switch_deactivated',
      JSON.stringify({ active: input.enabled }),
      cleanReason,
    ],
  )

  return { active: input.enabled, reason: cleanReason }
}
