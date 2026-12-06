import { invokeBackendFunction } from '@/lib/backendFunctions'
import { apiBinaryRequest, apiRequest } from '@/lib/apiClient'
import { strategyEngineDataClient } from '@/lib/strategyEngineDataClient'
import type {
  AgentAutonomyPolicy,
  AgentExecutionRun,
  AgentExecutionStep,
  AgentImprovementRecommendation,
  AgentLearningSignal,
  AgentShadowExperiment,
  StrategyAgentBinding,
  StrategyAgentProfile,
  StrategyAgentProfileUpdateInput,
  StrategyAdminChatRequest,
  StrategyAdminChatResponse,
  StrategyAssistantRoutingRule,
  StrategyAssistantRoutingRuleInput,
  StrategyChatMessage,
  StrategyChatSession,
  StrategyConceptCard,
  StrategyConversationAssistant,
  StrategyConversationAssistantInput,
  StrategyHandoffInput,
  StrategyLlmProvider,
  StrategyModelRoute,
  StrategyModelRouteInput,
  StrategyOutcomeInput,
  StrategyIngestionCapabilities,
  StrategyIngestionJob,
  StrategyIngestionJobInput,
  StrategyIngestionUploadInput,
  StrategyPack,
  StrategyPackBinding,
  StrategyPackBindingInput,
  StrategyPackInput,
  StrategyPackItem,
  StrategyPackItemInput,
  StrategyPackPublicationInput,
  StrategyPackPublicationResult,
  StrategyRecommendationInput,
  StrategyRetrievalQuery,
  StrategyWorkflowSpec,
  StrategySourceDocument,
  StrategySkill,
  ManagedStrategySkill,
  ManagedStrategySkillBinding,
  CreateStrategySkillInput,
  SaveStrategySkillDraftInput,
  StrategySkillPreviewInput,
  StrategySkillPreviewResult,
  SyncCoreSkillsReport,
  ReembedCardsResult,
} from '@/types/strategyEngine'

type DbRow = Record<string, unknown>

const requireData = async <T>(request: PromiseLike<{ data: T | null; error: unknown }>) => {
  const { data, error } = await request
  if (error) throw error
  return data as T
}

const optional = (value?: string) => value && value.trim() ? value.trim() : null
const numberOrDefault = (value: unknown, fallback: number) => Number.isFinite(Number(value)) ? Number(value) : fallback

const toArray = (value: string[] | undefined) => Array.isArray(value) ? value.map(item => item.trim()).filter(Boolean) : []
const stringValue = (value: unknown, fallback = '') => typeof value === 'string' ? value : fallback
const stringArray = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
const rowArray = (value: unknown): DbRow[] => Array.isArray(value) ? value.filter((item): item is DbRow => typeof item === 'object' && item !== null) : []
const boolValue = (value: unknown) => Boolean(value)

export function mapStrategyProfile(row: DbRow): StrategyAgentProfile {
  return {
    id: stringValue(row.id),
    profileKey: stringValue(row.profile_key),
    name: stringValue(row.name),
    description: stringValue(row.description) || undefined,
    purpose: stringValue(row.purpose) || undefined,
    allowedModules: stringArray(row.allowed_modules),
    allowedTools: stringArray(row.allowed_tools),
    forbiddenActions: stringArray(row.forbidden_actions),
    requiresHumanApprovalFor: stringArray(row.requires_human_approval_for),
    maxContextChars: numberOrDefault(row.max_context_chars, 5000),
    maxCards: numberOrDefault(row.max_cards, 8),
    maxChunks: numberOrDefault(row.max_chunks, 4),
    status: stringValue(row.status, 'active'),
  }
}

export function mapStrategyModelRoute(row: DbRow): StrategyModelRoute {
  return {
    id: stringValue(row.id),
    agentType: stringValue(row.agent_type),
    routingTier: stringValue(row.routing_tier, 'default'),
    provider: stringValue(row.provider),
    modelName: stringValue(row.model_name),
    fallbackModelName: stringValue(row.fallback_model_name) || undefined,
    maxInputTokens: numberOrDefault(row.max_input_tokens, 0),
    maxOutputTokens: numberOrDefault(row.max_output_tokens, 0),
    temperature: numberOrDefault(row.temperature, 0),
    maxCostPerRun: numberOrDefault(row.max_cost_per_run, 0),
    status: stringValue(row.status, 'active'),
  }
}

export function mapStrategyAssistant(row: DbRow): StrategyConversationAssistant {
  return {
    id: stringValue(row.id),
    organizationId: stringValue(row.organization_id),
    clientId: stringValue(row.client_id) || undefined,
    contractId: stringValue(row.contract_id) || undefined,
    name: stringValue(row.name),
    tone: stringValue(row.tone),
    status: stringValue(row.status, 'draft'),
    assistantRole: stringValue(row.assistant_role) || undefined,
    strategyProfileId: stringValue(row.strategy_profile_id) || undefined,
    routingPriority: numberOrDefault(row.routing_priority, 100),
    routingMetadata: typeof row.routing_metadata === 'object' && row.routing_metadata !== null ? row.routing_metadata as Record<string, unknown> : {},
    summaryEnabled: boolValue(row.summary_enabled),
    classificationEnabled: boolValue(row.classification_enabled),
    rules: rowArray(row.ai_assistant_routing_rules) as unknown as StrategyAssistantRoutingRule[],
  }
}

export function mapStrategyChatSession(row: DbRow): StrategyChatSession {
  return {
    id: stringValue(row.id),
    actorUserId: stringValue(row.actor_user_id) || undefined,
    organizationId: stringValue(row.organization_id) || undefined,
    clientId: stringValue(row.client_id) || undefined,
    contractId: stringValue(row.contract_id) || undefined,
    leadId: stringValue(row.presales_lead_id) || undefined,
    profileKey: stringValue(row.profile_key, 'growth_strategist'),
    title: stringValue(row.title, 'Nova conversa estrategica'),
    mode: stringValue(row.mode, 'general') as StrategyChatSession['mode'],
    status: stringValue(row.status, 'active'),
    contextSnapshot: typeof row.context_snapshot === 'object' && row.context_snapshot !== null ? row.context_snapshot as Record<string, unknown> : {},
    lastMessageAt: stringValue(row.last_message_at),
    createdAt: stringValue(row.created_at),
    updatedAt: stringValue(row.updated_at) || undefined,
  }
}

