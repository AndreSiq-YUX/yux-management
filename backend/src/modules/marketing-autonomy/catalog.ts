import type { CapabilityEffect, CapabilityRisk } from '../action-engine/capability-registry.js'
import type { MissionMode } from '../action-engine/types.js'

export type AutonomyPreset = 'L0' | 'L1' | 'L2' | 'L3' | 'L4'
export type MatrixState = 'blocked' | 'draft_only' | 'requires_approval' | 'auto_with_guardrails'
export type CapabilityDomain = 'social_organic' | 'paid_media'

export interface MarketingCapabilityDescriptor {
  key: string
  domain: CapabilityDomain
  title: string
  description: string
  risk: CapabilityRisk
  effect: CapabilityEffect
  defaultApproval: 'never' | 'risk_based' | 'always'
  existing: boolean
  allowedStates: readonly MatrixState[]
  defaultsByPreset: Record<AutonomyPreset, MatrixState>
}

export interface FinancialGuardrails {
  maxDailySpendBrl: number
  maxMonthlySpendBrl: number
  maxSingleCampaignDailyBrl: number
  maxBudgetIncreasePct24h: number
  dualApprovalThresholdBrl: number
  requireValidTracking: boolean
}

export interface EditorialGuardrails {
  maxPostsPerDay: number
  maxPostsPerWeek: number
  minHoursBetweenPosts: number
  quietHoursStart: string
  quietHoursEnd: string
  timezone: string
  allowedDaysOfWeek: number[]
  allowedFormats: Array<'feed_image' | 'feed_text' | 'carousel' | 'reels' | 'story'>
}

export interface BrandGuardrails {
  forbiddenTerms: string[]
  sensitiveTopics: string[]
  requiredDisclaimers: string[]
  downgradeOnWarning: boolean
  requireValidMediaRatio: boolean
}

export interface CircuitBreakerGuardrails {
  pauseOnTrackingLossHours: number
  maxConsecutiveApiErrors: number
  pauseOnDisapprovedAd: boolean
  maxCpaSpikePct: number
  digestFrequency: 'realtime' | 'daily' | 'weekly'
}

export interface MarketingAutonomyProfile {
  organizationId: string
  clientId: string
  contractId: string
  autonomyPreset: AutonomyPreset
  capabilityMatrix: Record<string, MatrixState>
  financialGuardrails: FinancialGuardrails
  editorialGuardrails: EditorialGuardrails
  brandGuardrails: BrandGuardrails
  circuitBreakers: CircuitBreakerGuardrails
  updatedAt?: string | null
}

export interface AccountAutonomyOverride {
  id?: string
  accountKind: 'ads' | 'publishing'
  connectionId: string
  paused: boolean
  pauseReason: string | null
  pausedAt?: string | null
  autonomyPresetCap: AutonomyPreset | null
  capabilityOverrides: Record<string, MatrixState>
}

export const PRESET_RANK: Record<AutonomyPreset, number> = {
  L0: 0,
  L1: 1,
  L2: 2,
  L3: 3,
  L4: 4,
}

export const MATRIX_STATE_RANK: Record<MatrixState, number> = {
  blocked: 0,
  draft_only: 1,
  requires_approval: 2,
  auto_with_guardrails: 3,
}

export const PRESET_MISSION_MODE: Record<AutonomyPreset, MissionMode> = {
  L0: 'shadow',
  L1: 'prepare',
  // L2 uses 'assisted' so external capabilities (supportsModes: ['assisted','autonomous'])
  // reach the approval queue instead of returning unavailable('capability_mode_unsupported').
  L2: 'assisted',
  // L3 uses 'autonomous' + scoped AutonomyGrant so auto_with_guardrails capabilities run
  // without approval while requires_approval capabilities fall into approval via preflight + override.
  L3: 'autonomous',
  L4: 'autonomous',
}

