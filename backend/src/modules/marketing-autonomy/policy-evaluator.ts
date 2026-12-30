import {
  evaluateAutonomousPreflight,
  type AutonomousPreflightDecision,
  type AutonomyUsageSnapshot,
} from '../action-engine/autonomous-preflight.js'
import { resolveCapabilityDecision, type CapabilityDecision } from '../action-engine/capability-policy.js'
import type { CapabilityRegistry } from '../action-engine/capability-registry.js'
import type { AutonomyEnvelope, AutonomyGrant, MissionMode } from '../action-engine/types.js'
import {
  CAPABILITY_DESCRIPTOR_BY_KEY,
  MARKETING_CAPABILITY_CATALOG,
  PRESET_MISSION_MODE,
  buildDefaultMatrixForPreset,
  sanitizeMatrixForCatalog,
  strictestMatrixState,
  strictestPreset,
  type AccountAutonomyOverride,
  type AutonomyPreset,
  type BrandGuardrails,
  type CircuitBreakerGuardrails,
  type EditorialGuardrails,
  type FinancialGuardrails,
  type MarketingAutonomyProfile,
  type MatrixState,
} from './catalog.js'

export interface MarketingActionContext {
  capabilityKey: string
  actorPermissions: readonly string[]
  requiredConnectionsHealthy?: boolean
  legalOrConsentAllowed?: boolean
  globalKillSwitch?: boolean
  organizationKillSwitch?: boolean
  packKillSwitch?: boolean
  capabilityKillSwitch?: boolean
  activeGrant?: AutonomyGrant | null
  usage?: AutonomyUsageSnapshot
  // Paid media runtime values
  projectedDailySpendBrl?: number
  currentDailySpendBrl?: number
  currentMonthlySpendBrl?: number
  budgetDeltaPct24h?: number
  trackingValid?: boolean
  // Editorial runtime values
  postsTodayCount?: number
  postsThisWeekCount?: number
  hoursSinceLastPost?: number
  scheduledLocalTimeHHMM?: string
  scheduledDayOfWeek?: number
  socialFormat?: 'feed_image' | 'feed_text' | 'carousel' | 'reels' | 'story'
  mediaAspectRatioValid?: boolean
  // Brand & content text
  contentText?: string
  // Circuit breaker signals
  trackingLossHours?: number
  consecutiveApiErrors?: number
  disapprovedAdsCount?: number
  cpaSpikePct?: number
  now?: Date
}

export interface MarketingPolicyEvaluation {
  effectivePreset: AutonomyPreset
  missionMode: MissionMode
  effectiveMatrixState: MatrixState
  capabilityDecision: CapabilityDecision
  preflightDecision?: AutonomousPreflightDecision
  finalOutcome: 'allow_autonomous' | 'allow_draft' | 'requires_approval' | 'pause_containment' | 'deny' | 'unavailable'
  reasons: string[]
  downgradedByGuardrail: boolean
  relaxedDefaultAlwaysApproval: boolean
}