export function mapStrategyChatMessage(row: DbRow): StrategyChatMessage {
  return {
    id: stringValue(row.id),
    sessionId: stringValue(row.session_id),
    role: stringValue(row.role, 'assistant') as StrategyChatMessage['role'],
    content: stringValue(row.content),
    status: stringValue(row.status, 'completed'),
    modelProvider: stringValue(row.model_provider) || undefined,
    modelName: stringValue(row.model_name) || undefined,
    routingRuleId: stringValue(row.routing_rule_id) || undefined,
    inputTokens: numberOrDefault(row.input_tokens, 0),
    outputTokens: numberOrDefault(row.output_tokens, 0),
    safeContext: typeof row.safe_context === 'object' && row.safe_context !== null ? row.safe_context as Record<string, unknown> : {},
    toolResults: rowArray(row.tool_results),
    errorMessage: stringValue(row.error_message) || undefined,
    createdAt: stringValue(row.created_at),
  }
}

export function mapAgentExecutionRun(row: DbRow): AgentExecutionRun {
  return {
    id: stringValue(row.id),
    organizationId: stringValue(row.organization_id) || undefined,
    clientId: stringValue(row.client_id) || undefined,
    conversationId: stringValue(row.conversation_id) || undefined,
    runSource: stringValue(row.run_source, 'runtime'),
    profileKey: stringValue(row.profile_key),
    agentRole: stringValue(row.agent_role) || undefined,
    workflowKey: stringValue(row.workflow_key) || undefined,
    autonomyMode: stringValue(row.autonomy_mode, 'suggestion'),
    status: stringValue(row.status, 'queued'),
    riskLevel: stringValue(row.risk_level, 'medium'),
    confidence: numberOrDefault(row.confidence, 0),
    modelProvider: stringValue(row.model_provider) || undefined,
    modelName: stringValue(row.model_name) || undefined,
    inputTokens: numberOrDefault(row.input_tokens, 0),
    outputTokens: numberOrDefault(row.output_tokens, 0),
    estimatedCost: numberOrDefault(row.estimated_cost, 0),
    decisionSummary: stringValue(row.decision_summary),
    createdAt: stringValue(row.created_at),
    startedAt: stringValue(row.started_at) || undefined,
    completedAt: stringValue(row.completed_at) || undefined,
  }
}

export function mapAgentExecutionStep(row: DbRow): AgentExecutionStep {
  return {
    id: stringValue(row.id),
    runId: stringValue(row.run_id),
    stepKey: stringValue(row.step_key),
    stepType: stringValue(row.step_type),
    status: stringValue(row.status, 'queued'),
    attemptNumber: numberOrDefault(row.attempt_number, 1),
    modelName: stringValue(row.model_name) || undefined,
    promptHash: stringValue(row.prompt_hash) || undefined,
    contextHash: stringValue(row.context_hash) || undefined,
    latencyMs: numberOrDefault(row.latency_ms, 0),
    estimatedCost: numberOrDefault(row.estimated_cost, 0),
    warnings: stringArray(row.warnings),
    createdAt: stringValue(row.created_at),
  }
}

export function mapAgentAutonomyPolicy(row: DbRow): AgentAutonomyPolicy {
  return {
    id: stringValue(row.id),
    organizationId: stringValue(row.organization_id) || undefined,
    clientId: stringValue(row.client_id) || undefined,
    assistantId: stringValue(row.assistant_id) || undefined,
    profileKey: stringValue(row.profile_key) || undefined,
    channel: stringValue(row.channel) || undefined,
    intentKey: stringValue(row.intent_key) || undefined,
    stageKey: stringValue(row.stage_key) || undefined,
    actionKey: stringValue(row.action_key) || undefined,
    autonomyMode: stringValue(row.autonomy_mode, 'suggestion'),
    riskLevel: stringValue(row.risk_level, 'medium'),
    confidenceThreshold: numberOrDefault(row.confidence_threshold, 0.75),
    status: stringValue(row.status, 'active'),
    config: typeof row.config === 'object' && row.config !== null ? row.config as Record<string, unknown> : {},
    createdAt: stringValue(row.created_at),
  }
}

export function mapStrategyWorkflowSpec(row: DbRow): StrategyWorkflowSpec {
  return {
    id: stringValue(row.id),
    workflowKey: stringValue(row.workflow_key),
    name: stringValue(row.name),
    description: stringValue(row.description),
    profileKey: stringValue(row.profile_key),
    workflowType: stringValue(row.workflow_type, 'strategic'),
    maxSubagents: numberOrDefault(row.max_subagents, 0),
    maxRetriesPerNode: numberOrDefault(row.max_retries_per_node, 0),
    maxCostPerRun: numberOrDefault(row.max_cost_per_run, 0),
    status: stringValue(row.status, 'active'),
    version: numberOrDefault(row.version, 1),
  }
}

export function mapAgentLearningSignal(row: DbRow): AgentLearningSignal {
  return {
    id: stringValue(row.id),
    runId: stringValue(row.run_id) || undefined,
    organizationId: stringValue(row.organization_id) || undefined,
    profileKey: stringValue(row.profile_key),
    signalType: stringValue(row.signal_type),
    targetType: stringValue(row.target_type),
    targetId: stringValue(row.target_id) || undefined,
    signalScore: numberOrDefault(row.signal_score, 0),
    confidence: numberOrDefault(row.confidence, 0),
    createdAt: stringValue(row.created_at),
  }
}