export const PRESET_METADATA: Record<AutonomyPreset, {
  label: string
  shortLabel: string
  missionMode: MissionMode
  summary: string
  humanRole: string
}> = {
  L0: {
    label: 'L0 — Observador',
    shortLabel: 'Observador',
    missionMode: 'shadow',
    summary: 'A IA apenas lê métricas, diagnostica contas e gera alertas.',
    humanRole: 'Você planeja, cria, agenda e executa tudo manualmente.',
  },
  L1: {
    label: 'L1 — Estrategista',
    shortLabel: 'Estrategista',
    missionMode: 'prepare',
    summary: 'A IA cria a estratégia mensal de redes sociais e mídia paga (pauta, funil e sugestão de verba).',
    humanRole: 'Você cria as peças finais, agenda posts e configura campanhas.',
  },
  L2: {
    label: 'L2 — Copiloto (Rascunhos + Aprovação)',
    shortLabel: 'Copiloto',
    missionMode: 'assisted',
    summary: 'A IA planeja e cria rascunhos completos de posts e campanhas com preview fiel para revisão.',
    humanRole: 'Você aprova cada item ou pacote em lote antes de qualquer agendamento ou gasto.',
  },
  L3: {
    label: 'L3 — Execução Híbrida Supervisionada',
    shortLabel: 'Híbrido Supervisionado',
    missionMode: 'autonomous',
    summary: 'A IA executa automaticamente ações escolhidas (ex.: agendar orgânico, pausar anúncio ruim, reduzir verba) dentro dos guardrails.',
    humanRole: 'Você aprova apenas ações sensíveis (ex.: ativar campanhas, escalar verba, publicar imediato).',
  },
  L4: {
    label: 'L4 — Piloto Automático com Guardrails',
    shortLabel: 'Piloto Automático',
    missionMode: 'autonomous',
    summary: 'A IA planeja, cria, agenda, publica e otimiza campanhas sob um AutonomyGrant assinado e limites rígidos.',
    humanRole: 'Você intervém apenas em exceções (teto financeiro, aprovação dupla, alerta de marca ou circuit breaker).',
  },
}

const READ_STATES: readonly MatrixState[] = ['blocked', 'auto_with_guardrails']
const DRAFT_STATES: readonly MatrixState[] = ['blocked', 'draft_only', 'requires_approval', 'auto_with_guardrails']
const EXTERNAL_STATES: readonly MatrixState[] = ['blocked', 'requires_approval', 'auto_with_guardrails']
const DESTRUCTIVE_STATES: readonly MatrixState[] = ['blocked']