export function buildMissionAndGrantEnvelopes(input: {
  profile: MarketingAutonomyProfile
  accountOverride?: AccountAutonomyOverride | null
  expiresAt: string
  maxHumanHours?: string
}): {
  effectivePreset: AutonomyPreset
  missionMode: MissionMode
  missionEnvelope: AutonomyEnvelope
  grantEnvelope: AutonomyEnvelope | null
  effectiveMatrix: Record<string, MatrixState>
} {
  const effectivePreset = input.accountOverride?.autonomyPresetCap
    ? strictestPreset(input.profile.autonomyPreset, input.accountOverride.autonomyPresetCap)
    : input.profile.autonomyPreset

  const contractMatrix = sanitizeMatrixForCatalog(input.profile.autonomyPreset, input.profile.capabilityMatrix)
  const capPresetMatrix = buildDefaultMatrixForPreset(effectivePreset)
  const effectiveMatrix: Record<string, MatrixState> = {}

  for (const descriptor of MARKETING_CAPABILITY_CATALOG) {
    let state = strictestMatrixState(contractMatrix[descriptor.key] ?? 'blocked', capPresetMatrix[descriptor.key] ?? 'blocked')
    const accountOverrideState = input.accountOverride?.capabilityOverrides?.[descriptor.key]
    if (accountOverrideState && descriptor.allowedStates.includes(accountOverrideState)) {
      state = strictestMatrixState(state, accountOverrideState)
    }
    if (descriptor.effect === 'destructive') {
      state = 'blocked'
    }
    effectiveMatrix[descriptor.key] = state
  }

  const missionMode = PRESET_MISSION_MODE[effectivePreset]

  // Critical invariant (autonomy-grants.ts:36-38):
  // missionEnvelope.allowedCapabilityKeys MUST include ALL non-blocked capabilities
  // so sensitive L3 actions are NOT denied as capability_outside_autonomy_envelope,
  // while grantEnvelope.allowedCapabilityKeys lists ONLY auto_with_guardrails capabilities
  // so autonomous-preflight.ts:51-55 routes sensitive L3 actions cleanly to 'approval'.
  const allNonBlockedKeys = MARKETING_CAPABILITY_CATALOG
    .filter(item => effectiveMatrix[item.key] !== 'blocked')
    .map(item => item.key)

  const autoKeys = MARKETING_CAPABILITY_CATALOG
    .filter(item => effectiveMatrix[item.key] === 'auto_with_guardrails' && item.effect !== 'destructive')
    .map(item => item.key)

  const approvalKeys = MARKETING_CAPABILITY_CATALOG
    .filter(item => effectiveMatrix[item.key] === 'requires_approval')
    .map(item => item.key)

  const maxCost = String(Math.max(0, input.profile.financialGuardrails.maxMonthlySpendBrl))
  const allowedModules = ['marketing_studio', 'campaigns', 'campaign_launch_agent', 'campaign_optimization_agent']

  const missionEnvelope: AutonomyEnvelope = {
    mode: missionMode,
    allowedModules,
    allowedCapabilityKeys: allNonBlockedKeys,
    maxTotalCostBrl: maxCost,
    maxHumanHours: input.maxHumanHours ?? '40',
    expiresAt: input.expiresAt,
    alwaysRequireApprovalFor: approvalKeys,
  }

  const grantEnvelope: AutonomyEnvelope | null = missionMode === 'autonomous'
    ? {
        mode: 'autonomous',
        allowedModules,
        allowedCapabilityKeys: autoKeys,
        maxTotalCostBrl: maxCost,
        maxHumanHours: input.maxHumanHours ?? '40',
        expiresAt: input.expiresAt,
        alwaysRequireApprovalFor: approvalKeys,
      }
    : null

  return {
    effectivePreset,
    missionMode,
    missionEnvelope,
    grantEnvelope,
    effectiveMatrix,
  }
}

export function evaluateBrandGuardrails(
  guardrails: BrandGuardrails,
  input: { contentText?: string; mediaAspectRatioValid?: boolean },
): { warnings: string[] } {
  const warnings: string[] = []
  const normalized = (input.contentText || '').toLowerCase()

  if (normalized) {
    for (const term of guardrails.forbiddenTerms) {
      const clean = term.trim().toLowerCase()
      if (clean && normalized.includes(clean)) {
        warnings.push(`brand_forbidden_term:${term.trim()}`)
      }
    }
    for (const topic of guardrails.sensitiveTopics) {
      const clean = topic.trim().toLowerCase()
      if (clean && normalized.includes(clean)) {
        warnings.push(`brand_sensitive_topic:${topic.trim()}`)
      }
    }
    for (const disclaimer of guardrails.requiredDisclaimers) {
      const clean = disclaimer.trim().toLowerCase()
      if (clean && !normalized.includes(clean)) {
        warnings.push(`brand_missing_disclaimer:${disclaimer.trim()}`)
      }
    }
  }

  if (guardrails.requireValidMediaRatio && input.mediaAspectRatioValid === false) {
    warnings.push('brand_invalid_media_aspect_ratio')
  }

  return { warnings }
}

function evaluateFinancialGuardrails(
  guardrails: FinancialGuardrails,
  input: MarketingActionContext,
): { hardViolations: string[]; softApprovalReasons: string[] } {
  const hardViolations: string[] = []
  const softApprovalReasons: string[] = []
  const projectedDaily = input.projectedDailySpendBrl ?? 0
  const currentDaily = input.currentDailySpendBrl ?? 0
  const currentMonthly = input.currentMonthlySpendBrl ?? 0

  if (projectedDaily > 0 && projectedDaily > guardrails.maxSingleCampaignDailyBrl) {
    hardViolations.push('financial_single_campaign_daily_cap_exceeded')
  }
  if (projectedDaily > 0 && currentDaily + projectedDaily > guardrails.maxDailySpendBrl) {
    hardViolations.push('financial_daily_spend_cap_exceeded')
  }
  if (projectedDaily > 0 && currentMonthly + projectedDaily > guardrails.maxMonthlySpendBrl) {
    hardViolations.push('financial_monthly_spend_cap_exceeded')
  }
  if (input.budgetDeltaPct24h !== undefined) {
    const cappedLimit = Math.min(20, Math.max(0.01, guardrails.maxBudgetIncreasePct24h))
    if (input.budgetDeltaPct24h > cappedLimit) {
      hardViolations.push('financial_budget_increase_pct_exceeded')
    }
  }
  if (guardrails.requireValidTracking && input.trackingValid === false) {
    hardViolations.push('financial_tracking_invalid')
  }
  if (projectedDaily > 0 && projectedDaily >= guardrails.dualApprovalThresholdBrl) {
    softApprovalReasons.push('financial_dual_approval_threshold_reached')
  }

  return { hardViolations, softApprovalReasons }
}

