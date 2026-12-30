import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { ApiError } from '../../http/errors.js'
import { requireMembership } from '../../http/guards.js'
import { createActionEngineCapabilityRegistry } from '../action-engine/capabilities/index.js'
import { buildMissionAndGrantEnvelopes, evaluateMarketingCapabilityPolicy } from './policy-evaluator.js'
import {
  getMarketingAutonomyState,
  setOrganizationMarketingKillSwitch,
  upsertAccountAutonomyOverride,
  upsertMarketingAutonomyProfile,
} from './service.js'

const uuid = z.string().uuid()
const presetSchema = z.enum(['L0', 'L1', 'L2', 'L3', 'L4'])
const matrixStateSchema = z.enum(['blocked', 'draft_only', 'requires_approval', 'auto_with_guardrails'])

const contractQuerySchema = z.object({ contractId: uuid })

const updateProfileSchema = z.object({
  contractId: uuid,
  autonomyPreset: presetSchema,
  capabilityMatrix: z.record(z.string(), matrixStateSchema).optional(),
  financialGuardrails: z.object({
    maxDailySpendBrl: z.number().min(0).max(1_000_000),
    maxMonthlySpendBrl: z.number().min(0).max(10_000_000),
    maxSingleCampaignDailyBrl: z.number().min(0).max(1_000_000),
    maxBudgetIncreasePct24h: z.number().min(1).max(20),
    dualApprovalThresholdBrl: z.number().min(0).max(1_000_000),
    requireValidTracking: z.boolean(),
  }).partial().optional(),
  editorialGuardrails: z.object({
    maxPostsPerDay: z.number().int().min(1).max(25),
    maxPostsPerWeek: z.number().int().min(1).max(100),
    minHoursBetweenPosts: z.number().min(0).max(72),
    quietHoursStart: z.string().regex(/^\d{2}:\d{2}$/),
    quietHoursEnd: z.string().regex(/^\d{2}:\d{2}$/),
    timezone: z.string().min(1).max(80),
    allowedDaysOfWeek: z.array(z.number().int().min(0).max(6)),
    allowedFormats: z.array(z.enum(['feed_image', 'feed_text', 'carousel', 'reels', 'story'])).min(1),
  }).partial().optional(),
  brandGuardrails: z.object({
    forbiddenTerms: z.array(z.string().max(120)).max(200),
    sensitiveTopics: z.array(z.string().max(120)).max(200),
    requiredDisclaimers: z.array(z.string().max(500)).max(50),
    downgradeOnWarning: z.boolean(),
    requireValidMediaRatio: z.boolean(),
  }).partial().optional(),
  circuitBreakers: z.object({
    pauseOnTrackingLossHours: z.number().min(1).max(168),
    maxConsecutiveApiErrors: z.number().int().min(1).max(20),
    pauseOnDisapprovedAd: z.boolean(),
    maxCpaSpikePct: z.number().min(5).max(500),
    digestFrequency: z.enum(['realtime', 'daily', 'weekly']),
  }).partial().optional(),
  reason: z.string().max(400).optional(),
})

const accountOverrideSchema = z.object({
  contractId: uuid,
  accountKind: z.enum(['ads', 'publishing']),
  connectionId: uuid,
  paused: z.boolean(),
  pauseReason: z.string().max(400).nullable().optional(),
  autonomyPresetCap: presetSchema.nullable().optional(),
  capabilityOverrides: z.record(z.string(), matrixStateSchema).optional(),
})

const killSwitchSchema = z.object({
  contractId: uuid,
  enabled: z.boolean(),
  reason: z.string().min(3).max(400),
})

const simulateSchema = z.object({
  contractId: uuid,
  capabilityKey: z.string().min(1).max(120),
  accountKind: z.enum(['ads', 'publishing']).optional(),
  connectionId: uuid.optional(),
  projectedDailySpendBrl: z.number().min(0).optional(),
  budgetDeltaPct24h: z.number().min(0).optional(),
  contentText: z.string().max(10000).optional(),
  trackingValid: z.boolean().optional(),
})

async function resolveContractScope(app: FastifyInstance, contractId: string) {
  const result = await app.pg.query<{ organization_id: string; client_id: string }>(
    `SELECT o.id AS organization_id, c.client_id
     FROM public.contracts c
     JOIN public.organizations o ON o.client_id = c.client_id
     WHERE c.id = $1
     LIMIT 1`,
    [contractId],
  )
  const row = result.rows[0]
  if (!row) throw new ApiError(404, 'contract_not_found')
  return { organizationId: row.organization_id, clientId: row.client_id }
}

