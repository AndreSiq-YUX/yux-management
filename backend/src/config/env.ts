import { z } from 'zod'

const optionalUrl = z.preprocess((value) => {
  if (typeof value === 'string' && value.trim() === '') return undefined
  return value
}, z.string().url().optional())

const optionalString = z.preprocess((value) => {
  if (typeof value === 'string' && value.trim() === '') return undefined
  return value
}, z.string().optional())

const optionalEmail = z.preprocess((value) => {
  if (typeof value === 'string' && value.trim() === '') return undefined
  return value
}, z.string().email().optional())

const optionalBoolean = z.preprocess((value) => {
  if (typeof value === 'string') return value.trim().toLowerCase()
  return value
}, z.enum(['true', 'false']).transform(value => value === 'true').optional())

const optionalReleaseIdentity = z.preprocess((value) => {
  if (typeof value === 'string' && value.trim() === '') return undefined
  return value
}, z.union([z.literal('unrecorded'), z.string().regex(/^[a-f0-9]{64}$/)]).optional())

const optionalCommitIdentity = z.preprocess((value) => {
  if (typeof value === 'string' && value.trim() === '') return undefined
  return value
}, z.union([z.literal('unrecorded'), z.string().regex(/^[a-f0-9]{40}$/)]).optional())

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1).default('redis://localhost:6379'),
  REDIS_PASSWORD: optionalString,
  YUX_WORKER_QUEUE_CLASS: optionalString,
  YUX_DRAIN_LEGACY_QUEUE: optionalBoolean,
  YUX_SCHEDULER_ENABLED: optionalBoolean,
  YUX_INTERACTIVE_CONCURRENCY: z.coerce.number().int().min(1).max(50).optional(),
  YUX_INGESTION_CONCURRENCY: z.coerce.number().int().min(1).max(50).optional(),
  YUX_EXTERNAL_CONCURRENCY: z.coerce.number().int().min(1).max(50).optional(),
  YUX_MAINTENANCE_CONCURRENCY: z.coerce.number().int().min(1).max(50).optional(),
  SESSION_COOKIE_NAME: z.string().default('yux_session'),
  SESSION_SECRET: z.string().min(32),
  CORS_ORIGIN: z.string().default('http://localhost:3000'),
  YUX_RELEASE_COMMIT: optionalCommitIdentity,
  YUX_RELEASE_MANIFEST_SHA256: optionalReleaseIdentity,
  GLOBAL_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(100_000).optional(),
  PUBLIC_APP_URL: optionalUrl,
  SMTP2GO_API_KEY: optionalString,
  SMTP2GO_SENDER_EMAIL: optionalEmail,
  SMTP2GO_SENDER_NAME: optionalString,
  SMTP2GO_WEBHOOK_SECRET: optionalString,
  // Commercial replies: r+<token>@EMAIL_REPLY_DOMAIN, delivered by the inbound e-mail worker.
  EMAIL_REPLY_DOMAIN: optionalString,
  EMAIL_INBOUND_SECRET: optionalString,
  YUX_AGENT_RUNTIME_URL: optionalUrl,
  YUX_AGENT_RUNTIME_TOKEN: z.string().optional(),
  STRATEGY_PRESALES_PILOT_ORGANIZATION_IDS: optionalString,
  STRATEGY_PRESALES_PILOT_SCOPES: optionalString,
  OMNICHANNEL_ASSISTANT_ROUTING_CONNECTION_IDS: optionalString,
  STRATEGY_PRESALES_BILLABLE_CONTRACT_IDS: optionalString,
  ACTION_ENGINE_MUTATION_LEASE_SECRET: z.string().min(32).optional(),
  ACTION_ENGINE_TELEMETRY_REDACTION_KEY: z.string().min(32).optional(),
  MISSION_SUPERVISOR_ENABLED: optionalBoolean,
  RADAR_ACTION_ENGINE_ENABLED: optionalBoolean,
  RADAR_ACTION_ENGINE_TENANT_ALLOWLIST: optionalString,
  MISSION_DECISIONS_ENABLED: optionalBoolean,
  MISSION_DECISION_NOTIFICATIONS_ENABLED: optionalBoolean,
  MISSION_SIMULATION_REPORTS_ENABLED: optionalBoolean,
  MISSION_DECISION_FEEDBACK_ENABLED: optionalBoolean,
  MISSION_CONVERSATIONS_ENABLED: optionalBoolean,
  MISSION_CONVERSATIONS_TENANT_ALLOWLIST: optionalString,
  ACTION_ENGINE_PROMPT_PILOT_ORGANIZATION_IDS: optionalString,
  ACTION_ENGINE_PROMPT_PILOT_SCOPES: optionalString,
  MISSION_CONVERSATIONS_POLL_MAX_SECONDS: z.coerce.number().int().min(1).max(30).optional(),
  META_APP_SECRET: optionalString,
  META_APP_ID: optionalString,
  META_GRAPH_BASE_URL: optionalUrl,
  META_GRAPH_VERSION: optionalString.refine(value => value === undefined || /^v\d+\.\d+$/.test(value), 'META_GRAPH_VERSION must look like v25.0'),
  META_MARKETING_OAUTH_REDIRECT_URI: optionalUrl,
  META_WHATSAPP_EMBEDDED_SIGNUP_CONFIG_ID: optionalString,
  META_WEBHOOK_VERIFY_TOKEN: optionalString,
  META_WHATSAPP_TEST_ORGANIZATION_ID: optionalString,
  META_WHATSAPP_TEST_PHONE_NUMBER_ID: optionalString,
  // Isolated Meta Marketing & Organic Social app (YUX Hub Marketing & Ads).
  // Never reuse META_APP_ID / META_MARKETING_OAUTH_REDIRECT_URI (owned by WhatsApp/Inbox).
  META_MARKETING_APP_ID: optionalString,
  META_MARKETING_APP_SECRET: optionalString,
  META_MARKETING_ADS_REDIRECT_URI: optionalUrl,
  META_MARKETING_LOGIN_CONFIG_ID: optionalString,
  META_MARKETING_OAUTH_ENABLED: optionalBoolean,
  META_ORGANIC_PUBLISHING_ENABLED: optionalBoolean,
  META_ADS_LIVE_MUTATIONS_ENABLED: optionalBoolean,
  MARKETING_AUTONOMY_V2_ENABLED: optionalBoolean,
  GOOGLE_OAUTH_CLIENT_ID: optionalString,
  GOOGLE_OAUTH_CLIENT_SECRET: optionalString,
  GOOGLE_MARKETING_OAUTH_REDIRECT_URI: optionalUrl,
  GOOGLE_ADS_DEVELOPER_TOKEN: optionalString,
  OAUTH_ALLOWED_REDIRECT_URIS: optionalString,
  PROVIDER_SECRET_ENCRYPTION_KEY_B64: optionalString,
  OPENROUTER_API_KEY: optionalString,
  OPENAI_API_KEY: optionalString,
  OPENROUTER_ALLOWED_PAID_MODELS: optionalString,
  OPENROUTER_EMBEDDING_MODEL: optionalString,
  OPENROUTER_EMBEDDING_DIMENSIONS: z.coerce.number().int().min(1).max(4096).optional(),
  OPENROUTER_EMBEDDING_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(120_000).optional(),
  JINA_API_KEY: optionalString,
  JINA_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(120_000).optional(),
  KNOWLEDGE_CURATION_ENABLED: optionalBoolean,
  KNOWLEDGE_CURATION_MAX_BATCH_CHARS: z.coerce.number().int().min(2_000).max(100_000).optional(),
  KNOWLEDGE_WEBSITE_MAX_PAGES: z.coerce.number().int().min(1).max(50).optional(),
  N8N_CRM_WEBHOOK_URL: optionalUrl,
  N8N_WEBHOOK_SECRET: optionalString,
  OMNICHANNEL_ATTACHMENTS_DIR: z.string().optional(),
  OMNICHANNEL_ATTACHMENT_MAX_MB: z.coerce.number().int().positive().optional(),
  KNOWLEDGE_STORAGE_DIR: z.string().optional(),
  STRATEGY_INGESTION_MAX_MB: z.coerce.number().int().min(1).max(256).optional(),
}).superRefine((env, context) => {
  if (env.NODE_ENV === 'production' && !env.PROVIDER_SECRET_ENCRYPTION_KEY_B64) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['PROVIDER_SECRET_ENCRYPTION_KEY_B64'], message: 'PROVIDER_SECRET_ENCRYPTION_KEY_B64 is required in production' })
  }
  if (env.NODE_ENV === 'production' && !env.REDIS_PASSWORD) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['REDIS_PASSWORD'], message: 'REDIS_PASSWORD is required in production' })
  }
  if (env.N8N_CRM_WEBHOOK_URL && !env.N8N_WEBHOOK_SECRET) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['N8N_WEBHOOK_SECRET'], message: 'N8N_WEBHOOK_SECRET is required when N8N_CRM_WEBHOOK_URL is configured' })
  }
})

export type AppEnv = z.infer<typeof envSchema>

export function loadEnv(input: NodeJS.ProcessEnv = process.env): AppEnv {
  return envSchema.parse(input)
}