export function mapAgentImprovementRecommendation(row: DbRow): AgentImprovementRecommendation {
  return {
    id: stringValue(row.id),
    organizationId: stringValue(row.organization_id) || undefined,
    profileKey: stringValue(row.profile_key),
    recommendationType: stringValue(row.recommendation_type),
    title: stringValue(row.title),
    rationale: stringValue(row.rationale),
    targetType: stringValue(row.target_type) || undefined,
    targetId: stringValue(row.target_id) || undefined,
    status: stringValue(row.status, 'proposed'),
    riskLevel: stringValue(row.risk_level, 'medium'),
    createdAt: stringValue(row.created_at),
  }
}

export function mapAgentShadowExperiment(row: DbRow): AgentShadowExperiment {
  return {
    id: stringValue(row.id),
    recommendationId: stringValue(row.recommendation_id) || undefined,
    organizationId: stringValue(row.organization_id) || undefined,
    experimentKey: stringValue(row.experiment_key),
    baselineVersion: stringValue(row.baseline_version, 'current'),
    candidateVersion: stringValue(row.candidate_version),
    status: stringValue(row.status, 'running'),
    sampleSize: numberOrDefault(row.sample_size, 0),
    successMetric: stringValue(row.success_metric, 'quality_score'),
    baselineScore: row.baseline_score === null || row.baseline_score === undefined ? undefined : numberOrDefault(row.baseline_score, 0),
    candidateScore: row.candidate_score === null || row.candidate_score === undefined ? undefined : numberOrDefault(row.candidate_score, 0),
    resultSummary: stringValue(row.result_summary),
    createdAt: stringValue(row.created_at),
  }
}

export function mapStrategyPack(row: DbRow): StrategyPack {
  return {
    id: stringValue(row.id),
    currentReleaseId: stringValue(row.current_release_id) || undefined,
    packKey: stringValue(row.pack_key),
    name: stringValue(row.name),
    description: stringValue(row.description),
    scope: stringValue(row.scope, 'internal'),
    visibility: stringValue(row.visibility, 'internal_only'),
    sourceKind: stringValue(row.source_kind, 'manual'),
    sourceTitle: stringValue(row.source_title),
    status: stringValue(row.status, 'draft'),
    version: numberOrDefault(row.version, 1),
    targetProfileKeys: stringArray(row.target_profile_keys),
    targetModules: stringArray(row.target_modules),
    governanceVersion: numberOrDefault(row.governance_version, 1),
    allowedAgentProfileKeys: stringArray(row.allowed_agent_profile_keys).length ? stringArray(row.allowed_agent_profile_keys) : stringArray(row.target_profile_keys),
    blockedAgentProfileKeys: stringArray(row.blocked_agent_profile_keys),
    metadata: typeof row.metadata === 'object' && row.metadata !== null ? row.metadata as Record<string, unknown> : {},
    createdAt: stringValue(row.created_at),
    updatedAt: stringValue(row.updated_at),
  }
}

export function mapStrategyPackItem(row: DbRow): StrategyPackItem {
  return {
    id: stringValue(row.id),
    packId: stringValue(row.pack_id),
    itemType: stringValue(row.item_type, 'concept_card'),
    title: stringValue(row.title),
    summary: stringValue(row.summary),
    body: stringValue(row.body),
    profileKeys: stringArray(row.profile_keys),
    stageTags: stringArray(row.stage_tags),
    retrievalTags: stringArray(row.retrieval_tags),
    sourceReference: stringValue(row.source_reference) || undefined,
    sourceDocumentId: stringValue(row.source_document_id) || undefined,
    sourceOrigin: stringValue(row.source_origin) || undefined,
    contentHash: stringValue(row.content_hash) || undefined,
    status: stringValue(row.status, 'proposed'),
    priority: numberOrDefault(row.priority, 100),
    confidence: row.confidence === undefined || row.confidence === null ? undefined : numberOrDefault(row.confidence, 0),
    reviewReason: stringValue(row.review_reason) || undefined,
    payload: typeof row.payload === 'object' && row.payload !== null ? row.payload as Record<string, unknown> : {},
    createdAt: stringValue(row.created_at),
    updatedAt: stringValue(row.updated_at),
  }
}

export function mapStrategyPackBinding(row: DbRow): StrategyPackBinding {
  return {
    id: stringValue(row.id),
    packId: stringValue(row.pack_id),
    organizationId: stringValue(row.organization_id) || undefined,
    profileKey: stringValue(row.profile_key) || undefined,
    moduleKey: stringValue(row.module_key) || undefined,
    channel: stringValue(row.channel) || undefined,
    workflowKey: stringValue(row.workflow_key) || undefined,
    status: stringValue(row.status, 'active'),
    priority: numberOrDefault(row.priority, 100),
    config: typeof row.config === 'object' && row.config !== null ? row.config as Record<string, unknown> : {},
    createdAt: stringValue(row.created_at),
    updatedAt: stringValue(row.updated_at),
  }
}

export function mapStrategyIngestionJob(row: DbRow): StrategyIngestionJob {
  return {
    id: stringValue(row.id),
    packId: stringValue(row.pack_id) || undefined,
    documentId: stringValue(row.document_id) || undefined,
    sourceName: stringValue(row.source_name),
    sourceKind: stringValue(row.source_kind, 'document'),
    fileName: stringValue(row.file_name) || undefined,
    status: stringValue(row.status, 'uploaded'),
    currentStep: stringValue(row.current_step, 'upload'),
    mimeType: stringValue(row.mime_type) || undefined,
    byteSize: row.byte_size === undefined || row.byte_size === null ? undefined : numberOrDefault(row.byte_size, 0),
    sha256: stringValue(row.sha256) || undefined,
    attempt: numberOrDefault(row.attempt_count, 0),
    recoverableError: stringValue(row.error_message)
      ? { message: stringValue(row.error_message), recoverable: stringValue(row.failure_class) === 'recoverable' }
      : undefined,
    proposedCounts: typeof row.proposed_counts === 'object' && row.proposed_counts !== null ? row.proposed_counts as Record<string, unknown> : {},
    errorMessage: stringValue(row.error_message) || undefined,
    metadata: typeof row.metadata === 'object' && row.metadata !== null ? row.metadata as Record<string, unknown> : {},
    createdAt: stringValue(row.created_at),
    updatedAt: stringValue(row.updated_at),
  }
}

