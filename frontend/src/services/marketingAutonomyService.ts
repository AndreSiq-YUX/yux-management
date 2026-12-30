import { apiRequest } from '@/lib/apiClient'

export type AutonomyPreset = 'L0' | 'L1' | 'L2' | 'L3' | 'L4'
export type MatrixState = 'blocked' | 'draft_only' | 'requires_approval' | 'auto_with_guardrails'
export type CapabilityDomain = 'social_organic' | 'paid_media'

export interface MarketingCapabilityDescriptor {
  key: string
  domain: CapabilityDomain
  title: string
  description: string
  risk: 'read_only' | 'low' | 'medium' | 'high'
  effect: 'none' | 'draft' | 'internal' | 'external' | 'destructive'
  defaultApproval: 'never' | 'risk_based' | 'always'
  existing: boolean
  allowedStates: MatrixState[]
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

export interface PresetMetadata {
  label: string
  shortLabel: string
  missionMode: 'shadow' | 'prepare' | 'assisted' | 'autonomous'
  summary: string
  humanRole: string
}

export interface MarketingAutonomyStateResponse {
  featureEnabled: boolean
  profile: MarketingAutonomyProfile
  accountOverrides: AccountAutonomyOverride[]
  organizationKillSwitch: {
    active: boolean
    reason: string | null
    activatedAt: string | null
  }
  presets: Record<AutonomyPreset, PresetMetadata>
  catalog: MarketingCapabilityDescriptor[]
  auditLog: Array<{
    id: string
    eventType: string
    targetScope: string
    targetId: string | null
    reason: string | null
    createdAt: string
  }>
}

export const marketingAutonomyService = {
  getState(contractId: string) {
    const query = new URLSearchParams({ contractId })
    return apiRequest<MarketingAutonomyStateResponse>(`/marketing-autonomy/profile?${query.toString()}`)
  },

  saveProfile(input: {
    contractId: string
    autonomyPreset: AutonomyPreset
    capabilityMatrix: Record<string, MatrixState>
    financialGuardrails: FinancialGuardrails
    editorialGuardrails: EditorialGuardrails
    brandGuardrails: BrandGuardrails
    circuitBreakers: CircuitBreakerGuardrails
    reason?: string
  }) {
    return apiRequest<MarketingAutonomyStateResponse>('/marketing-autonomy/profile', {
      method: 'PUT',
      body: input,
    })
  },

  saveAccountOverride(input: {
    contractId: string
    accountKind: 'ads' | 'publishing'
    connectionId: string
    paused: boolean
    pauseReason?: string | null
    autonomyPresetCap?: AutonomyPreset | null
    capabilityOverrides?: Record<string, MatrixState>
  }) {
    return apiRequest<AccountAutonomyOverride>('/marketing-autonomy/account-override', {
      method: 'PUT',
      body: input,
    })
  },

  setKillSwitch(input: { contractId: string; enabled: boolean; reason: string }) {
    return apiRequest<{ active: boolean; reason: string }>('/marketing-autonomy/kill-switch', {
      method: 'POST',
      body: input,
    })
  },
}
