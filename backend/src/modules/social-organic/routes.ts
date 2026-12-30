import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { ApiError } from '../../http/errors.js'
import { requireMembership } from '../../http/guards.js'
import {
  batchApproveAndSchedulePosts,
  cancelOrRescheduleCalendarPost,
  createScheduledSocialPost,
  getSocialInsightsDashboard,
  syncSocialOrganicInsights,
  validateSocialPostPreflight,
} from './service.js'

const uuid = z.string().uuid()
const mediaAssetSchema = z.object({
  url: z.string().url(),
  mediaType: z.enum(['image', 'video']),
  coverUrl: z.string().url().optional(),
  thumbOffsetMs: z.number().int().min(0).optional(),
  altText: z.string().max(500).optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  durationSeconds: z.number().positive().optional(),
})

const createPostSchema = z.object({
  contractId: uuid,
  channel: z.enum(['meta_facebook', 'meta_instagram']),
  publishingConnectionId: uuid.nullable().optional(),
  format: z.enum(['feed_image', 'feed_text', 'carousel', 'reels', 'story']),
  title: z.string().trim().min(1).max(200),
  caption: z.string().max(63206),
  firstComment: z.string().max(2200).nullable().optional(),
  mediaAssets: z.array(mediaAssetSchema).max(10).default([]),
  startsAt: z.string().datetime(),
  status: z.enum(['planned', 'ready', 'scheduled']).default('planned'),
})

const batchApproveSchema = z.object({
  contractId: uuid,
  items: z.array(z.object({
    calendarItemId: uuid,
    expectedContentHash: z.string().regex(/^[a-f0-9]{64}$/),
    publishingConnectionId: uuid.optional(),
  })).min(1).max(100),
})

const rescheduleSchema = z.object({
  nextStartsAt: z.string().datetime(),
})

const insightsQuerySchema = z.object({
  contractId: uuid,
  days: z.coerce.number().int().min(7).max(90).default(30),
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

async function resolveCalendarItemOrg(app: FastifyInstance, calendarItemId: string) {
  const result = await app.pg.query<{ organization_id: string }>(
    `SELECT organization_id FROM public.editorial_calendar_items WHERE id = $1 LIMIT 1`,
    [calendarItemId],
  )
  return result.rows[0]?.organization_id ?? null
}

export async function registerSocialOrganicRoutes(app: FastifyInstance) {
  app.post('/preflight', async (request, reply) => {
    const parsed = createPostSchema.pick({
      channel: true, format: true, caption: true, firstComment: true, mediaAssets: true,
    }).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_social_preflight_payload' })
    return validateSocialPostPreflight(parsed.data)
  })

  app.post('/posts', async (request, reply) => {
    const parsed = createPostSchema.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_social_post_payload' })

    const scope = await resolveContractScope(app, parsed.data.contractId)
    const ctx = requireMembership(request, scope.organizationId)

    return createScheduledSocialPost(app.pg, app.config, {
      organizationId: scope.organizationId,
      clientId: scope.clientId,
      contractId: parsed.data.contractId,
      userId: ctx.userId,
      channel: parsed.data.channel,
      publishingConnectionId: parsed.data.publishingConnectionId ?? null,
      format: parsed.data.format,
      title: parsed.data.title,
      caption: parsed.data.caption,
      firstComment: parsed.data.firstComment ?? null,
      mediaAssets: parsed.data.mediaAssets,
      startsAt: parsed.data.startsAt,
      status: parsed.data.status,
    })
  })

  app.post('/posts/batch-approve', async (request, reply) => {
    const parsed = batchApproveSchema.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_batch_approve_payload' })

    const scope = await resolveContractScope(app, parsed.data.contractId)
    const ctx = requireMembership(request, scope.organizationId)

    return batchApproveAndSchedulePosts(app.pg, app.config, {
      organizationId: scope.organizationId,
      contractId: parsed.data.contractId,
      actorUserId: ctx.userId,
      items: parsed.data.items,
    })
  })

  app.post('/posts/:calendarItemId/cancel', async (request, reply) => {
    const params = z.object({ calendarItemId: uuid }).safeParse(request.params)
    if (!params.success) return reply.code(400).send({ error: 'invalid_calendar_item_id' })

    const organizationId = await resolveCalendarItemOrg(app, params.data.calendarItemId)
    if (!organizationId) return reply.code(404).send({ error: 'calendar_item_not_found' })
    requireMembership(request, organizationId)

    return cancelOrRescheduleCalendarPost(app.pg, {
      organizationId,
      calendarItemId: params.data.calendarItemId,
      action: 'cancel',
    })
  })

  app.post('/posts/:calendarItemId/reschedule', async (request, reply) => {
    const params = z.object({ calendarItemId: uuid }).safeParse(request.params)
    const body = rescheduleSchema.safeParse(request.body)
    if (!params.success || !body.success) return reply.code(400).send({ error: 'invalid_reschedule_payload' })

    const organizationId = await resolveCalendarItemOrg(app, params.data.calendarItemId)
    if (!organizationId) return reply.code(404).send({ error: 'calendar_item_not_found' })
    requireMembership(request, organizationId)

    return cancelOrRescheduleCalendarPost(app.pg, {
      organizationId,
      calendarItemId: params.data.calendarItemId,
      action: 'reschedule',
      nextStartsAt: body.data.nextStartsAt,
    })
  })

  app.get('/insights', async (request, reply) => {
    const parsed = insightsQuerySchema.safeParse(request.query)
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_social_insights_query' })

    const scope = await resolveContractScope(app, parsed.data.contractId)
    requireMembership(request, scope.organizationId)

    return {
      publishingEnabled: app.config.META_ORGANIC_PUBLISHING_ENABLED === true,
      ...(await getSocialInsightsDashboard(app.pg, {
        organizationId: scope.organizationId,
        contractId: parsed.data.contractId,
        days: parsed.data.days,
      })),
    }
  })

  app.post('/insights/sync', async (request, reply) => {
    const parsed = z.object({ contractId: uuid }).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_social_insights_sync_payload' })

    const scope = await resolveContractScope(app, parsed.data.contractId)
    requireMembership(request, scope.organizationId)

    return syncSocialOrganicInsights(app.pg, app.config, {
      organizationId: scope.organizationId,
      contractId: parsed.data.contractId,
    })
  })
}