export const MARKETING_CAPABILITY_CATALOG: readonly MarketingCapabilityDescriptor[] = [
  // Organic Social (7 new capabilities)
  {
    key: 'social.insights.sync',
    domain: 'social_organic',
    title: 'Ler métricas orgânicas (FB/IG)',
    description: 'Coleta visualizações, alcance, engajamento, salvamentos e seguidores via Graph API v25.',
    risk: 'read_only',
    effect: 'none',
    defaultApproval: 'never',
    existing: false,
    allowedStates: READ_STATES,
    defaultsByPreset: { L0: 'auto_with_guardrails', L1: 'auto_with_guardrails', L2: 'auto_with_guardrails', L3: 'auto_with_guardrails', L4: 'auto_with_guardrails' },
  },
  {
    key: 'social.strategy.plan',
    domain: 'social_organic',
    title: 'Planejar estratégia e pauta editorial',
    description: 'Monta pilares de conteúdo, frequência e calendário sugerido do mês.',
    risk: 'low',
    effect: 'draft',
    defaultApproval: 'never',
    existing: false,
    allowedStates: DRAFT_STATES,
    defaultsByPreset: { L0: 'blocked', L1: 'draft_only', L2: 'draft_only', L3: 'auto_with_guardrails', L4: 'auto_with_guardrails' },
  },
  {
    key: 'social.post.create_draft',
    domain: 'social_organic',
    title: 'Criar rascunho de post orgânico',
    description: 'Prepara legenda, hashtags, mídia e 1º comentário sem agendar nem publicar.',
    risk: 'low',
    effect: 'draft',
    defaultApproval: 'never',
    existing: false,
    allowedStates: DRAFT_STATES,
    defaultsByPreset: { L0: 'blocked', L1: 'blocked', L2: 'draft_only', L3: 'auto_with_guardrails', L4: 'auto_with_guardrails' },
  },
  {
    key: 'social.post.schedule',
    domain: 'social_organic',
    title: 'Agendar post no calendário (FB/IG)',
    description: 'Agenda publicação automática no Facebook ou Instagram respeitando horários e cadência.',
    risk: 'medium',
    effect: 'external',
    defaultApproval: 'risk_based',
    existing: false,
    allowedStates: EXTERNAL_STATES,
    defaultsByPreset: { L0: 'blocked', L1: 'blocked', L2: 'requires_approval', L3: 'auto_with_guardrails', L4: 'auto_with_guardrails' },
  },
  {
    key: 'social.post.publish_now',
    domain: 'social_organic',
    title: 'Publicar post imediatamente',
    description: 'Dispara publicação imediata na Página do Facebook ou Instagram Business.',
    risk: 'high',
    effect: 'external',
    defaultApproval: 'always',
    existing: false,
    allowedStates: EXTERNAL_STATES,
    defaultsByPreset: { L0: 'blocked', L1: 'blocked', L2: 'requires_approval', L3: 'requires_approval', L4: 'auto_with_guardrails' },
  },
  {
    key: 'social.post.reschedule_or_cancel',
    domain: 'social_organic',
    title: 'Reagendar ou cancelar post agendado',
    description: 'Ajusta horário ou cancela disparo antes da publicação acontecer.',
    risk: 'low',
    effect: 'external',
    defaultApproval: 'risk_based',
    existing: false,
    allowedStates: EXTERNAL_STATES,
    defaultsByPreset: { L0: 'blocked', L1: 'blocked', L2: 'requires_approval', L3: 'auto_with_guardrails', L4: 'auto_with_guardrails' },
  },
  {
    key: 'social.post.delete_published',
    domain: 'social_organic',
    title: 'Excluir post já publicado',
    description: 'Ação destrutiva irreversível — permanentemente bloqueada para automação de IA.',
    risk: 'high',
    effect: 'destructive',
    defaultApproval: 'always',
    existing: false,
    allowedStates: DESTRUCTIVE_STATES,
    defaultsByPreset: { L0: 'blocked', L1: 'blocked', L2: 'blocked', L3: 'blocked', L4: 'blocked' },
  },

  // Paid Media — 12 existing canonical keys + 3 new keys
  {
    key: 'campaign.state.inspect',
    domain: 'paid_media',
    title: 'Inspecionar campanhas existentes',
    description: 'Lê estrutura e status das campanhas locais sem acessar credenciais.',
    risk: 'read_only',
    effect: 'none',
    defaultApproval: 'never',
    existing: true,
    allowedStates: READ_STATES,
    defaultsByPreset: { L0: 'auto_with_guardrails', L1: 'auto_with_guardrails', L2: 'auto_with_guardrails', L3: 'auto_with_guardrails', L4: 'auto_with_guardrails' },
  },
  {
    key: 'campaign.metrics.snapshot',
    domain: 'paid_media',
    title: 'Ler estatísticas de campanhas',
    description: 'Coleta gasto, impressões, cliques, leads, CPL e status de tracking UTM.',
    risk: 'read_only',
    effect: 'none',
    defaultApproval: 'never',
    existing: true,
    allowedStates: READ_STATES,
    defaultsByPreset: { L0: 'auto_with_guardrails', L1: 'auto_with_guardrails', L2: 'auto_with_guardrails', L3: 'auto_with_guardrails', L4: 'auto_with_guardrails' },
  },
  {
    key: 'campaign.optimization.evaluate',
    domain: 'paid_media',
    title: 'Avaliar guardrails de performance',
    description: 'Diagnóstico determinístico de CTR, CPL e tracking para sugerir otimizações.',
    risk: 'read_only',
    effect: 'none',
    defaultApproval: 'never',
    existing: true,
    allowedStates: READ_STATES,
    defaultsByPreset: { L0: 'auto_with_guardrails', L1: 'auto_with_guardrails', L2: 'auto_with_guardrails', L3: 'auto_with_guardrails', L4: 'auto_with_guardrails' },
  },
  {
    key: 'campaign.strategy.plan',
    domain: 'paid_media',
    title: 'Planejar estratégia de mídia paga',
    description: 'Define objetivos ODAX, públicos e alocação sugerida de verba.',
    risk: 'low',
    effect: 'draft',
    defaultApproval: 'never',
    existing: false,
    allowedStates: DRAFT_STATES,
    defaultsByPreset: { L0: 'blocked', L1: 'draft_only', L2: 'draft_only', L3: 'auto_with_guardrails', L4: 'auto_with_guardrails' },
  },
  {
    key: 'campaign.create_draft',
    domain: 'paid_media',
    title: 'Criar rascunho de campanha',
    description: 'Monta campanha versionada no Portal sem enviar à Meta.',
    risk: 'low',
    effect: 'draft',
    defaultApproval: 'never',
    existing: true,
    allowedStates: DRAFT_STATES,
    defaultsByPreset: { L0: 'blocked', L1: 'blocked', L2: 'draft_only', L3: 'auto_with_guardrails', L4: 'auto_with_guardrails' },
  },
  {
    key: 'marketing.creative.generate_draft',
    domain: 'paid_media',
    title: 'Gerar criativo e copy de anúncio',
    description: 'Cria headlines, textos e briefings de anúncio em rascunho.',
    risk: 'low',
    effect: 'draft',
    defaultApproval: 'never',
    existing: true,
    allowedStates: DRAFT_STATES,
    defaultsByPreset: { L0: 'blocked', L1: 'blocked', L2: 'draft_only', L3: 'auto_with_guardrails', L4: 'auto_with_guardrails' },
  },
  {
    key: 'campaign.creative.attach_draft',
    domain: 'paid_media',
    title: 'Vincular criativo à campanha',
    description: 'Associa versão pinada do criativo ao rascunho da campanha.',
    risk: 'low',
    effect: 'draft',
    defaultApproval: 'never',
    existing: true,
    allowedStates: DRAFT_STATES,
    defaultsByPreset: { L0: 'blocked', L1: 'blocked', L2: 'draft_only', L3: 'auto_with_guardrails', L4: 'auto_with_guardrails' },
  },
  {
    key: 'marketing.creative.optimization_draft',
    domain: 'paid_media',
    title: 'Criar variação de criativo para otimização',
    description: 'Gera rascunho de novo criativo quando CTR cai abaixo do mínimo.',
    risk: 'low',
    effect: 'draft',
    defaultApproval: 'never',
    existing: true,
    allowedStates: DRAFT_STATES,
    defaultsByPreset: { L0: 'blocked', L1: 'blocked', L2: 'draft_only', L3: 'auto_with_guardrails', L4: 'auto_with_guardrails' },
  },
  {
    key: 'campaign.provider.create_paused',
    domain: 'paid_media',
    title: 'Enviar campanha pausada à Meta (gasto R$ 0)',
    description: 'Cria campanha, conjunto e anúncio na Meta em status PAUSED.',
    risk: 'high',
    effect: 'external',
    defaultApproval: 'always',
    existing: true,
    allowedStates: EXTERNAL_STATES,
    defaultsByPreset: { L0: 'blocked', L1: 'blocked', L2: 'requires_approval', L3: 'auto_with_guardrails', L4: 'auto_with_guardrails' },
  },
  {
    key: 'campaign.provider.activate',
    domain: 'paid_media',
    title: 'Ativar campanha na Meta (inicia gasto)',
    description: 'Muda status da campanha para ACTIVE e inicia veiculação paga.',
    risk: 'high',
    effect: 'external',
    defaultApproval: 'always',
    existing: true,
    allowedStates: EXTERNAL_STATES,
    defaultsByPreset: { L0: 'blocked', L1: 'blocked', L2: 'requires_approval', L3: 'requires_approval', L4: 'auto_with_guardrails' },
  },
  {
    key: 'campaign.provider.pause',
    domain: 'paid_media',
    title: 'Pausar campanha ativa (contenção)',
    description: 'Interrompe veiculação para conter custo ou perda de tracking.',
    risk: 'high',
    effect: 'external',
    defaultApproval: 'risk_based',
    existing: true,
    allowedStates: EXTERNAL_STATES,
    defaultsByPreset: { L0: 'blocked', L1: 'blocked', L2: 'requires_approval', L3: 'auto_with_guardrails', L4: 'auto_with_guardrails' },
  },
  {
    key: 'campaign.budget.decrease_bounded',
    domain: 'paid_media',
    title: 'Reduzir orçamento diário (até 20%)',
    description: 'Reduz verba diária de campanha com CPL acima do limite.',
    risk: 'high',
    effect: 'external',
    defaultApproval: 'risk_based',
    existing: true,
    allowedStates: EXTERNAL_STATES,
    defaultsByPreset: { L0: 'blocked', L1: 'blocked', L2: 'requires_approval', L3: 'auto_with_guardrails', L4: 'auto_with_guardrails' },
  },
  {
    key: 'campaign.budget.increase',
    domain: 'paid_media',
    title: 'Aumentar orçamento diário (escalar)',
    description: 'Escala verba diária respeitando teto de 20% e limites financeiros.',
    risk: 'high',
    effect: 'external',
    defaultApproval: 'always',
    existing: true,
    allowedStates: EXTERNAL_STATES,
    defaultsByPreset: { L0: 'blocked', L1: 'blocked', L2: 'requires_approval', L3: 'requires_approval', L4: 'auto_with_guardrails' },
  },
  {
    key: 'campaign.audience.edit',
    domain: 'paid_media',
    title: 'Editar público / segmentação do Ad Set',
    description: 'Ajusta localização, faixa etária, interesses ou públicos no conjunto de anúncios.',
    risk: 'medium',
    effect: 'external',
    defaultApproval: 'risk_based',
    existing: false,
    allowedStates: EXTERNAL_STATES,
    defaultsByPreset: { L0: 'blocked', L1: 'blocked', L2: 'requires_approval', L3: 'requires_approval', L4: 'auto_with_guardrails' },
  },
  {
    key: 'campaign.ab_test.launch',
    domain: 'paid_media',
    title: 'Lançar variação em teste A/B',
    description: 'Ativa criativo de teste dentro do orçamento já autorizado.',
    risk: 'medium',
    effect: 'external',
    defaultApproval: 'risk_based',
    existing: false,
    allowedStates: EXTERNAL_STATES,
    defaultsByPreset: { L0: 'blocked', L1: 'blocked', L2: 'requires_approval', L3: 'requires_approval', L4: 'auto_with_guardrails' },
  },
] as const

