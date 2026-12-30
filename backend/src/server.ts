import cookie from '@fastify/cookie'
import cors from '@fastify/cors'
import helmet from '@fastify/helmet'
import rateLimit from '@fastify/rate-limit'
import Fastify from 'fastify'
import { Redis } from 'ioredis'
import type pg from 'pg'
import { createPgAuthStore, registerAuthRoutes, type AuthStore } from './auth/routes.js'
import { loadEnv, type AppEnv } from './config/env.js'
import { createPool } from './db/client.js'
import { contextPlugin } from './http/context-plugin.js'
import type { EnqueueJobOptions, JobName, QueueJobData } from './jobs/queue.js'
import { parseRegisteredJobData } from './jobs/registry.js'
import { createRoutedJobQueue } from './jobs/router.js'
import { registerAiAssistantRoutes } from './modules/ai-assistant/routes.js'
import { registerActionEngineRoutes } from './modules/action-engine/routes.js'
import { registerAutomationRoutes } from './modules/automations/routes.js'
import { registerCampaignRoutes } from './modules/campaigns/routes.js'
import { registerCompanyIntelligenceRoutes } from './modules/company-intelligence/routes.js'
import { registerCompanyStrategyRoutes } from './modules/company-strategy/routes.js'
import { registerCrmRoutes } from './modules/crm/routes.js'
import { registerDataRoutes } from './modules/data/routes.js'
import { registerEmailTemplateRoutes } from './modules/emailTemplates/routes.js'
import { registerCommercialEmailRoutes, registerPublicEmailRoutes } from './modules/email-delivery/commercial-routes.js'
import { registerFunctionRoutes } from './modules/functions/routes.js'
import { registerFinanceRoutes } from './modules/finance/routes.js'
import { registerHealthRoutes } from './modules/health/routes.js'
import { registerLandingPageRoutes } from './modules/landing-pages/routes.js'
import { registerPublicLeadFormRoutes } from './modules/lead-forms/routes.js'
import { registerMarketingStudioRoutes } from './modules/marketing-studio/routes.js'
import { registerMarketingAutonomyRoutes } from './modules/marketing-autonomy/routes.js'
import { registerMetaAdsRoutes } from './modules/meta-ads/routes.js'
import { registerMetaMarketingRoutes } from './modules/meta-marketing/routes.js'
import { registerSocialOrganicRoutes } from './modules/social-organic/routes.js'
import { registerOmnichannelRoutes } from './modules/omnichannel/routes.js'
import { registerPlatformRoutes } from './modules/platform/routes.js'
import { registerProposalRoutes, registerPublicProposalRoutes } from './modules/proposals/routes.js'
import { registerProspectingRoutes } from './modules/prospecting/routes.js'
import { registerRadarRoutes } from './modules/radar/routes.js'
import { registerReportRoutes } from './modules/reports/routes.js'
import { registerStrategyEngineRoutes } from './modules/strategy-engine/routes.js'
import { registerSupportRoutes } from './modules/support/routes.js'
import { registerPublicWebchatRoutes } from './modules/webchat/routes.js'
import { registerWorkspaceRoutes } from './modules/workspace/routes.js'
import { registerProjectDeliveryRoutes } from './modules/project-delivery/routes.js'
import { registerClientMemberRoutes } from './modules/workspace/clientMembers.js'
import { registerWorkspaceContextRoutes } from './modules/workspace/context.js'
import { registerWorkspaceWorkItemRoutes } from './modules/workspace/work-items.js'
import { registerWebhookRoutes } from './modules/webhooks/routes.js'

declare module 'fastify' {
  interface FastifyInstance {
    config: AppEnv
    pg: pg.Pool
    jobQueue: AppJobQueue
    redisPing: () => Promise<string>
  }
}

export type AppJobQueue = {
  add(name: JobName, data: QueueJobData, options?: EnqueueJobOptions): Promise<{ id?: string | number | undefined }>
  close(): Promise<void>
}

type BuildServerOptions = {
  authStore?: AuthStore
  pool?: pg.Pool
  jobQueue?: AppJobQueue
  redisPing?: () => Promise<string>
  closePoolOnClose?: boolean
  closeQueueOnClose?: boolean
}

