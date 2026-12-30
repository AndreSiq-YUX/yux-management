import { createHash } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { ApiError } from '../../http/errors.js'
import { requireAuth, requireMembership } from '../../http/guards.js'
import {
  bindMetaMarketingAssets,
  checkMetaMarketingConnectionHealth,
  completeMetaMarketingOAuth,
  disconnectMetaMarketingConnection,
  getMetaMarketingPublicConfig,
  listMetaMarketingConnections,
  startMetaMarketingOAuth,
} from './service.js'

const uuid = z.string().uuid()

const startOAuthSchema = z.object({
  contractId: uuid,
  bundle: z.enum(['organic', 'ads', 'full']).default('full'),
  returnPath: z.string().max(300).optional(),
})

const callbackSchema = z.object({
  state: z.string().min(16).max(512),
  code: z.string().min(4).max(2048),
  contractId: uuid.optional(),
})

const bindAssetsSchema = z.object({
  contractId: uuid,
  sessionId: uuid,
  adAccounts: z.array(z.object({
    externalAccountId: z.string().min(1).max(120),
    defaultPageId: z.string().max(120).nullable().optional(),
    defaultInstagramActorId: z.string().max(120).nullable().optional(),
    defaultPixelId: z.string().max(120).nullable().optional(),
  })).max(20).optional(),
  facebookPageIds: z.array(z.string().min(1).max(120)).max(25).optional(),
  instagramAccountIds: z.array(z.string().min(1).max(120)).max(25).optional(),
})

const connectionsQuerySchema = z.object({
  contractId: uuid,
})

const connectionParamsSchema = z.object({
  kind: z.enum(['ads', 'publishing']),
  connectionId: uuid,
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

async function resolveConnectionOrganizationId(app: FastifyInstance, kind: 'ads' | 'publishing', connectionId: string) {
  const table = kind === 'ads' ? 'ad_provider_connections' : 'publishing_connections'
  const result = await app.pg.query<{ organization_id: string }>(
    `SELECT organization_id FROM public.${table} WHERE id = $1 LIMIT 1`,
    [connectionId],
  )
  return result.rows[0]?.organization_id ?? null
}

export async function registerMetaMarketingRoutes(app: FastifyInstance) {
  app.get('/config', async (request) => {
    requireAuth(request)
    return getMetaMarketingPublicConfig(app.config)
  })

  app.post('/oauth/start', async (request, reply) => {
    const parsed = startOAuthSchema.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_meta_oauth_start_payload' })

    const scope = await resolveContractScope(app, parsed.data.contractId)
    const ctx = requireMembership(request, scope.organizationId)

    return startMetaMarketingOAuth(app.pg, app.config, {
      organizationId: scope.organizationId,
      clientId: scope.clientId,
      contractId: parsed.data.contractId,
      userId: ctx.userId,
      bundle: parsed.data.bundle,
      returnPath: parsed.data.returnPath,
    })
  })

  app.post('/oauth/callback', async (request, reply) => {
    const parsed = callbackSchema.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_meta_oauth_callback_payload' })

    const ctx = requireAuth(request)
    let organizationId: string | undefined
    if (parsed.data.contractId) {
      const scope = await resolveContractScope(app, parsed.data.contractId)
      requireMembership(request, scope.organizationId)
      organizationId = scope.organizationId
    } else {
      // Resolve organization strictly from the OAuth session matching this exact state_hash.
      const stateHash = createHash('sha256').update(parsed.data.state.trim()).digest('hex')
      const lookup = await app.pg.query<{ organization_id: string; protected_payload: Record<string, unknown> | null }>(
        `SELECT organization_id, protected_payload FROM public.provider_oauth_sessions
         WHERE state_hash = $1 AND user_id = $2
         LIMIT 1`,
        [stateHash, ctx.userId],
      )
      const sessionRow = lookup.rows[0]
      if (!sessionRow) throw new ApiError(404, 'meta_oauth_session_not_found')
      if (sessionRow.protected_payload?.flow !== 'meta_marketing') {
        throw new ApiError(400, 'meta_oauth_session_flow_mismatch')
      }
      organizationId = sessionRow.organization_id
      requireMembership(request, organizationId)
    }

    return completeMetaMarketingOAuth(app.pg, app.config, {
      organizationId,
      userId: ctx.userId,
      state: parsed.data.state,
      code: parsed.data.code,
    })
  })

  app.post('/connections/bind', async (request, reply) => {
    const parsed = bindAssetsSchema.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_meta_bind_payload' })

    const scope = await resolveContractScope(app, parsed.data.contractId)
    const ctx = requireMembership(request, scope.organizationId)

    return bindMetaMarketingAssets(app.pg, app.config, {
      organizationId: scope.organizationId,
      clientId: scope.clientId,
      contractId: parsed.data.contractId,
      userId: ctx.userId,
      sessionId: parsed.data.sessionId,
      adAccounts: parsed.data.adAccounts,
      facebookPageIds: parsed.data.facebookPageIds,
      instagramAccountIds: parsed.data.instagramAccountIds,
    })
  })

  app.get('/connections', async (request, reply) => {
    const parsed = connectionsQuerySchema.safeParse(request.query)
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_meta_connections_query' })

    const scope = await resolveContractScope(app, parsed.data.contractId)
    requireMembership(request, scope.organizationId)

    return listMetaMarketingConnections(app.pg, {
      organizationId: scope.organizationId,
      contractId: parsed.data.contractId,
    })
  })

  app.post('/connections/:kind/:connectionId/health', async (request, reply) => {
    const parsed = connectionParamsSchema.safeParse(request.params)
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_meta_connection_params' })

    const organizationId = await resolveConnectionOrganizationId(app, parsed.data.kind, parsed.data.connectionId)
    if (!organizationId) return reply.code(404).send({ error: 'meta_marketing_connection_not_found' })
    requireMembership(request, organizationId)

    return checkMetaMarketingConnectionHealth(app.pg, app.config, {
      organizationId,
      kind: parsed.data.kind,
      connectionId: parsed.data.connectionId,
    })
  })

  app.delete('/connections/:kind/:connectionId', async (request, reply) => {
    const parsed = connectionParamsSchema.safeParse(request.params)
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_meta_connection_params' })

    const organizationId = await resolveConnectionOrganizationId(app, parsed.data.kind, parsed.data.connectionId)
    if (!organizationId) return reply.code(404).send({ error: 'meta_marketing_connection_not_found' })
    requireMembership(request, organizationId)

    return disconnectMetaMarketingConnection(app.pg, {
      organizationId,
      kind: parsed.data.kind,
      connectionId: parsed.data.connectionId,
    })
  })
}
