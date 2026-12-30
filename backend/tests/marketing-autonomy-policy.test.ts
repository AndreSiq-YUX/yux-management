import { describe, expect, it } from 'vitest'
import { validateAutonomyGrantEnvelope } from '../src/modules/action-engine/autonomy-grants.js'
import { createActionEngineCapabilityRegistry } from '../src/modules/action-engine/capabilities/index.js'
import type { AutonomyGrant } from '../src/modules/action-engine/types.js'
import {
  DEFAULT_BRAND_GUARDRAILS,
  DEFAULT_CIRCUIT_BREAKERS,
  DEFAULT_EDITORIAL_GUARDRAILS,
  DEFAULT_FINANCIAL_GUARDRAILS,
  MARKETING_CAPABILITY_CATALOG,
  buildDefaultMatrixForPreset,
  type AutonomyPreset,
  type MarketingAutonomyProfile,
} from '../src/modules/marketing-autonomy/catalog.js'
import {
  buildMissionAndGrantEnvelopes,
  evaluateMarketingCapabilityPolicy,
} from '../src/modules/marketing-autonomy/policy-evaluator.js'

const ALL_PERMISSIONS = [
  'campaign.read',
  'campaign.write',
  'marketing_studio.read',
  'marketing_studio.write',
  'marketing_studio.publish',
] as const