export const CAPABILITY_DESCRIPTOR_BY_KEY = new Map<string, MarketingCapabilityDescriptor>(
  MARKETING_CAPABILITY_CATALOG.map(item => [item.key, item]),
)

export const DEFAULT_FINANCIAL_GUARDRAILS: FinancialGuardrails = {
  maxDailySpendBrl: 200,
  maxMonthlySpendBrl: 3000,
  maxSingleCampaignDailyBrl: 150,
  maxBudgetIncreasePct24h: 15,
  dualApprovalThresholdBrl: 500,
  requireValidTracking: true,
}

export const DEFAULT_EDITORIAL_GUARDRAILS: EditorialGuardrails = {
  maxPostsPerDay: 2,
  maxPostsPerWeek: 7,
  minHoursBetweenPosts: 4,
  quietHoursStart: '22:00',
  quietHoursEnd: '07:00',
  timezone: 'America/Sao_Paulo',
  allowedDaysOfWeek: [1, 2, 3, 4, 5, 6],
  allowedFormats: ['feed_image', 'feed_text', 'carousel', 'reels', 'story'],
}

export const DEFAULT_BRAND_GUARDRAILS: BrandGuardrails = {
  forbiddenTerms: [],
  sensitiveTopics: ['cura garantida', 'resultado garantido', 'lucro garantido'],
  requiredDisclaimers: [],
  downgradeOnWarning: true,
  requireValidMediaRatio: true,
}

