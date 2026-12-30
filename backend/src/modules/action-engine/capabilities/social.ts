import { z } from 'zod'
import { missionArtifactHash } from '../mission-command.js'
import { noEffectRecovery, type CapabilityContext, type CapabilityDefinition } from '../capability-registry.js'

const uuid = z.string().uuid()
const hash = z.string().regex(/^[a-f0-9]{64}$/)
const socialChannel = z.enum(['meta_facebook', 'meta_instagram'])
const socialFormat = z.enum(['feed_image', 'feed_text', 'carousel', 'reels', 'story'])

const draftCommon = {
  requiredModules: ['marketing_studio'],
  requiredConnections: [] as string[],
  domain: 'social_organic',
  requiredPermissions: ['marketing_studio.write'],
  supportsModes: ['shadow', 'prepare', 'assisted', 'autonomous'] as const,
  readiness: async () => ({ ready: true, blockers: [] }),
}

const publishCommon = {
  requiredModules: ['marketing_studio'],
  requiredConnections: ['publishing_provider'],
  domain: 'social_organic',
  requiredPermissions: ['marketing_studio.publish'],
  supportsModes: ['assisted', 'autonomous'] as const,
  readiness: async () => ({ ready: true, blockers: [] }),
}

function commandContext(context: CapabilityContext, input: Record<string, unknown>) {
  if (!context.actionRunId || !context.actor.id) throw new Error('capability_execution_context_required')
  return {
    ...input,
    organizationId: context.organizationId,
    missionId: context.missionId,
    actionRunId: context.actionRunId,
    actorId: context.actor.id,
    idempotencyKey: context.idempotencyKey,
  }
}

export const socialInsightsSync: CapabilityDefinition = {
  key: 'social.insights.sync',
  version: 1,
  title: 'Sincronizar métricas orgânicas (FB/IG)',
  description: 'Lê métricas v25 de alcance, visualizações, engajamento e seguidores sem alterar publicações.',
  risk: 'read_only',
  effect: 'none',
  approval: 'never',
  idempotency: 'none',
  inputSchema: z.object({
    connectionId: uuid.optional(),
    days: z.number().int().min(1).max(90).default(30),
  }),
  outputSchema: z.object({
    syncedPosts: z.number().int().nonnegative(),
    syncedAccounts: z.number().int().nonnegative(),
  }),
  requiredModules: ['marketing_studio'],
  requiredConnections: [],
  domain: 'social_organic',
  requiredPermissions: ['marketing_studio.read'],
  supportsModes: ['shadow', 'prepare', 'assisted', 'autonomous'],
  readiness: async () => ({ ready: true, blockers: [] }),
  recovery: noEffectRecovery(),
  async execute(context, raw) {
    const command = context.commands?.syncSocialInsights
    if (!command) {
      return { output: { syncedPosts: 0, syncedAccounts: 0 }, effectProduced: false }
    }
    const result = (await command(commandContext(context, raw as Record<string, unknown>))) as {
      syncedPosts?: number
      syncedAccounts?: number
    }
    return {
      output: {
        syncedPosts: Number(result?.syncedPosts ?? 0),
        syncedAccounts: Number(result?.syncedAccounts ?? 0),
      },
      effectProduced: false,
    }
  },
}

export const socialStrategyPlan: CapabilityDefinition = {
  key: 'social.strategy.plan',
  version: 1,
  title: 'Planejar estratégia e pauta editorial',
  description: 'Gera planejamento editorial mensal (pilares, cadência e temas) como rascunho sem publicar.',
  risk: 'low',
  effect: 'draft',
  approval: 'never',
  idempotency: 'required',
  inputSchema: z.object({
    contractId: uuid,
    periodLabel: z.string().trim().min(1).max(120),
    channels: z.array(socialChannel).min(1),
    pillars: z.array(z.string().trim().min(1).max(200)).min(1).max(20),
    summary: z.string().trim().min(1).max(5000),
  }),
  outputSchema: z.object({
    preview: z.boolean(),
    contentHash: hash,
    status: z.literal('draft'),
  }),
  ...draftCommon,
  recovery: {
    kind: 'compensatable',
    async compensate() {
      return { output: { recovered: true }, effectProduced: false }
    },
  },
  async execute(context, raw) {
    const contentHash = missionArtifactHash(raw)
    if (context.dryRun || !context.commands?.createSocialStrategyPlan) {
      return { output: { preview: context.dryRun, contentHash, status: 'draft' as const }, effectProduced: false }
    }
    await context.commands.createSocialStrategyPlan(commandContext(context, raw as Record<string, unknown>))
    return { output: { preview: false, contentHash, status: 'draft' as const }, effectProduced: true }
  },
}

