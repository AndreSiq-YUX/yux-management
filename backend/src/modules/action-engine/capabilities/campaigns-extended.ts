import { z } from 'zod'
import { missionArtifactHash } from '../mission-command.js'
import { noEffectRecovery, type CapabilityContext, type CapabilityDefinition } from '../capability-registry.js'

const uuid = z.string().uuid()
const hash = z.string().regex(/^[a-f0-9]{64}$/)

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

export const campaignStrategyPlan: CapabilityDefinition = {
  key: 'campaign.strategy.plan',
  version: 1,
  title: 'Planejar estratégia de mídia paga',
  description: 'Propõe estratégia de campanhas, objetivos ODAX, públicos e alocação sugerida de verba sem criar anúncios.',
  risk: 'low',
  effect: 'draft',
  approval: 'never',
  idempotency: 'required',
  inputSchema: z.object({
    contractId: uuid,
    objective: z.enum(['lead_generation', 'traffic', 'conversions', 'awareness']),
    monthlyBudgetBrl: z.string().regex(/^\d+(\.\d{1,2})?$/),
    summary: z.string().trim().min(1).max(5000),
  }),
  outputSchema: z.object({
    preview: z.boolean(),
    contentHash: hash,
    status: z.literal('draft'),
  }),
  requiredModules: ['campaigns'],
  requiredConnections: [],
  domain: 'campaigns',
  requiredPermissions: ['campaign.write'],
  supportsModes: ['shadow', 'prepare', 'assisted', 'autonomous'],
  readiness: async () => ({ ready: true, blockers: [] }),
  recovery: {
    kind: 'compensatable',
    async compensate() {
      return { output: { recovered: true }, effectProduced: false }
    },
  },
  async execute(context, raw) {
    const contentHash = missionArtifactHash(raw)
    if (context.dryRun || !context.commands?.createCampaignStrategyPlan) {
      return { output: { preview: context.dryRun, contentHash, status: 'draft' as const }, effectProduced: false }
    }
    await context.commands.createCampaignStrategyPlan(commandContext(context, raw as Record<string, unknown>))
    return { output: { preview: false, contentHash, status: 'draft' as const }, effectProduced: true }
  },
}

export const campaignAudienceEdit: CapabilityDefinition = {
  key: 'campaign.audience.edit',
  version: 1,
  title: 'Editar público / segmentação de conjunto de anúncios',
  description: 'Atualiza targeting de um Ad Set existente em campaign_ad_sets e na Meta Marketing API com hash pinado.',
  risk: 'medium',
  effect: 'external',
  approval: 'risk_based',
  idempotency: 'required',
  inputSchema: z.object({
    adSetId: uuid,
    targeting: z.record(z.string(), z.unknown()),
    expectedContentHash: hash,
  }),
  outputSchema: z.object({
    preview: z.boolean(),
    adSetId: uuid,
    contentHash: hash,
    status: z.string(),
  }),
  requiredModules: ['campaigns', 'campaign_optimization_agent'],
  requiredConnections: ['ads_provider'],
  domain: 'campaigns',
  requiredPermissions: ['campaign.write'],
  supportsModes: ['assisted', 'autonomous'],
  readiness: async () => ({ ready: true, blockers: [] }),
  recovery: noEffectRecovery(),
  async execute(context, raw) {
    const input = raw as { adSetId: string; expectedContentHash: string }
    if (context.dryRun) {
      return { output: { preview: true, adSetId: input.adSetId, contentHash: input.expectedContentHash, status: 'preview' }, effectProduced: false }
    }
    const command = context.commands?.updateCampaignAdSetTargeting
    if (!command) throw new Error('capability_command_unavailable')
    await command(commandContext(context, raw as Record<string, unknown>))
    return { output: { preview: false, adSetId: input.adSetId, contentHash: input.expectedContentHash, status: 'updated' }, effectProduced: true }
  },
}