export async function registerMarketingAutonomyRoutes(app: FastifyInstance) {
  const registry = createActionEngineCapabilityRegistry()

  app.get('/profile', async (request, reply) => {
    const parsed = contractQuerySchema.safeParse(request.query)
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_marketing_autonomy_query' })

    const scope = await resolveContractScope(app, parsed.data.contractId)
    requireMembership(request, scope.organizationId)

    const state = await getMarketingAutonomyState(app.pg, {
      organizationId: scope.organizationId,
      clientId: scope.clientId,
      contractId: parsed.data.contractId,
    })
    return {
      featureEnabled: app.config.MARKETING_AUTONOMY_V2_ENABLED === true,
      ...state,
    }
  })

  app.put('/profile', async (request, reply) => {
    const parsed = updateProfileSchema.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_marketing_autonomy_profile' })

    const scope = await resolveContractScope(app, parsed.data.contractId)
    const ctx = requireMembership(request, scope.organizationId)

    const state = await upsertMarketingAutonomyProfile(app.pg, {
      organizationId: scope.organizationId,
      clientId: scope.clientId,
      contractId: parsed.data.contractId,
      actorUserId: ctx.userId,
      autonomyPreset: parsed.data.autonomyPreset,
      capabilityMatrix: parsed.data.capabilityMatrix,
      financialGuardrails: parsed.data.financialGuardrails,
      editorialGuardrails: parsed.data.editorialGuardrails,
      brandGuardrails: parsed.data.brandGuardrails,
      circuitBreakers: parsed.data.circuitBreakers,
      reason: parsed.data.reason,
    })
    return {
      featureEnabled: app.config.MARKETING_AUTONOMY_V2_ENABLED === true,
      ...state,
    }
  })

  app.put('/account-override', async (request, reply) => {
    const parsed = accountOverrideSchema.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_account_autonomy_override' })

    const scope = await resolveContractScope(app, parsed.data.contractId)
    const ctx = requireMembership(request, scope.organizationId)

    return upsertAccountAutonomyOverride(app.pg, {
      organizationId: scope.organizationId,
      contractId: parsed.data.contractId,
      actorUserId: ctx.userId,
      accountKind: parsed.data.accountKind,
      connectionId: parsed.data.connectionId,
      paused: parsed.data.paused,
      pauseReason: parsed.data.pauseReason ?? null,
      autonomyPresetCap: parsed.data.autonomyPresetCap ?? null,
      capabilityOverrides: parsed.data.capabilityOverrides,
    })
  })

  app.post('/kill-switch', async (request, reply) => {
    const parsed = killSwitchSchema.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_kill_switch_payload' })

    const scope = await resolveContractScope(app, parsed.data.contractId)
    const ctx = requireMembership(request, scope.organizationId)

    return setOrganizationMarketingKillSwitch(app.pg, {
      organizationId: scope.organizationId,
      contractId: parsed.data.contractId,
      actorUserId: ctx.userId,
      enabled: parsed.data.enabled,
      reason: parsed.data.reason,
    })
  })

  app.post('/simulate', async (request, reply) => {
    const parsed = simulateSchema.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_autonomy_simulation_payload' })

    const scope = await resolveContractScope(app, parsed.data.contractId)
    requireMembership(request, scope.organizationId)

    const state = await getMarketingAutonomyState(app.pg, {
      organizationId: scope.organizationId,
      clientId: scope.clientId,
      contractId: parsed.data.contractId,
    })

    const accountOverride = parsed.data.accountKind && parsed.data.connectionId
      ? state.accountOverrides.find(
          item => item.accountKind === parsed.data.accountKind && item.connectionId === parsed.data.connectionId,
        ) ?? null
      : null

    const now = new Date()
    const expiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString()
    const envelopes = buildMissionAndGrantEnvelopes({
      profile: state.profile,
      accountOverride,
      expiresAt,
    })
    const previewGrant = envelopes.grantEnvelope
      ? {
          id: '00000000-0000-0000-0000-000000000001',
          organizationId: scope.organizationId,
          missionId: '00000000-0000-0000-0000-000000000002',
          grantVersion: 1,
          missionVersion: 1,
          envelope: envelopes.grantEnvelope,
          envelopeHash: '0'.repeat(64),
          status: 'active' as const,
          startsAt: now.toISOString(),
          expiresAt,
          requestedBy: 'preview',
          createdAt: now.toISOString(),
        }
      : null

    return evaluateMarketingCapabilityPolicy({
      registry,
      profile: state.profile,
      accountOverride,
      context: {
        capabilityKey: parsed.data.capabilityKey,
        actorPermissions: ['campaign.read', 'campaign.write', 'marketing_studio.read', 'marketing_studio.write', 'marketing_studio.publish'],
        organizationKillSwitch: state.organizationKillSwitch.active,
        activeGrant: previewGrant,
        projectedDailySpendBrl: parsed.data.projectedDailySpendBrl,
        budgetDeltaPct24h: parsed.data.budgetDeltaPct24h,
        contentText: parsed.data.contentText,
        trackingValid: parsed.data.trackingValid,
        now,
      },
    })
  })
}
