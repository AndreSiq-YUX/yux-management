import type { Queryable } from '../repository.js'

export async function collectCampaignsBaseline(client: Queryable, organizationId: string) {
  const result = await client.query<{
    id: string
    name?: string | null
    provider: string
    lifecycle_status: string
    daily_budget?: number | string | null
    spent?: number | string | null
    clicks?: number | string | null
    leads?: number | string | null
    utm_source?: string | null
    utm_campaign?: string | null
  }>(
    `SELECT id, name, provider, lifecycle_status, daily_budget, spent, clicks, leads, utm_source, utm_campaign
       FROM public.campaigns
      WHERE organization_id = $1 AND lifecycle_status <> 'archived'
      ORDER BY id`,
    [organizationId],
  )
  return {
    available: true,
    campaignIds: result.rows.map((row) => row.id).sort(),
    total: result.rows.length,
    active: result.rows.filter((row) => row.lifecycle_status === 'active').length,
    providers: [...new Set(result.rows.map((row) => row.provider).filter(Boolean))].sort(),
    campaigns: result.rows.slice(0, 20).map((row) => ({
      id: row.id,
      name: row.name ?? null,
      provider: row.provider,
      status: row.lifecycle_status,
      dailyBudget: row.daily_budget == null ? null : Number(row.daily_budget),
      spent: row.spent == null ? 0 : Number(row.spent),
      clicks: row.clicks == null ? 0 : Number(row.clicks),
      leads: row.leads == null ? 0 : Number(row.leads),
      trackingConfigured: Boolean(row.utm_source || row.utm_campaign),
    })),
  }
}