export const socialPostCreateDraft: CapabilityDefinition = {
  key: 'social.post.create_draft',
  version: 1,
  title: 'Criar rascunho de post orgânico',
  description: 'Cria rascunho de post (legenda, mídia, formato e primeiro comentário) sem agendar nem publicar.',
  risk: 'low',
  effect: 'draft',
  approval: 'never',
  idempotency: 'required',
  inputSchema: z.object({
    contractId: uuid,
    channel: socialChannel,
    format: socialFormat,
    title: z.string().trim().min(1).max(200),
    caption: z.string().max(63206),
    firstComment: z.string().max(2200).optional(),
    mediaUrls: z.array(z.string().url()).max(10).default([]),
  }),
  outputSchema: z.object({
    preview: z.boolean(),
    contentItemId: uuid.optional(),
    contentHash: hash,
    status: z.literal('draft'),
  }),
  ...draftCommon,
  recovery: {
    kind: 'compensatable',
    async compensate() {
      return { output: { recovered: true }, effectProduced: false }
    },
  },
  async execute(context, raw) {
    const contentHash = missionArtifactHash(raw)
    if (context.dryRun) {
      return { output: { preview: true, contentHash, status: 'draft' as const }, effectProduced: false }
    }
    const command = context.commands?.createSocialPostDraft
    if (!command) throw new Error('capability_command_unavailable')
    const result = (await command(commandContext(context, raw as Record<string, unknown>))) as { contentItemId?: string }
    return {
      output: { preview: false, contentItemId: result?.contentItemId, contentHash, status: 'draft' as const },
      effectProduced: true,
    }
  },
}

export const socialPostSchedule: CapabilityDefinition = {
  key: 'social.post.schedule',
  version: 1,
  title: 'Agendar post orgânico no calendário',
  description: 'Agenda publicação automática em Página do Facebook ou Instagram Business com hash pinado.',
  risk: 'medium',
  effect: 'external',
  approval: 'risk_based',
  idempotency: 'required',
  inputSchema: z.object({
    calendarItemId: uuid,
    connectionId: uuid,
    scheduledFor: z.string().datetime(),
    expectedContentHash: hash,
  }),
  outputSchema: z.object({
    preview: z.boolean(),
    calendarItemId: uuid,
    status: z.string(),
    contentHash: hash,
  }),
  ...publishCommon,
  recovery: {
    kind: 'pausable',
    async contain(context, result) {
      const command = context.commands?.cancelScheduledSocialPost
      if (!command) return { output: { contained: false }, effectProduced: false }
      const item = result as { calendarItemId?: string }
      if (item.calendarItemId) {
        await command(commandContext(context, { calendarItemId: item.calendarItemId }))
      }
      return { output: { contained: true }, effectProduced: true }
    },
  },
  async execute(context, raw) {
    const input = raw as { calendarItemId: string; expectedContentHash: string }
    if (context.dryRun) {
      return {
        output: { preview: true, calendarItemId: input.calendarItemId, status: 'scheduled', contentHash: input.expectedContentHash },
        effectProduced: false,
      }
    }
    const command = context.commands?.scheduleSocialPost
    if (!command) throw new Error('capability_command_unavailable')
    await command(commandContext(context, raw as Record<string, unknown>))
    return {
      output: { preview: false, calendarItemId: input.calendarItemId, status: 'scheduled', contentHash: input.expectedContentHash },
      effectProduced: true,
    }
  },
}