export function buildRecommendationPayload(input: StrategyRecommendationInput) {
  return {
    organization_id: optional(input.organizationId),
    client_id: optional(input.clientId),
    profile_key: input.profileKey,
    objective: input.objective.trim(),
    audience: input.audience.trim(),
    stage: input.stage,
    action: input.action.trim(),
    channel: input.channel.trim(),
    owner: input.owner.trim(),
    metric: input.metric.trim(),
    next_step: input.nextStep.trim(),
    confidence: input.confidence,
    requires_approval: input.requiresApproval,
    supporting_cards: input.supportingCards,
  }
}

export function buildHandoffPayload(input: StrategyHandoffInput) {
  return {
    organization_id: optional(input.organizationId),
    client_id: optional(input.clientId),
    source_profile_key: input.sourceProfileKey,
    target_profile_key: input.targetProfileKey,
    reason: input.reason.trim(),
    requested_output: input.requestedOutput?.trim() || '',
    related_module: optional(input.relatedModule),
    related_record_id: optional(input.relatedRecordId),
    urgency: input.urgency || 'normal',
    context_summary: input.contextSummary?.trim() || '',
    allowed_tools: input.allowedTools || [],
    status: 'pending',
  }
}

export function buildOutcomePayload(input: StrategyOutcomeInput) {
  return {
    organization_id: optional(input.organizationId),
    client_id: optional(input.clientId),
    event_type: input.eventType,
    recommendation_id: optional(input.recommendationId),
    handoff_id: optional(input.handoffId),
    lead_id: optional(input.leadId),
    conversation_id: optional(input.conversationId),
    proposal_id: optional(input.proposalId),
    campaign_id: optional(input.campaignId),
    content_item_id: optional(input.contentItemId),
    outcome_score: input.outcomeScore ?? null,
    metadata: input.metadata || {},
  }
}

export function buildStrategyProfilePayload(input: StrategyAgentProfileUpdateInput) {
  return {
    status: input.status,
    max_context_chars: input.maxContextChars,
    max_cards: input.maxCards,
    max_chunks: input.maxChunks,
    allowed_modules: toArray(input.allowedModules),
    allowed_tools: toArray(input.allowedTools),
    forbidden_actions: toArray(input.forbiddenActions),
    requires_human_approval_for: toArray(input.requiresHumanApprovalFor),
  }
}

export function buildStrategyModelRoutePayload(input: StrategyModelRouteInput) {
  return {
    ...(input.id ? { id: input.id } : {}),
    agent_type: input.agentType.trim(),
    routing_tier: input.routingTier || 'default',
    provider: input.provider.trim(),
    model_name: input.modelName.trim(),
    fallback_model_name: input.fallbackModelName?.trim() || null,
    max_input_tokens: input.maxInputTokens ?? 8000,
    max_output_tokens: input.maxOutputTokens ?? 1200,
    temperature: input.temperature ?? 0.4,
    max_cost_per_run: input.maxCostPerRun ?? 0,
    status: input.status || 'active',
  }
}

export function buildStrategyAssistantPayload(input: StrategyConversationAssistantInput) {
  return {
    ...(input.id ? { id: input.id } : {}),
    organization_id: input.organizationId,
    client_id: optional(input.clientId),
    contract_id: optional(input.contractId),
    name: input.name.trim(),
    tone: input.tone.trim() || 'consultivo',
    status: input.status || 'draft',
    assistant_role: input.assistantRole,
    strategy_profile_id: optional(input.strategyProfileId),
    routing_priority: input.routingPriority,
    routing_metadata: input.routingMetadata || {},
    summary_enabled: input.summaryEnabled ?? true,
    classification_enabled: input.classificationEnabled ?? true,
  }
}

export function buildAssistantRoutingRulePayload(input: StrategyAssistantRoutingRuleInput) {
  return {
    ...(input.id ? { id: input.id } : {}),
    assistant_id: input.assistantId,
    channel: optional(input.channel),
    required_role: optional(input.requiredRole),
    stage_keys: toArray(input.stageKeys),
    intent_keys: toArray(input.intentKeys),
    keyword_patterns: toArray(input.keywordPatterns),
    default_rule: Boolean(input.defaultRule),
    score_weight: input.scoreWeight ?? 10,
    lock_role_minutes: input.lockRoleMinutes ?? 30,
    status: input.status || 'active',
    config: input.config || {},
  }
}

export function buildStrategyPackPayload(input: StrategyPackInput) {
  return {
    ...(input.id ? { id: input.id } : {}),
    pack_key: input.packKey.trim(),
    name: input.name.trim(),
    description: input.description?.trim() || '',
    scope: input.scope || 'internal',
    visibility: input.visibility || 'internal_only',
    source_kind: input.sourceKind || 'manual',
    source_title: input.sourceTitle?.trim() || '',
    status: input.status || 'draft',
    version: input.version ?? 1,
    target_profile_keys: toArray(input.targetProfileKeys),
    target_modules: toArray(input.targetModules),
    metadata: input.metadata || {},
  }
}

export function buildStrategyPackItemPayload(input: StrategyPackItemInput) {
  return {
    ...(input.id ? { id: input.id } : {}),
    pack_id: input.packId,
    item_type: input.itemType || 'concept_card',
    title: input.title.trim(),
    summary: input.summary?.trim() || '',
    body: input.body?.trim() || '',
    profile_keys: toArray(input.profileKeys),
    stage_tags: toArray(input.stageTags),
    retrieval_tags: toArray(input.retrievalTags),
    source_reference: optional(input.sourceReference),
    status: input.status || 'proposed',
    priority: input.priority ?? 100,
    payload: input.payload || {},
  }
}

