import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { ApiError } from '../../http/errors.js'
import { requireMembership } from '../../http/guards.js'
import {
  executeMetaCampaignPortalAction,
  getMetaAdsBreakdown,
  launchMetaAbSplitTest,
  syncMetaAccountCampaigns,
  syncMetaAccountInsights,
} from './service.js'

const uuid = z.string().uuid()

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

export async function registerMetaAdsRoutes(app: FastifyInstance) {
  app.post('/sync-campaigns', async (request, reply) => {
    const parsed = z.object({ contractId: uuid, connectionId: uuid.optional() }).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_meta_ads_sync_payload' })

    const scope = await resolveContractScope(app, parsed.data.contractId)
    requireMembership(request, scope.organizationId)

    return syncMetaAccountCampaigns(app.pg, app.config, {
      organizationId: scope.organizationId,
      clientId: scope.clientId,
      contractId: parsed.data.contractId,
      connectionId: parsed.data.connectionId,
    })
  })

  app.post('/sync-insights', async (request, reply) => {
    const parsed = z.object({
      contractId: uuid,
      datePreset: z.enum(['today', 'last_7d', 'last_30d']).default('last_7d'),
      connectionId: uuid.optional(),
    }).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_meta_ads_insights_sync_payload' })

    const scope = await resolveContractScope(app, parsed.data.contractId)
    requireMembership(request, scope.organizationId)

    return syncMetaAccountInsights(app.pg, app.config, {
      organizationId: scope.organizationId,
      contractId: parsed.data.contractId,
      datePreset: parsed.data.datePreset,
      connectionId: parsed.data.connectionId,
    })
  })

  app.get('/insights', async (request, reply) => {
    const parsed = z.object({
      contractId: uuid,
      days: z.coerce.number().int().min(1).max(90).default(7),
    }).safeParse(request.query)
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_meta_ads_insights_query' })

    const scope = await resolveContractScope(app, parsed.data.contractId)
    requireMembership(request, scope.organizationId)

    return {
      liveMutationsEnabled: app.config.META_ADS_LIVE_MUTATIONS_ENABLED === true,
      rows: await getMetaAdsBreakdown(app.pg, {
        organizationId: scope.organizationId,
        contractId: parsed.data.contractId,
        days: parsed.data.days,
      }),
    }
  })

  app.post('/campaigns/:campaignId/action', async (request, reply) => {
    const params = z.object({ campaignId: uuid }).safeParse(request.params)
    const body = z.object({
      contractId: uuid,
      action: z.enum(['pause_campaign', 'activate_campaign', 'update_budget']),
      nextDailyBudgetBrl: z.number().positive().max(1_000_000).optional(),
    }).safeParse(request.body)
    if (!params.success || !body.success) return reply.code(400).send({ error: 'invalid_meta_ads_action_payload' })

    const scope = await resolveContractScope(app, body.data.contractId)
    const ctx = requireMembership(request, scope.organizationId)

    return executeMetaCampaignPortalAction(app.pg, app.config, {
      organizationId: scope.organizationId,
      contractId: body.data.contractId,
      userId: ctx.userId,
      campaignId: params.data.campaignId,
      action: body.data.action,
      nextDailyBudgetBrl: body.data.nextDailyBudgetBrl,
    })
  })

  app.post('/campaigns/:campaignId/ab-test', async (request, reply) => {
    const params = z.object({ campaignId: uuid }).safeParse(request.params)
    const body = z.object({
      contractId: uuid,
      businessId: z.string().trim().min(1).optional(),
      experimentName: z.string().trim().min(3).max(160),
      description: z.string().trim().max(500).optional(),
      startTimeIso: z.string().datetime(),
      endTimeIso: z.string().datetime(),
      cells: z.array(
        z.object({
          name: z.string().trim().min(1).max(80),
          treatmentPercentage: z.number().int().min(1).max(99),
          adSetIds: z.array(z.string().trim().min(1)).min(1),
        }),
      ).min(2).max(5),
    }).safeParse(request.body)
    if (!params.success || !body.success) return reply.code(400).send({ error: 'invalid_meta_ab_test_payload' })

    const scope = await resolveContractScope(app, body.data.contractId)
    const ctx = requireMembership(request, scope.organizationId)

    return launchMetaAbSplitTest(app.pg, app.config, {
      organizationId: scope.organizationId,
      contractId: body.data.contractId,
      userId: ctx.userId,
      campaignId: params.data.campaignId,
      businessId: body.data.businessId,
      experimentName: body.data.experimentName,
      description: body.data.description,
      startTimeIso: body.data.startTimeIso,
      endTimeIso: body.data.endTimeIso,
      cells: body.data.cells,
    })
  })
}