export const DEFAULT_CIRCUIT_BREAKERS: CircuitBreakerGuardrails = {
  pauseOnTrackingLossHours: 6,
  maxConsecutiveApiErrors: 3,
  pauseOnDisapprovedAd: true,
  maxCpaSpikePct: 50,
  digestFrequency: 'daily',
}

export function buildDefaultMatrixForPreset(preset: AutonomyPreset): Record<string, MatrixState> {
  const matrix: Record<string, MatrixState> = {}
  for (const cap of MARKETING_CAPABILITY_CATALOG) {
    matrix[cap.key] = cap.defaultsByPreset[preset]
  }
  return matrix
}

export function sanitizeMatrixForCatalog(
  preset: AutonomyPreset,
  overrides: Record<string, unknown> | null | undefined,
): Record<string, MatrixState> {
  const base = buildDefaultMatrixForPreset(preset)
  if (!overrides) return base
  for (const cap of MARKETING_CAPABILITY_CATALOG) {
    const raw = overrides[cap.key]
    if (typeof raw !== 'string') continue
    if (cap.effect === 'destructive') {
      base[cap.key] = 'blocked'
      continue
    }
    if (cap.allowedStates.includes(raw as MatrixState)) {
      base[cap.key] = raw as MatrixState
    }
  }
  return base
}

export function strictestMatrixState(a: MatrixState, b: MatrixState): MatrixState {
  return MATRIX_STATE_RANK[a] <= MATRIX_STATE_RANK[b] ? a : b
}

export function strictestPreset(a: AutonomyPreset, b: AutonomyPreset): AutonomyPreset {
  return PRESET_RANK[a] <= PRESET_RANK[b] ? a : b
}