export function buildStrategyPackBindingPayload(input: StrategyPackBindingInput) {
  return {
    ...(input.id ? { id: input.id } : {}),
    pack_id: input.packId,
    organization_id: optional(input.organizationId),
    profile_key: optional(input.profileKey),
    module_key: optional(input.moduleKey),
    channel: optional(input.channel),
    workflow_key: optional(input.workflowKey),
    status: input.status || 'active',
    priority: input.priority ?? 100,
    config: input.config || {},
  }
}

export function buildStrategyIngestionJobPayload(input: StrategyIngestionJobInput) {
  return {
    pack_id: optional(input.packId),
    document_id: optional(input.documentId),
    source_name: input.sourceName.trim(),
    source_kind: input.sourceKind || 'document',
    file_name: optional(input.fileName),
    status: input.status || 'uploaded',
    current_step: input.currentStep || 'upload',
    proposed_counts: input.proposedCounts || {},
    metadata: input.metadata || {},
  }
}

export const strategyEngineService = {
  async getAgentProfiles() {
    const data = await requireData<DbRow[]>(strategyEngineDataClient.from('yux_strategy_agent_profiles').select('*').order('profile_key'))
    return data.map(mapStrategyProfile)
  },

  async updateAgentProfile(input: StrategyAgentProfileUpdateInput) {
    return requireData<DbRow>(
      strategyEngineDataClient
        .from('yux_strategy_agent_profiles')
        .update(buildStrategyProfilePayload(input))
        .eq('id', input.id)
        .select()
        .single(),
    )
  },

  async getSkills() {
    return requireData<StrategySkill[]>(strategyEngineDataClient.from('yux_strategy_skills').select('*').order('skill_key'))
  },

  async getConceptCards(filters: { profileKey?: string; stage?: string; visibility?: string } = {}) {
    let query = strategyEngineDataClient.from('yux_strategy_concept_cards').select('*').order('updated_at', { ascending: false })
    if (filters.profileKey) query = query.contains('allowed_agent_profile_keys', [filters.profileKey])
    if (filters.stage) query = query.contains('stage_tags', [filters.stage])
    if (filters.visibility) query = query.eq('visibility', filters.visibility)
    return requireData<StrategyConceptCard[]>(query)
  },

  async getSourceDocuments(filters: { visibility?: string } = {}) {
    let query = strategyEngineDataClient.from('yux_strategy_source_documents').select('*').order('updated_at', { ascending: false })
    if (filters.visibility) query = query.eq('visibility', filters.visibility)
    return requireData<StrategySourceDocument[]>(query)
  },

  async getKnowledgeStats() {
    const [documents, chunks, assets, cards, retrievals] = await Promise.all([
      strategyEngineDataClient.from('yux_strategy_source_documents').select('id', { count: 'exact', head: true }),
      strategyEngineDataClient.from('yux_strategy_source_chunks').select('id', { count: 'exact', head: true }),
      strategyEngineDataClient.from('yux_strategy_source_assets').select('id', { count: 'exact', head: true }),
      strategyEngineDataClient.from('yux_strategy_concept_cards').select('id', { count: 'exact', head: true }),
      strategyEngineDataClient.from('yux_strategy_retrieval_queries').select('id', { count: 'exact', head: true }),
    ])
    const errors = [documents.error, chunks.error, assets.error, cards.error, retrievals.error].filter(Boolean)
    if (errors.length > 0) throw errors[0]
    return {
      documents: documents.count || 0,
      chunks: chunks.count || 0,
      assets: assets.count || 0,
      cards: cards.count || 0,
      retrievals: retrievals.count || 0,
    }
  },

  async getRetrievalQueries(filters: { profileKey?: string; limit?: number } = {}) {
    let query = strategyEngineDataClient.from('yux_strategy_retrieval_queries').select('*').order('created_at', { ascending: false }).limit(filters.limit || 50)
    if (filters.profileKey) query = query.eq('profile_key', filters.profileKey)
    return requireData<StrategyRetrievalQuery[]>(query)
  },

  async getAgentBindings(filters: { profileId?: string } = {}) {
    let query = strategyEngineDataClient.from('yux_strategy_agent_bindings').select('*').order('created_at', { ascending: false })
    if (filters.profileId) query = query.eq('profile_id', filters.profileId)
    return requireData<StrategyAgentBinding[]>(query)
  },

  async getLlmProviders() {
    return requireData<StrategyLlmProvider[]>(
      strategyEngineDataClient
        .from('platform_provider_connections')
        .select('*')
        .eq('provider_type', 'llm')
        .order('provider_key'),
    )
  },

  async getModelRoutes(filters: { agentType?: string } = {}) {
    let query = strategyEngineDataClient.from('model_routing_rules').select('*').order('agent_type').order('routing_tier')
    if (filters.agentType) query = query.eq('agent_type', filters.agentType)
    const data = await requireData<DbRow[]>(query)
    return data.map(mapStrategyModelRoute)
  },

  async upsertModelRoute(input: StrategyModelRouteInput) {
    const payload = buildStrategyModelRoutePayload(input)
    const mutation = input.id
      ? strategyEngineDataClient.from('model_routing_rules').update(payload).eq('id', input.id)
      : strategyEngineDataClient.from('model_routing_rules').insert(payload)
    const data = await requireData<DbRow>(mutation.select().single())
    return mapStrategyModelRoute(data)
  },

  async getClientOrganizations() {
    const data = await requireData<DbRow[]>(
      strategyEngineDataClient
        .from('organizations')
        .select('id, name, slug, kind, client_id, is_internal_growth_workspace, workspace_purpose, strategy_pack_scope')
        .order('name'),
    )
    return data
      .filter(row => stringValue(row.kind) === 'client' || boolValue(row.is_internal_growth_workspace))
      .map(row => ({
        id: stringValue(row.id),
        name: stringValue(row.name),
        slug: stringValue(row.slug) || undefined,
        kind: stringValue(row.kind) || undefined,
        clientId: stringValue(row.client_id) || undefined,
        isInternalGrowthWorkspace: boolValue(row.is_internal_growth_workspace),
        workspacePurpose: stringValue(row.workspace_purpose, 'client_delivery'),
        strategyPackScope: stringValue(row.strategy_pack_scope, 'client'),
      }))
  },

  async getStrategyPacks(filters: { status?: string; scope?: string } = {}) {
    let query = strategyEngineDataClient.from('yux_strategy_packs').select('*').order('updated_at', { ascending: false })
    if (filters.status) query = query.eq('status', filters.status)
    if (filters.scope) query = query.eq('scope', filters.scope)
    const data = await requireData<DbRow[]>(query)
    return data.map(mapStrategyPack)
  },

  async upsertStrategyPack(input: StrategyPackInput) {
    const payload = buildStrategyPackPayload(input)
    const mutation = input.id
      ? strategyEngineDataClient.from('yux_strategy_packs').update(payload).eq('id', input.id)
      : strategyEngineDataClient.from('yux_strategy_packs').insert(payload)
    const data = await requireData<DbRow>(mutation.select().single())
    return mapStrategyPack(data)
  },

  async getStrategyPackItems(filters: { packId?: string; status?: string; itemType?: string } = {}) {
    let query = strategyEngineDataClient.from('yux_strategy_pack_items').select('*').order('priority').order('updated_at', { ascending: false })
    if (filters.packId) query = query.eq('pack_id', filters.packId)
    if (filters.status) query = query.eq('status', filters.status)
    if (filters.itemType) query = query.eq('item_type', filters.itemType)
    const data = await requireData<DbRow[]>(query)
    return data.map(mapStrategyPackItem)
  },

  async upsertStrategyPackItem(input: StrategyPackItemInput) {
    const payload = buildStrategyPackItemPayload(input)
    const mutation = input.id
      ? strategyEngineDataClient.from('yux_strategy_pack_items').update(payload).eq('id', input.id)
      : strategyEngineDataClient.from('yux_strategy_pack_items').insert(payload)
    const data = await requireData<DbRow>(mutation.select().single())
    return mapStrategyPackItem(data)
  },

  async updateStrategyPackItemStatus(id: string, status: string) {
    const data = await requireData<DbRow>(
      strategyEngineDataClient
        .from('yux_strategy_pack_items')
        .update({ status })
        .eq('id', id)
        .select()
        .single(),
    )
    return mapStrategyPackItem(data)
  },

  async getStrategyPackBindings(filters: { packId?: string; organizationId?: string } = {}) {
    let query = strategyEngineDataClient.from('yux_strategy_pack_bindings').select('*').order('priority').order('updated_at', { ascending: false })
    if (filters.packId) query = query.eq('pack_id', filters.packId)
    if (filters.organizationId) query = query.eq('organization_id', filters.organizationId)
    const data = await requireData<DbRow[]>(query)
    return data.map(mapStrategyPackBinding)
  },

  async upsertStrategyPackBinding(input: StrategyPackBindingInput) {
    const payload = buildStrategyPackBindingPayload(input)
    const mutation = input.id
      ? strategyEngineDataClient.from('yux_strategy_pack_bindings').update(payload).eq('id', input.id)
      : strategyEngineDataClient.from('yux_strategy_pack_bindings').insert(payload)
    const data = await requireData<DbRow>(mutation.select().single())
    return mapStrategyPackBinding(data)
  },

  async getStrategyIngestionJobs(filters: { packId?: string; status?: string } = {}) {
    let query = strategyEngineDataClient.from('yux_strategy_ingestion_jobs').select('*').order('created_at', { ascending: false })
    if (filters.packId) query = query.eq('pack_id', filters.packId)
    if (filters.status) query = query.eq('status', filters.status)
    const data = await requireData<DbRow[]>(query)
    return data.map(mapStrategyIngestionJob)
  },

  getStrategyIngestionCapabilities() {
    return apiRequest<StrategyIngestionCapabilities>('/strategy-engine/ingestion-capabilities')
  },

  retryStrategyIngestion(ingestionId: string) {
    return apiRequest(`/strategy-engine/ingestions/${ingestionId}/retry`, { method: 'POST' })
  },

  async createStrategyIngestionJob(input: StrategyIngestionUploadInput) {
    const ingestion = await apiRequest<{ ingestionId: string }>(`/strategy-engine/packs/${input.packId}/ingestions`, {
      method: 'POST',
      body: {
        fileName: input.file.name,
        mimeType: strategyFileMimeType(input.file),
        byteSize: input.file.size,
        sourceName: input.sourceName,
        sourceKind: input.sourceKind,
      },
    })
    await apiBinaryRequest(`/strategy-engine/ingestions/${ingestion.ingestionId}/file`, input.file)
    return apiRequest(`/strategy-engine/ingestions/${ingestion.ingestionId}`)
  },

  async reviewStrategyPackItem(
    id: string,
    status: 'approved' | 'rejected' | 'proposed',
    reason: string,
    changes?: { title?: string; principle?: string },
  ) {
    const row = await apiRequest<DbRow>(`/strategy-engine/pack-items/${id}/review`, {
      method: 'PATCH',
      body: { status, reason, changes },
    })
    return mapStrategyPackItem(row)
  },

  publishStrategyPack(packId: string, input: StrategyPackPublicationInput) {
    return apiRequest<StrategyPackPublicationResult>(`/strategy-engine/packs/${packId}/publications`, {
      method: 'POST', body: input,
    })
  },

  async getConversationAssistants(filters: { organizationId?: string } = {}) {
    let query = strategyEngineDataClient
      .from('ai_assistants')
      .select('*, ai_assistant_routing_rules(*)')
      .order('updated_at', { ascending: false })
    if (filters.organizationId) query = query.eq('organization_id', filters.organizationId)
    const data = await requireData<DbRow[]>(query)
    return data.map(mapStrategyAssistant)
  },

  async upsertConversationAssistant(input: StrategyConversationAssistantInput) {
    const payload = buildStrategyAssistantPayload(input)
    const mutation = input.id
      ? strategyEngineDataClient.from('ai_assistants').update(payload).eq('id', input.id)
      : strategyEngineDataClient.from('ai_assistants').insert(payload)
    const data = await requireData<DbRow>(mutation.select().single())
    return mapStrategyAssistant(data)
  },

  async upsertAssistantRoutingRule(input: StrategyAssistantRoutingRuleInput) {
    const payload = buildAssistantRoutingRulePayload(input)
    const mutation = input.id
      ? strategyEngineDataClient.from('ai_assistant_routing_rules').update(payload).eq('id', input.id)
      : strategyEngineDataClient.from('ai_assistant_routing_rules').insert(payload)
    return requireData<StrategyAssistantRoutingRule>(mutation.select().single())
  },

  async upsertAgentBinding(input: Record<string, unknown>) {
    return requireData<StrategyAgentBinding>(strategyEngineDataClient.from('yux_strategy_agent_bindings').upsert(input).select().single())
  },

  async getRecommendations(filters: { profileKey?: string; status?: string } = {}) {
    let query = strategyEngineDataClient.from('yux_strategy_agent_recommendations').select('*').order('created_at', { ascending: false })
    if (filters.profileKey) query = query.eq('profile_key', filters.profileKey)
    if (filters.status) query = query.eq('status', filters.status)
    return requireData<DbRow[]>(query)
  },

  async createRecommendation(input: StrategyRecommendationInput) {
    return requireData<DbRow>(strategyEngineDataClient.from('yux_strategy_agent_recommendations').insert(buildRecommendationPayload(input)).select().single())
  },

  async createHandoff(input: StrategyHandoffInput) {
    return requireData<DbRow>(strategyEngineDataClient.from('yux_strategy_agent_handoffs').insert(buildHandoffPayload(input)).select().single())
  },

  async updateHandoffStatus(id: string, status: string) {
    return requireData<DbRow>(strategyEngineDataClient.from('yux_strategy_agent_handoffs').update({ status }).eq('id', id).select().single())
  },

  async recordOutcome(input: StrategyOutcomeInput) {
    return requireData<DbRow>(strategyEngineDataClient.from('yux_strategy_outcome_events').insert(buildOutcomePayload(input)).select().single())
  },

  async getObjectionPlaybook(filters: { categoryKey?: string; visibility?: string } = {}) {
    let query = strategyEngineDataClient.from('yux_objection_playbook_items').select('*').order('category_key')
    if (filters.categoryKey) query = query.eq('category_key', filters.categoryKey)
    if (filters.visibility) query = query.eq('visibility', filters.visibility)
    return requireData<DbRow[]>(query)
  },

  async getMetricsSnapshots(filters: { organizationId?: string } = {}) {
    let query = strategyEngineDataClient.from('yux_metrics_cash_snapshots').select('*').order('snapshot_date', { ascending: false }).limit(50)
    if (filters.organizationId) query = query.eq('organization_id', filters.organizationId)
    return requireData<DbRow[]>(query)
  },

  async getAgentExecutionRuns(filters: { organizationId?: string; status?: string; limit?: number } = {}) {
    let query = strategyEngineDataClient.from('agent_execution_runs').select('*').order('created_at', { ascending: false }).limit(filters.limit || 25)
    if (filters.organizationId) query = query.eq('organization_id', filters.organizationId)
    if (filters.status) query = query.eq('status', filters.status)
    const data = await requireData<DbRow[]>(query)
    return data.map(mapAgentExecutionRun)
  },

  async getAgentExecutionSteps(runId: string) {
    if (!runId) return []
    const data = await requireData<DbRow[]>(
      strategyEngineDataClient
        .from('agent_execution_steps')
        .select('*')
        .eq('run_id', runId)
        .order('created_at', { ascending: true }),
    )
    return data.map(mapAgentExecutionStep)
  },

  async getAgentAutonomyPolicies(filters: { organizationId?: string; profileKey?: string } = {}) {
    let query = strategyEngineDataClient.from('agent_autonomy_policies').select('*').order('created_at', { ascending: false })
    if (filters.organizationId) query = query.eq('organization_id', filters.organizationId)
    if (filters.profileKey) query = query.eq('profile_key', filters.profileKey)
    const data = await requireData<DbRow[]>(query)
    return data.map(mapAgentAutonomyPolicy)
  },

  async getStrategyWorkflowSpecs() {
    const data = await requireData<DbRow[]>(strategyEngineDataClient.from('strategy_workflow_specs').select('*').order('workflow_key').order('version', { ascending: false }))
    return data.map(mapStrategyWorkflowSpec)
  },

  async getAgentLearningSignals(filters: { organizationId?: string; profileKey?: string; limit?: number } = {}) {
    let query = strategyEngineDataClient.from('agent_learning_signals').select('*').order('created_at', { ascending: false }).limit(filters.limit || 50)
    if (filters.organizationId) query = query.eq('organization_id', filters.organizationId)
    if (filters.profileKey) query = query.eq('profile_key', filters.profileKey)
    const data = await requireData<DbRow[]>(query)
    return data.map(mapAgentLearningSignal)
  },

  async getAgentImprovementRecommendations(filters: { status?: string; limit?: number } = {}) {
    let query = strategyEngineDataClient.from('agent_improvement_recommendations').select('*').order('created_at', { ascending: false }).limit(filters.limit || 50)
    if (filters.status) query = query.eq('status', filters.status)
    const data = await requireData<DbRow[]>(query)
    return data.map(mapAgentImprovementRecommendation)
  },

  async getAgentShadowExperiments(filters: { status?: string; limit?: number } = {}) {
    let query = strategyEngineDataClient.from('agent_shadow_experiments').select('*').order('created_at', { ascending: false }).limit(filters.limit || 50)
    if (filters.status) query = query.eq('status', filters.status)
    const data = await requireData<DbRow[]>(query)
    return data.map(mapAgentShadowExperiment)
  },

  async getStrategyChatSessions() {
    const data = await requireData<DbRow[]>(
      strategyEngineDataClient
        .from('yux_strategy_chat_sessions')
        .select('*')
        .eq('profile_key', 'growth_strategist')
        .eq('status', 'active')
        .order('last_message_at', { ascending: false })
        .limit(20),
    )
    return data.map(mapStrategyChatSession)
  },

  async getStrategyChatMessages(sessionId: string) {
    if (!sessionId) return []
    const data = await requireData<DbRow[]>(
      strategyEngineDataClient
        .from('yux_strategy_chat_messages')
        .select('*')
        .eq('session_id', sessionId)
        .order('created_at', { ascending: true }),
    )
    return data.map(mapStrategyChatMessage)
  },

  async runStrategyAdminChat(input: StrategyAdminChatRequest): Promise<StrategyAdminChatResponse> {
    const row = await invokeBackendFunction<{
      session: DbRow
      userMessage: DbRow
      assistantMessage: DbRow
      pending?: boolean
      jobId?: string | number
      route?: StrategyAdminChatResponse['route']
    }>('run-strategy-admin-chat', input)
    return {
      session: mapStrategyChatSession(row.session),
      userMessage: mapStrategyChatMessage(row.userMessage),
      assistantMessage: mapStrategyChatMessage(row.assistantMessage),
      pending: row.pending,
      jobId: row.jobId === undefined ? undefined : String(row.jobId),
      route: row.route,
    }
  },

  async listManagedSkills(): Promise<ManagedStrategySkill[]> {
    const response = await apiRequest<{ skills: ManagedStrategySkill[] }>('/strategy-engine/skills')
    return response.skills ?? []
  },

  async createManagedSkill(input: CreateStrategySkillInput): Promise<ManagedStrategySkill> {
    const response = await apiRequest<{ skill: ManagedStrategySkill }>('/strategy-engine/skills', {
      method: 'POST',
      body: input,
    })
    return response.skill
  },

  async saveSkillDraft(skillId: string, input: SaveStrategySkillDraftInput): Promise<ManagedStrategySkill> {
    const response = await apiRequest<{ skill: ManagedStrategySkill }>(`/strategy-engine/skills/${skillId}/draft`, {
      method: 'POST',
      body: input,
    })
    return response.skill
  },

  async publishSkill(skillId: string, input: { versionId?: string; changeNote?: string } = {}): Promise<ManagedStrategySkill> {
    const response = await apiRequest<{ skill: ManagedStrategySkill }>(`/strategy-engine/skills/${skillId}/publish`, {
      method: 'POST',
      body: input,
    })
    return response.skill
  },

  async rollbackSkill(skillId: string, targetVersionId: string, note = 'Rollback via Admin'): Promise<ManagedStrategySkill> {
    const response = await apiRequest<{ skill: ManagedStrategySkill }>(`/strategy-engine/skills/${skillId}/rollback`, {
      method: 'POST',
      body: { targetVersionId, note },
    })
    return response.skill
  },

  async replaceSkillBindings(skillId: string, bindings: ManagedStrategySkillBinding[]): Promise<ManagedStrategySkill> {
    const response = await apiRequest<{ skill: ManagedStrategySkill }>(`/strategy-engine/skills/${skillId}/bindings`, {
      method: 'PUT',
      body: { bindings },
    })
    return response.skill
  },

  async syncCoreSkills(): Promise<SyncCoreSkillsReport> {
    const response = await apiRequest<{ report: SyncCoreSkillsReport }>('/strategy-engine/skills/sync-core', {
      method: 'POST',
      body: {},
    })
    return response.report
  },

  async previewSkills(input: StrategySkillPreviewInput): Promise<StrategySkillPreviewResult> {
    return apiRequest<StrategySkillPreviewResult>('/strategy-engine/skills/preview', {
      method: 'POST',
      body: input,
    })
  },

  async reembedStrategyCards(options: { dryRun?: boolean; batchSize?: number } = {}): Promise<ReembedCardsResult> {
    const response = await apiRequest<{ result: ReembedCardsResult }>('/strategy-engine/reembed-cards', {
      method: 'POST',
      body: options,
    })
    return response.result
  },
}

