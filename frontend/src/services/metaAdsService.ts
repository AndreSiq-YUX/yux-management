import { apiRequest } from '@/lib/apiClient'

export type MetaInsightsDatePreset = 'today' | 'last_7d' | 'last_30d'

export interface MetaAdsBreakdownRow {
  level: 'account' | 'adset' | 'ad'
  externalObjectId: string
  objectName: string | null
  dateStart: string
  dateStop: string
  spend: number
  impressions: number
  clicks: number
  leads: number
  ctr: number
  cpc: number
  cpm: number
  frequency: number
  purchaseRoas: number
  syncedAt: string
}

export const metaAdsService = {
  syncCampaigns(contractId: string, connectionId?: string) {
    return apiRequest<{ synced: number; totalRemote: number; connectionId: string }>('/meta-ads/sync-campaigns', {
      method: 'POST',
      body: { contractId, ...(connectionId ? { connectionId } : {}) },
    })
  },

  syncInsights(contractId: string, datePreset: MetaInsightsDatePreset = 'last_7d', connectionId?: string) {
    return apiRequest<{
      datePreset: MetaInsightsDatePreset
      campaignSnapshotsWritten: number
      breakdownSnapshotsWritten: number
    }>('/meta-ads/sync-insights', {
      method: 'POST',
      body: { contractId, datePreset, ...(connectionId ? { connectionId } : {}) },
    })
  },

  getInsights(contractId: string, days = 7) {
    const query = new URLSearchParams({ contractId, days: String(days) })
    return apiRequest<{ liveMutationsEnabled: boolean; rows: MetaAdsBreakdownRow[] }>(
      `/meta-ads/insights?${query.toString()}`,
    )
  },

  executeAction(input: {
    contractId: string
    campaignId: string
    action: 'pause_campaign' | 'activate_campaign' | 'update_budget'
    nextDailyBudgetBrl?: number
  }) {
    return apiRequest<{ campaignId: string; action: string; status: string }>(
      `/meta-ads/campaigns/${input.campaignId}/action`,
      {
        method: 'POST',
        body: {
          contractId: input.contractId,
          action: input.action,
          ...(input.nextDailyBudgetBrl !== undefined ? { nextDailyBudgetBrl: input.nextDailyBudgetBrl } : {}),
        },
      },
    )
  },
}