export async function buildServer(env: AppEnv = loadEnv(), options: BuildServerOptions = {}) {
  const app = Fastify({ logger: env.NODE_ENV !== 'test', bodyLimit: 1 * 1024 * 1024 })
  const pool = options.pool ?? createPool(env.DATABASE_URL)
  const queue = options.jobQueue ?? (env.NODE_ENV === 'test' ? createNoopJobQueue() : createAppJobQueue())

  app.decorate('config', env)
  app.decorate('pg', pool)
  app.decorate('jobQueue', queue)
  app.decorate('redisPing', options.redisPing ?? (() => pingRedis(env.REDIS_URL)))
  app.decorate('authStore', options.authStore ?? createPgAuthStore(pool))
  app.addHook('onClose', async () => {
    if (options.closePoolOnClose ?? !options.pool) await pool.end()
    if (options.closeQueueOnClose ?? !options.jobQueue) await queue.close()
  })

  await app.register(helmet)
  await app.register(cookie, { secret: env.SESSION_SECRET })
  await app.register(cors, {
    origin: env.CORS_ORIGIN,
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  })
  await app.register(rateLimit, {
    global: true,
    max: env.GLOBAL_RATE_LIMIT_MAX ?? 300,
    timeWindow: '1 minute',
  })
  await app.register(contextPlugin)

  app.setErrorHandler((error, request, reply) => {
    const statusCode = getErrorStatusCode(error)
    const errorMessage = error instanceof Error ? error.message : 'bad_request'
    if (statusCode >= 500) request.log.error(error)
    return reply.code(statusCode).send({ error: statusCode >= 500 ? 'internal_error' : errorMessage })
  })

  await app.register(registerHealthRoutes, { prefix: '/api' })
  await app.register(registerAuthRoutes, { prefix: '/api/auth' })
  await app.register(registerPlatformRoutes, { prefix: '/api/platform' })
  await app.register(registerDataRoutes, { prefix: '/api/data' })
  await app.register(registerEmailTemplateRoutes, { prefix: '/api/email-templates' })
  await app.register(registerCommercialEmailRoutes, { prefix: '/api/commercial-email' })
  await app.register(registerPublicEmailRoutes, { prefix: '/api/public/email' })
  await app.register(registerFunctionRoutes, { prefix: '/api/functions' })
  await app.register(registerCrmRoutes, { prefix: '/api/crm' })
  await app.register(registerRadarRoutes, { prefix: '/api/radar' })
  await app.register(registerProspectingRoutes, { prefix: '/api/prospecting' })
  await app.register(registerAutomationRoutes, { prefix: '/api/automations' })
  await app.register(registerProposalRoutes, { prefix: '/api/proposals' })
  await app.register(registerPublicProposalRoutes, { prefix: '/api/public/proposals' })
  await app.register(registerPublicWebchatRoutes, { prefix: '/api/public/webchat' })
  await app.register(registerPublicLeadFormRoutes, { prefix: '/api/public/lead-forms' })
  await app.register(registerWebhookRoutes, { prefix: '/api/webhooks' })
  await app.register(registerOmnichannelRoutes, { prefix: '/api/omnichannel' })
  await app.register(registerWorkspaceContextRoutes, { prefix: '/api/workspace' })
  await app.register(registerWorkspaceWorkItemRoutes, { prefix: '/api/workspace' })
  await app.register(registerClientMemberRoutes, { prefix: '/api/workspace' })
  await app.register(registerWorkspaceRoutes, { prefix: '/api/workspace' })
  await app.register(registerProjectDeliveryRoutes, { prefix: '/api/project-delivery' })
  await app.register(registerSupportRoutes, { prefix: '/api/support' })
  await app.register(registerFinanceRoutes, { prefix: '/api/finance' })
  await app.register(registerReportRoutes, { prefix: '/api/reports' })
  await app.register(registerMarketingStudioRoutes, { prefix: '/api/marketing-studio' })
  await app.register(registerMarketingAutonomyRoutes, { prefix: '/api/marketing-autonomy' })
  await app.register(registerMetaAdsRoutes, { prefix: '/api/meta-ads' })
  await app.register(registerMetaMarketingRoutes, { prefix: '/api/meta-marketing' })
  await app.register(registerSocialOrganicRoutes, { prefix: '/api/social-organic' })
  await app.register(registerStrategyEngineRoutes, { prefix: '/api/strategy-engine' })
  await app.register(registerAiAssistantRoutes, { prefix: '/api/ai-assistant' })
  await app.register(registerActionEngineRoutes, { prefix: '/api/action-engine' })
  await app.register(registerLandingPageRoutes, { prefix: '/api/landing-pages' })
  await app.register(registerCampaignRoutes, { prefix: '/api/campaigns' })
  await app.register(registerCompanyIntelligenceRoutes, { prefix: '/api/company-intelligence' })
  await app.register(registerCompanyStrategyRoutes, { prefix: '/api/company-intelligence' })

  return app
}

async function pingRedis(redisUrl: string) {
  const client = new Redis(redisUrl, { lazyConnect: true, connectTimeout: 1_000, maxRetriesPerRequest: 1 })
  try {
    await client.connect()
    return await client.ping()
  } finally {
    client.disconnect()
  }
}

function getErrorStatusCode(error: unknown) {
  if (!error || typeof error !== 'object' || !('statusCode' in error)) return 500
  const statusCode = Reflect.get(error, 'statusCode')
  return typeof statusCode === 'number' ? statusCode : 500
}

function createAppJobQueue(): AppJobQueue {
  return createRoutedJobQueue()
}

function createNoopJobQueue(): AppJobQueue {
  return {
    async add(name, data) { parseRegisteredJobData(name, data); return {} },
    async close() { return undefined },
  }
}
