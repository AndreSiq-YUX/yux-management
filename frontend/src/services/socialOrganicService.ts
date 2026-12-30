import { apiRequest } from '@/lib/apiClient'

export type SocialChannel = 'meta_facebook' | 'meta_instagram'
export type SocialMediaFormat = 'feed_image' | 'feed_text' | 'carousel' | 'reels' | 'story'

export interface SocialMediaAssetItem {
  url: string
  mediaType: 'image' | 'video'
  coverUrl?: string
  thumbOffsetMs?: number
  altText?: string
  width?: number
  height?: number
  durationSeconds?: number
}

export interface SocialPreflightIssue {
  severity: 'error' | 'warning'
  code: string
  message: string
}

export interface SocialInsightsDashboardResponse {
  publishingEnabled: boolean
  days: number
  kpis: {
    views: number
    reach: number
    accountsEngaged: number
    totalInteractions: number
    avgEngagementRate: number
    saved: number
    shares: number
    followers: number
    followsDelta: number
  }
  topPosts: Array<{
    externalPostId: string
    provider: string
    title: string
    publishedUrl: string | null
    socialFormat: string
    views: number
    reach: number
    likes: number
    comments: number
    shares: number
    saved: number
    totalInteractions: number
    engagementRate: number
    snapshotAt: string
  }>
  bestSlots: Array<{
    dayOfWeek: number
    hourOfDay: number
    avgEngagementRate: number
    postCount: number
  }>
  bestSlotsMeta?: {
    totalMeasuredPosts: number
    minTotalPostsRequired: number
    minPostsPerSlotRequired: number
    hasSufficientSample: boolean
  }
}

export const socialOrganicService = {
  createPost(input: {
    contractId: string
    channel: SocialChannel
    publishingConnectionId?: string | null
    format: SocialMediaFormat
    title: string
    caption: string
    firstComment?: string | null
    mediaAssets: SocialMediaAssetItem[]
    startsAt: string
    status: 'planned' | 'ready' | 'scheduled'
  }) {
    return apiRequest<{
      calendarItemId: string
      contentItemId: string
      status: string
      contentHash: string
      preflight: { valid: boolean; issues: SocialPreflightIssue[] }
    }>('/social-organic/posts', {
      method: 'POST',
      body: input,
    })
  },

  batchApprove(input: {
    contractId: string
    items: Array<{ calendarItemId: string; expectedContentHash: string; publishingConnectionId?: string }>
  }) {
    return apiRequest<{
      approvedCount: number
      approvedIds: string[]
      rejected: Array<{ calendarItemId: string; reason: string }>
    }>('/social-organic/posts/batch-approve', {
      method: 'POST',
      body: input,
    })
  },

  cancelPost(calendarItemId: string) {
    return apiRequest<{ calendarItemId: string; status: 'cancelled' }>(`/social-organic/posts/${calendarItemId}/cancel`, {
      method: 'POST',
    })
  },

  reschedulePost(calendarItemId: string, nextStartsAt: string) {
    return apiRequest<{ calendarItemId: string; status: 'scheduled'; startsAt: string }>(
      `/social-organic/posts/${calendarItemId}/reschedule`,
      {
        method: 'POST',
        body: { nextStartsAt },
      },
    )
  },

  getInsights(contractId: string, days = 30) {
    const query = new URLSearchParams({ contractId, days: String(days) })
    return apiRequest<SocialInsightsDashboardResponse>(`/social-organic/insights?${query.toString()}`)
  },

  syncInsights(contractId: string) {
    return apiRequest<{ accountsSynced: number; postsSynced: number; failed: number }>('/social-organic/insights/sync', {
      method: 'POST',
      body: { contractId },
    })
  },
}