export async function waitForStrategyChatCompletion(input: {
  sessionId: string
  assistantMessageId: string
  loadMessages?: (sessionId: string) => Promise<StrategyChatMessage[]>
  timeoutMs?: number
  intervalMs?: number
  signal?: AbortSignal
}) {
  const loadMessages = input.loadMessages ?? strategyEngineService.getStrategyChatMessages
  const timeoutMs = input.timeoutMs ?? 180_000
  const intervalMs = input.intervalMs ?? 2_000
  const deadline = Date.now() + timeoutMs

  while (Date.now() < deadline) {
    if (input.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    const messages = await loadMessages(input.sessionId)
    const assistant = messages.find(message => message.id === input.assistantMessageId)
    if (assistant?.status === 'completed' || assistant?.status === 'failed') {
      return { messages, assistant }
    }
    await wait(intervalMs, input.signal)
  }
  throw new Error('A analise estrategica excedeu o tempo de espera. Ela pode continuar processando em segundo plano.')
}

function wait(milliseconds: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timeout = window.setTimeout(resolve, milliseconds)
    signal?.addEventListener('abort', () => {
      window.clearTimeout(timeout)
      reject(new DOMException('Aborted', 'AbortError'))
    }, { once: true })
  })
}

function strategyFileMimeType(file: File) {
  if (file.type) return file.type
  const extension = file.name.toLowerCase().split('.').pop()
  if (extension === 'pdf') return 'application/pdf'
  if (extension === 'docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  if (extension === 'md' || extension === 'markdown') return 'text/markdown'
  if (extension === 'txt') return 'text/plain'
  return 'application/octet-stream'
}