export const socialPostPublishNow: CapabilityDefinition = {
  key: 'social.post.publish_now',
  version: 1,
  title: 'Publicar post imediatamente (FB/IG)',
  description: 'Publica imediatamente na Página do Facebook ou Instagram Business com hash pinado.',
  risk: 'high',
  effect: 'external',
  approval: 'always',
  idempotency: 'required',
  inputSchema: z.object({
    calendarItemId: uuid,
    connectionId: uuid,
    expectedContentHash: hash,
  }),
  outputSchema: z.object({
    preview: z.boolean(),
    calendarItemId: uuid,
    publishingRunId: uuid.optional(),
    status: z.string(),
    contentHash: hash,
  }),
  ...publishCommon,
  recovery: { kind: 'irreversible', incidentType: 'social_post_published_requires_manual_review' },
  async execute(context, raw) {
    const input = raw as { calendarItemId: string; expectedContentHash: string }
    if (context.dryRun) {
      return {
        output: { preview: true, calendarItemId: input.calendarItemId, status: 'published', contentHash: input.expectedContentHash },
        effectProduced: false,
      }
    }
    const command = context.commands?.publishSocialPostNow
    if (!command) throw new Error('capability_command_unavailable')
    const res = (await command(commandContext(context, raw as Record<string, unknown>))) as { publishingRunId?: string }
    return {
      output: {
        preview: false,
        calendarItemId: input.calendarItemId,
        publishingRunId: res?.publishingRunId,
        status: 'published',
        contentHash: input.expectedContentHash,
      },
      effectProduced: true,
    }
  },
}

export const socialPostRescheduleOrCancel: CapabilityDefinition = {
  key: 'social.post.reschedule_or_cancel',
  version: 1,
  title: 'Reagendar ou cancelar post agendado',
  description: 'Altera o horário ou cancela um post orgânico ainda não publicado.',
  risk: 'low',
  effect: 'external',
  approval: 'risk_based',
  idempotency: 'required',
  inputSchema: z.object({
    calendarItemId: uuid,
    action: z.enum(['reschedule', 'cancel']),
    nextScheduledFor: z.string().datetime().optional(),
  }),
  outputSchema: z.object({
    preview: z.boolean(),
    calendarItemId: uuid,
    status: z.string(),
  }),
  ...publishCommon,
  recovery: noEffectRecovery(),
  async execute(context, raw) {
    const input = raw as { calendarItemId: string; action: 'reschedule' | 'cancel' }
    if (context.dryRun) {
      return {
        output: { preview: true, calendarItemId: input.calendarItemId, status: input.action === 'cancel' ? 'cancelled' : 'scheduled' },
        effectProduced: false,
      }
    }
    const command = context.commands?.cancelScheduledSocialPost
    if (!command) throw new Error('capability_command_unavailable')
    await command(commandContext(context, raw as Record<string, unknown>))
    return {
      output: { preview: false, calendarItemId: input.calendarItemId, status: input.action === 'cancel' ? 'cancelled' : 'scheduled' },
      effectProduced: true,
    }
  },
}

export const socialPostDeletePublished: CapabilityDefinition = {
  key: 'social.post.delete_published',
  version: 1,
  title: 'Excluir post já publicado na rede',
  description: 'Ação destrutiva irreversível — proibida em autonomia por invariante do Action Engine.',
  risk: 'high',
  effect: 'destructive',
  approval: 'always',
  idempotency: 'required',
  inputSchema: z.object({
    calendarItemId: uuid,
    reason: z.string().trim().min(5).max(500),
  }),
  outputSchema: z.object({
    deleted: z.boolean(),
  }),
  requiredModules: ['marketing_studio'],
  requiredConnections: ['publishing_provider'],
  domain: 'social_organic',
  requiredPermissions: ['marketing_studio.publish'],
  // Destructive capability: strictly human-approved assisted mode only; never autonomous.
  supportsModes: ['assisted'],
  readiness: async () => ({ ready: true, blockers: [] }),
  recovery: { kind: 'irreversible', incidentType: 'social_post_deleted_irreversible' },
  async execute() {
    throw new Error('social_post_delete_requires_manual_operator_action')
  },
}

export const socialOrganicCapabilities: CapabilityDefinition[] = [
  socialInsightsSync,
  socialStrategyPlan,
  socialPostCreateDraft,
  socialPostSchedule,
  socialPostPublishNow,
  socialPostRescheduleOrCancel,
  socialPostDeletePublished,
]