const NOW = new Date('2026-12-21T15:00:00Z')
const EXPIRES_AT = new Date(NOW.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString()

function makeProfile(preset: AutonomyPreset, overrides: Partial<MarketingAutonomyProfile> = {}): MarketingAutonomyProfile {
  return {
    organizationId: '11111111-1111-1111-1111-111111111111',
    clientId: '22222222-2222-2222-2222-222222222222',
    contractId: '33333333-3333-3333-3333-333333333333',
    autonomyPreset: preset,
    capabilityMatrix: buildDefaultMatrixForPreset(preset),
    financialGuardrails: { ...DEFAULT_FINANCIAL_GUARDRAILS },
    editorialGuardrails: { ...DEFAULT_EDITORIAL_GUARDRAILS },
    brandGuardrails: { ...DEFAULT_BRAND_GUARDRAILS },
    circuitBreakers: { ...DEFAULT_CIRCUIT_BREAKERS },
    ...overrides,
  }
}

function makeActiveGrant(profile: MarketingAutonomyProfile): AutonomyGrant {
  const { grantEnvelope } = buildMissionAndGrantEnvelopes({ profile, expiresAt: EXPIRES_AT })
  if (!grantEnvelope) throw new Error('expected_grant_envelope')
  return {
    id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    organizationId: profile.organizationId,
    missionId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
    grantVersion: 1,
    missionVersion: 1,
    envelope: grantEnvelope,
    envelopeHash: 'a'.repeat(64),
    status: 'active',
    startsAt: NOW.toISOString(),
    expiresAt: EXPIRES_AT,
    requestedBy: 'user-1',
    createdAt: NOW.toISOString(),
  }
}

describe('Marketing Autonomy Policy Engine (Phase 2 — wired to real Action Engine)', () => {
  const registry = createActionEngineCapabilityRegistry()

  it('registers all 22 canonical capabilities in the Action Engine CapabilityRegistry without duplicating existing keys', () => {
    expect(MARKETING_CAPABILITY_CATALOG).toHaveLength(22)
    for (const item of MARKETING_CAPABILITY_CATALOG) {
      const def = registry.get(item.key, 1)
      expect(def, `capability ${item.key} must exist in CapabilityRegistry`).toBeDefined()
    }
  })

  it('L0 (shadow) allows read-only metrics and denies all drafting and external actions', () => {
    const profile = makeProfile('L0')

    const readEval = evaluateMarketingCapabilityPolicy({
      registry,
      profile,
      context: { capabilityKey: 'campaign.metrics.snapshot', actorPermissions: ALL_PERMISSIONS, now: NOW },
    })
    expect(readEval.missionMode).toBe('shadow')
    expect(readEval.finalOutcome).toBe('allow_autonomous')

    const planEval = evaluateMarketingCapabilityPolicy({
      registry,
      profile,
      context: { capabilityKey: 'social.strategy.plan', actorPermissions: ALL_PERMISSIONS, now: NOW },
    })
    expect(planEval.finalOutcome).toBe('deny')
  })

  it('L1 (prepare) allows strategy planning as draft_only and blocks post/campaign creation and external actions', () => {
    const profile = makeProfile('L1')

    const planEval = evaluateMarketingCapabilityPolicy({
      registry,
      profile,
      context: { capabilityKey: 'social.strategy.plan', actorPermissions: ALL_PERMISSIONS, now: NOW },
    })
    expect(planEval.missionMode).toBe('prepare')
    expect(planEval.finalOutcome).toBe('allow_draft')

    const draftEval = evaluateMarketingCapabilityPolicy({
      registry,
      profile,
      context: { capabilityKey: 'campaign.create_draft', actorPermissions: ALL_PERMISSIONS, now: NOW },
    })
    expect(draftEval.finalOutcome).toBe('deny')
  })

  it('L2 (assisted) allows drafts directly AND routes external Meta actions to real approval queue (never unavailable)', () => {
    const profile = makeProfile('L2')

    const draftEval = evaluateMarketingCapabilityPolicy({
      registry,
      profile,
      context: { capabilityKey: 'campaign.create_draft', actorPermissions: ALL_PERMISSIONS, now: NOW },
    })
    expect(draftEval.missionMode).toBe('assisted')
    expect(draftEval.finalOutcome).toBe('allow_draft')
    expect(draftEval.capabilityDecision.requiresApproval).toBe(false)

    const createPausedEval = evaluateMarketingCapabilityPolicy({
      registry,
      profile,
      context: { capabilityKey: 'campaign.provider.create_paused', actorPermissions: ALL_PERMISSIONS, now: NOW },
    })
    expect(createPausedEval.capabilityDecision.outcome).toBe('allow')
    expect(createPausedEval.capabilityDecision.requiresApproval).toBe(true)
    expect(createPausedEval.finalOutcome).toBe('requires_approval')

    const scheduleEval = evaluateMarketingCapabilityPolicy({
      registry,
      profile,
      context: { capabilityKey: 'social.post.schedule', actorPermissions: ALL_PERMISSIONS, now: NOW },
    })
    expect(scheduleEval.finalOutcome).toBe('requires_approval')
  })

  it('L3 (autonomous + scoped AutonomyGrant) passes validateAutonomyGrantEnvelope, executes automatic subset and sends sensitive actions to approval', () => {
    const profile = makeProfile('L3')
    const { missionEnvelope, grantEnvelope } = buildMissionAndGrantEnvelopes({ profile, expiresAt: EXPIRES_AT })
    expect(missionEnvelope.mode).toBe('autonomous')
    expect(grantEnvelope).not.toBeNull()

    // Proves grant.allowedCapabilityKeys is a valid subset of mission.allowedCapabilityKeys
    // and contains zero destructive capabilities (autonomy-grants.ts:36-41).
    expect(() => validateAutonomyGrantEnvelope({
      requested: grantEnvelope!,
      missionEnvelope,
      registry,
      startsAt: NOW.toISOString(),
      now: NOW,
    })).not.toThrow()

    const grant = makeActiveGrant(profile)

    // Automatic in L3: schedule organic post, pause campaign, bounded budget decrease.
    const scheduleEval = evaluateMarketingCapabilityPolicy({
      registry,
      profile,
      context: {
        capabilityKey: 'social.post.schedule',
        actorPermissions: ALL_PERMISSIONS,
        activeGrant: grant,
        scheduledLocalTimeHHMM: '14:00',
        scheduledDayOfWeek: 2,
        socialFormat: 'feed_image',
        now: NOW,
      },
    })
    expect(scheduleEval.finalOutcome).toBe('allow_autonomous')
    expect(scheduleEval.capabilityDecision.requiresApproval).toBe(false)

    const decreaseEval = evaluateMarketingCapabilityPolicy({
      registry,
      profile,
      context: {
        capabilityKey: 'campaign.budget.decrease_bounded',
        actorPermissions: ALL_PERMISSIONS,
        activeGrant: grant,
        budgetDeltaPct24h: 10,
        now: NOW,
      },
    })
    expect(decreaseEval.finalOutcome).toBe('allow_autonomous')

    // Sensitive in L3: activate campaign & increase budget MUST go to approval (NOT denied!).
    const activateEval = evaluateMarketingCapabilityPolicy({
      registry,
      profile,
      context: {
        capabilityKey: 'campaign.provider.activate',
        actorPermissions: ALL_PERMISSIONS,
        activeGrant: grant,
        projectedDailySpendBrl: 100,
        now: NOW,
      },
    })
    expect(activateEval.finalOutcome).toBe('requires_approval')
    expect(activateEval.preflightDecision?.outcome).toBe('approval')

    const increaseEval = evaluateMarketingCapabilityPolicy({
      registry,
      profile,
      context: {
        capabilityKey: 'campaign.budget.increase',
        actorPermissions: ALL_PERMISSIONS,
        activeGrant: grant,
        budgetDeltaPct24h: 10,
        now: NOW,
      },
    })
    expect(increaseEval.finalOutcome).toBe('requires_approval')
  })

  it('L4 executes budget increase autonomously when inside guardrails, downgrades on Brand Guardrail warning or dual-approval threshold, and pauses on hard cap or circuit breaker', () => {
    const profile = makeProfile('L4')
    const grant = makeActiveGrant(profile)

    // Within guardrails -> relaxes default approval:always via signed AutonomyGrant
    const allowedScale = evaluateMarketingCapabilityPolicy({
      registry,
      profile,
      context: {
        capabilityKey: 'campaign.budget.increase',
        actorPermissions: ALL_PERMISSIONS,
        activeGrant: grant,
        projectedDailySpendBrl: 100,
        budgetDeltaPct24h: 15,
        trackingValid: true,
        now: NOW,
      },
    })
    expect(allowedScale.finalOutcome).toBe('allow_autonomous')
    expect(allowedScale.relaxedDefaultAlwaysApproval).toBe(true)

    // Brand Guardrail warning -> downgrades to requires_approval!
    const brandWarning = evaluateMarketingCapabilityPolicy({
      registry,
      profile,
      context: {
        capabilityKey: 'social.post.publish_now',
        actorPermissions: ALL_PERMISSIONS,
        activeGrant: grant,
        contentText: 'Com nosso tratamento você terá cura garantida em 7 dias!',
        now: NOW,
      },
    })
    expect(brandWarning.finalOutcome).toBe('requires_approval')
    expect(brandWarning.downgradedByGuardrail).toBe(true)
    expect(brandWarning.reasons.some(r => r.startsWith('brand_sensitive_topic'))).toBe(true)

    // Quiet hours -> downgrades to requires_approval
    const quietHours = evaluateMarketingCapabilityPolicy({
      registry,
      profile,
      context: {
        capabilityKey: 'social.post.schedule',
        actorPermissions: ALL_PERMISSIONS,
        activeGrant: grant,
        scheduledLocalTimeHHMM: '23:30',
        now: NOW,
      },
    })
    expect(quietHours.finalOutcome).toBe('requires_approval')
    expect(quietHours.reasons).toContain('editorial_quiet_hours_violation')

    // Exceeding > 15% (or > 20%) budget ceiling -> pause_containment
    const capViolation = evaluateMarketingCapabilityPolicy({
      registry,
      profile,
      context: {
        capabilityKey: 'campaign.budget.increase',
        actorPermissions: ALL_PERMISSIONS,
        activeGrant: grant,
        budgetDeltaPct24h: 18,
        now: NOW,
      },
    })
    expect(capViolation.finalOutcome).toBe('pause_containment')
    expect(capViolation.reasons).toContain('financial_budget_increase_pct_exceeded')

    // Circuit breaker (disapproved ad) -> pause_containment
    const breakerTrip = evaluateMarketingCapabilityPolicy({
      registry,
      profile,
      context: {
        capabilityKey: 'campaign.provider.activate',
        actorPermissions: ALL_PERMISSIONS,
        activeGrant: grant,
        disapprovedAdsCount: 1,
        now: NOW,
      },
    })
    expect(breakerTrip.finalOutcome).toBe('pause_containment')
    expect(breakerTrip.reasons).toContain('circuit_breaker_disapproved_ad')
  })

  it('enforces strictest-rule precedence for account overrides, organization kill switch, and permanent block on destructive delete', () => {
    const profile = makeProfile('L4')
    const grant = makeActiveGrant(profile)

    // Destructive capability is ALWAYS blocked even in L4
    const destructiveEval = evaluateMarketingCapabilityPolicy({
      registry,
      profile,
      context: { capabilityKey: 'social.post.delete_published', actorPermissions: ALL_PERMISSIONS, activeGrant: grant, now: NOW },
    })
    expect(destructiveEval.finalOutcome).toBe('deny')
    expect(destructiveEval.effectiveMatrixState).toBe('blocked')

    // Account paused via marketing_account_autonomy_overrides -> immediate deny
    const accountPausedEval = evaluateMarketingCapabilityPolicy({
      registry,
      profile,
      accountOverride: {
        accountKind: 'ads',
        connectionId: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
        paused: true,
        pauseReason: 'Campanha Black Friday congelada',
        autonomyPresetCap: null,
        capabilityOverrides: {},
      },
      context: { capabilityKey: 'campaign.provider.activate', actorPermissions: ALL_PERMISSIONS, activeGrant: grant, now: NOW },
    })
    expect(accountPausedEval.finalOutcome).toBe('deny')
    expect(accountPausedEval.reasons.some(r => r.includes('account_paused'))).toBe(true)

    // Organization kill switch -> immediate deny
    const orgKillEval = evaluateMarketingCapabilityPolicy({
      registry,
      profile,
      context: {
        capabilityKey: 'social.post.schedule',
        actorPermissions: ALL_PERMISSIONS,
        activeGrant: grant,
        organizationKillSwitch: true,
        now: NOW,
      },
    })
    expect(orgKillEval.finalOutcome).toBe('deny')
    expect(orgKillEval.reasons).toContain('organization_kill_switch_active')
  })
})