export const campaignAbTestLaunch: CapabilityDefinition = {
  key: 'campaign.ab_test.launch',
  version: 1,
  title: 'Lançar teste A/B com divisão exclusiva de público',
  description: 'Cria estudo SPLIT_TEST na Meta (ad_studies) dividindo o público em células mutuamente exclusivas (sem sobreposição) entre conjuntos de anúncios distintos.',
  risk: 'medium',
  effect: 'external',
  approval: 'risk_based',
  idempotency: 'required',
  inputSchema: z.object({
    campaignId: uuid,
    businessId: z.string().trim().min(1),
    experimentName: z.string().trim().min(3).max(160),
    description: z.string().trim().max(500).optional(),
    startTimeIso: z.string().datetime(),
    endTimeIso: z.string().datetime(),
    primaryMetric: z.enum(['cpl', 'cost_per_result', 'ctr', 'roas']).default('cpl'),
    cells: z.array(
      z.object({
        name: z.string().trim().min(1).max(80),
        treatmentPercentage: z.number().int().min(1).max(99),
        adSetIds: z.array(z.string().trim().min(1)).min(1),
      }),
    ).min(2).max(5),
    expectedContentHash: hash,
  }).superRefine((data, ctx) => {
    const sum = data.cells.reduce((acc, cell) => acc + cell.treatmentPercentage, 0)
    if (sum !== 100) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'ab_test_treatment_percentages_must_sum_to_100',
        path: ['cells'],
      })
    }
    const seen = new Set<string>()
    for (const cell of data.cells) {
      for (const adSetId of cell.adSetIds) {
        if (seen.has(adSetId)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'ab_test_cells_must_have_disjoint_ad_sets',
            path: ['cells'],
          })
          return
        }
        seen.add(adSetId)
      }
    }
    if (Date.parse(data.endTimeIso) - Date.parse(data.startTimeIso) < 86_400_000) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'ab_test_window_must_be_at_least_24h',
        path: ['endTimeIso'],
      })
    }
  }),
  outputSchema: z.object({
    preview: z.boolean(),
    campaignId: uuid,
    experimentName: z.string(),
    cellCount: z.number().int().min(2),
    adStudyId: z.string().optional(),
    contentHash: hash,
    status: z.string(),
  }),
  requiredModules: ['campaigns', 'campaign_optimization_agent'],
  requiredConnections: ['ads_provider'],
  domain: 'campaigns',
  requiredPermissions: ['campaign.write'],
  supportsModes: ['assisted', 'autonomous'],
  readiness: async () => ({ ready: true, blockers: [] }),
  recovery: noEffectRecovery(),
  async execute(context, raw) {
    const input = raw as {
      campaignId: string
      experimentName: string
      cells: Array<{ name: string; treatmentPercentage: number; adSetIds: string[] }>
      expectedContentHash: string
    }
    if (context.dryRun) {
      return {
        output: {
          preview: true,
          campaignId: input.campaignId,
          experimentName: input.experimentName,
          cellCount: input.cells.length,
          contentHash: input.expectedContentHash,
          status: 'preview',
        },
        effectProduced: false,
      }
    }
    const command = context.commands?.launchCampaignAbTest
    if (!command) throw new Error('capability_command_unavailable')
    const result = await command(commandContext(context, raw as Record<string, unknown>))
    const adStudyId = typeof result === 'object' && result !== null && typeof (result as Record<string, unknown>).adStudyId === 'string'
      ? String((result as Record<string, unknown>).adStudyId)
      : undefined
    return {
      output: {
        preview: false,
        campaignId: input.campaignId,
        experimentName: input.experimentName,
        cellCount: input.cells.length,
        adStudyId,
        contentHash: input.expectedContentHash,
        status: 'launched',
      },
      effectProduced: true,
    }
  },
}

export const campaignExtendedCapabilities: CapabilityDefinition[] = [
  campaignStrategyPlan,
  campaignAudienceEdit,
  campaignAbTestLaunch,
]