function isTimeInQuietHours(hhmm: string, quietStart: string, quietEnd: string): boolean {
  const parse = (value: string) => {
    const [h, m] = value.split(':').map(Number)
    return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null
  }
  const current = parse(hhmm)
  const start = parse(quietStart)
  const end = parse(quietEnd)
  if (current === null || start === null || end === null) return false
  if (start <= end) return current >= start && current < end
  // Overnight quiet window (e.g. 22:00 -> 07:00)
  return current >= start || current < end
}

function evaluateEditorialGuardrails(
  guardrails: EditorialGuardrails,
  input: MarketingActionContext,
): { hardViolations: string[]; softApprovalReasons: string[] } {
  const hardViolations: string[] = []
  const softApprovalReasons: string[] = []

  if (input.postsTodayCount !== undefined && input.postsTodayCount >= guardrails.maxPostsPerDay) {
    hardViolations.push('editorial_daily_post_cap_reached')
  }
  if (input.postsThisWeekCount !== undefined && input.postsThisWeekCount >= guardrails.maxPostsPerWeek) {
    hardViolations.push('editorial_weekly_post_cap_reached')
  }
  if (input.hoursSinceLastPost !== undefined && input.hoursSinceLastPost < guardrails.minHoursBetweenPosts) {
    softApprovalReasons.push('editorial_min_spacing_not_met')
  }
  if (input.scheduledLocalTimeHHMM && isTimeInQuietHours(input.scheduledLocalTimeHHMM, guardrails.quietHoursStart, guardrails.quietHoursEnd)) {
    softApprovalReasons.push('editorial_quiet_hours_violation')
  }
  if (input.scheduledDayOfWeek !== undefined && !guardrails.allowedDaysOfWeek.includes(input.scheduledDayOfWeek)) {
    softApprovalReasons.push('editorial_day_of_week_not_allowed')
  }
  if (input.socialFormat && !guardrails.allowedFormats.includes(input.socialFormat)) {
    softApprovalReasons.push(`editorial_format_requires_approval:${input.socialFormat}`)
  }

  return { hardViolations, softApprovalReasons }
}

function evaluateCircuitBreakers(
  breakers: CircuitBreakerGuardrails,
  input: MarketingActionContext,
): string[] {
  const tripped: string[] = []
  if (input.trackingLossHours !== undefined && input.trackingLossHours >= breakers.pauseOnTrackingLossHours) {
    tripped.push('circuit_breaker_tracking_loss')
  }
  if (input.consecutiveApiErrors !== undefined && input.consecutiveApiErrors >= breakers.maxConsecutiveApiErrors) {
    tripped.push('circuit_breaker_consecutive_api_errors')
  }
  if (breakers.pauseOnDisapprovedAd && (input.disapprovedAdsCount ?? 0) > 0) {
    tripped.push('circuit_breaker_disapproved_ad')
  }
  if (input.cpaSpikePct !== undefined && input.cpaSpikePct >= breakers.maxCpaSpikePct) {
    tripped.push('circuit_breaker_cpa_spike')
  }
  return tripped
}

export function evaluateMarketingCapabilityPolicy(input: {
  registry: CapabilityRegistry
  profile: MarketingAutonomyProfile
  accountOverride?: AccountAutonomyOverride | null
  context: MarketingActionContext
}): MarketingPolicyEvaluation {
  const now = input.context.now ?? new Date()
  const descriptor = CAPABILITY_DESCRIPTOR_BY_KEY.get(input.context.capabilityKey)
  const capabilityDef = input.registry.get(input.context.capabilityKey, 1)

  const {
    effectivePreset,
    missionMode,
    missionEnvelope,
    effectiveMatrix,
  } = buildMissionAndGrantEnvelopes({
    profile: input.profile,
    accountOverride: input.accountOverride,
    expiresAt: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString(),
  })

  const effectiveMatrixState: MatrixState = effectiveMatrix[input.context.capabilityKey] ?? 'blocked'
  const accountPaused = Boolean(input.accountOverride?.paused)
  const reasons: string[] = []

  if (accountPaused) {
    reasons.push(input.accountOverride?.pauseReason ? `account_paused:${input.accountOverride.pauseReason}` : 'account_paused')
  }

  // Evaluate guardrails only when the capability is external and eligible for autonomous execution.
  let downgradedByGuardrail = false
  let hardGuardrailPause = false
  if (effectiveMatrixState === 'auto_with_guardrails' && capabilityDef?.effect === 'external') {
    const breakerTrips = evaluateCircuitBreakers(input.profile.circuitBreakers, input.context)
    if (breakerTrips.length > 0) {
      hardGuardrailPause = true
      reasons.push(...breakerTrips)
    }

    if (descriptor?.domain === 'paid_media') {
      const fin = evaluateFinancialGuardrails(input.profile.financialGuardrails, input.context)
      if (fin.hardViolations.length > 0) {
        hardGuardrailPause = true
        reasons.push(...fin.hardViolations)
      }
      if (fin.softApprovalReasons.length > 0) {
        downgradedByGuardrail = true
        reasons.push(...fin.softApprovalReasons)
      }
    }

    if (descriptor?.domain === 'social_organic') {
      const ed = evaluateEditorialGuardrails(input.profile.editorialGuardrails, input.context)
      if (ed.hardViolations.length > 0) {
        hardGuardrailPause = true
        reasons.push(...ed.hardViolations)
      }
      if (ed.softApprovalReasons.length > 0) {
        downgradedByGuardrail = true
        reasons.push(...ed.softApprovalReasons)
      }
    }

    const brand = evaluateBrandGuardrails(input.profile.brandGuardrails, {
      contentText: input.context.contentText,
      mediaAspectRatioValid: input.context.mediaAspectRatioValid,
    })
    if (brand.warnings.length > 0 && input.profile.brandGuardrails.downgradeOnWarning) {
      downgradedByGuardrail = true
      reasons.push(...brand.warnings)
    }
  }

  const effectiveEnabled = effectiveMatrixState !== 'blocked' && !accountPaused
  const relaxedDefaultAlwaysApproval = Boolean(
    missionMode === 'autonomous'
    && effectiveMatrixState === 'auto_with_guardrails'
    && !downgradedByGuardrail
    && capabilityDef?.approval === 'always'
    && capabilityDef?.effect !== 'destructive',
  )

  const approvalOverride: 'never' | 'always' | null = !effectiveEnabled
    ? null
    : effectiveMatrixState === 'requires_approval' || downgradedByGuardrail
      ? 'always'
      : effectiveMatrixState === 'auto_with_guardrails' && capabilityDef?.effect !== 'destructive'
        ? 'never'
        : null

  const activeGrant = input.context.activeGrant ?? null
  const capabilityDecision = resolveCapabilityDecision({
    capability: capabilityDef
      ? {
          key: capabilityDef.key,
          approval: capabilityDef.approval,
          effect: capabilityDef.effect,
          supportsModes: capabilityDef.supportsModes,
          requiredPermissions: capabilityDef.requiredPermissions,
        }
      : undefined,
    policy: {
      enabled: effectiveEnabled,
      killSwitch: accountPaused,
      approvalOverride,
    },
    globalKillSwitch: Boolean(input.context.globalKillSwitch),
    organizationKillSwitch: Boolean(input.context.organizationKillSwitch),
    packKillSwitch: Boolean(input.context.packKillSwitch),
    capabilityKillSwitch: Boolean(input.context.capabilityKillSwitch || accountPaused),
    requiredConnectionsHealthy: input.context.requiredConnectionsHealthy ?? true,
    legalOrConsentAllowed: input.context.legalOrConsentAllowed ?? true,
    budgetAvailable: true,
    missionMode,
    missionActive: true,
    autonomyGrantRequired: missionMode === 'autonomous' && capabilityDef?.effect === 'external',
    autonomyGrantActive: Boolean(activeGrant && activeGrant.status === 'active'),
    autonomyGrantExpiresAt: activeGrant?.expiresAt,
    envelopeExpiresAt: missionEnvelope.expiresAt,
    now,
    actorPermissions: input.context.actorPermissions,
    capabilityAllowedByEnvelope: missionEnvelope.allowedCapabilityKeys.includes(input.context.capabilityKey),
    alwaysRequireApprovalFor: [
      ...missionEnvelope.alwaysRequireApprovalFor,
      ...(downgradedByGuardrail ? [input.context.capabilityKey] : []),
    ],
  })

  if (capabilityDecision.outcome === 'unavailable') {
    reasons.push(capabilityDecision.reason)
    return {
      effectivePreset,
      missionMode,
      effectiveMatrixState,
      capabilityDecision,
      finalOutcome: 'unavailable',
      reasons,
      downgradedByGuardrail,
      relaxedDefaultAlwaysApproval,
    }
  }

  if (capabilityDecision.outcome === 'deny') {
    reasons.push(capabilityDecision.reason)
    return {
      effectivePreset,
      missionMode,
      effectiveMatrixState,
      capabilityDecision,
      finalOutcome: 'deny',
      reasons,
      downgradedByGuardrail,
      relaxedDefaultAlwaysApproval,
    }
  }

  if (hardGuardrailPause) {
    return {
      effectivePreset,
      missionMode,
      effectiveMatrixState,
      capabilityDecision,
      finalOutcome: 'pause_containment',
      reasons,
      downgradedByGuardrail,
      relaxedDefaultAlwaysApproval,
    }
  }

  // Run real evaluateAutonomousPreflight when in autonomous mode (L3/L4) for external effects.
  let preflightDecision: AutonomousPreflightDecision | undefined
  if (missionMode === 'autonomous' && capabilityDef && capabilityDef.effect === 'external') {
    preflightDecision = evaluateAutonomousPreflight({
      missionMode,
      grant: activeGrant,
      usage: input.context.usage ?? {
        costBrl: String(input.context.currentMonthlySpendBrl ?? 0),
        humanMinutes: '0',
        externalContacts: 0,
        capabilityCounts: {},
        unresolvedExternalEffects: 0,
      },
      capability: {
        key: capabilityDef.key,
        effect: capabilityDef.effect,
        requiredModules: capabilityDef.requiredModules,
      },
      projected: {
        costBrl: String(input.context.projectedDailySpendBrl ?? 0),
      },
      now,
    })

    if (preflightDecision.outcome === 'pause') {
      reasons.push(preflightDecision.reason)
      return {
        effectivePreset,
        missionMode,
        effectiveMatrixState,
        capabilityDecision,
        preflightDecision,
        finalOutcome: 'pause_containment',
        reasons,
        downgradedByGuardrail,
        relaxedDefaultAlwaysApproval,
      }
    }
    if (preflightDecision.outcome === 'deny') {
      reasons.push(preflightDecision.reason)
      return {
        effectivePreset,
        missionMode,
        effectiveMatrixState,
        capabilityDecision,
        preflightDecision,
        finalOutcome: 'deny',
        reasons,
        downgradedByGuardrail,
        relaxedDefaultAlwaysApproval,
      }
    }
    if (preflightDecision.outcome === 'approval') {
      reasons.push(preflightDecision.reason)
      return {
        effectivePreset,
        missionMode,
        effectiveMatrixState,
        capabilityDecision,
        preflightDecision,
        finalOutcome: 'requires_approval',
        reasons,
        downgradedByGuardrail,
        relaxedDefaultAlwaysApproval: false,
      }
    }
  }

  if (capabilityDecision.requiresApproval) {
    reasons.push(capabilityDecision.reason)
    return {
      effectivePreset,
      missionMode,
      effectiveMatrixState,
      capabilityDecision,
      preflightDecision,
      finalOutcome: 'requires_approval',
      reasons,
      downgradedByGuardrail,
      relaxedDefaultAlwaysApproval: false,
    }
  }

  if (capabilityDef?.effect === 'draft' || effectiveMatrixState === 'draft_only') {
    reasons.push('capability_allowed_draft')
    return {
      effectivePreset,
      missionMode,
      effectiveMatrixState,
      capabilityDecision,
      preflightDecision,
      finalOutcome: 'allow_draft',
      reasons,
      downgradedByGuardrail,
      relaxedDefaultAlwaysApproval: false,
    }
  }

  reasons.push(capabilityDecision.reason)
  return {
    effectivePreset,
    missionMode,
    effectiveMatrixState,
    capabilityDecision,
    preflightDecision,
    finalOutcome: 'allow_autonomous',
    reasons,
    downgradedByGuardrail,
    relaxedDefaultAlwaysApproval,
  }
}
