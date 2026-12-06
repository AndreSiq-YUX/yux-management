import type { Queryable } from '../repository.js'

export async function collectCrmBaseline(client: Queryable, organizationId: string) {
  const [pipelines, leads, stages] = await Promise.all([
    client.query<{ id: string; name: string; is_default: boolean; is_demo: boolean }>(
      `SELECT id, name, is_default, is_demo FROM public.crm_pipelines
       WHERE organization_id = $1 AND is_active = TRUE ORDER BY name, id`, [organizationId]),
    client.query<{ total: number | string; demo: number | string; inactive: number | string }>(
      `SELECT COUNT(*) FILTER (WHERE is_demo=FALSE)::INT AS total,
              COUNT(*) FILTER (WHERE is_demo=TRUE)::INT AS demo,
              COUNT(*) FILTER (WHERE is_demo=FALSE AND COALESCE(last_activity_at, updated_at, created_at) < NOW() - INTERVAL '30 days')::INT AS inactive
       FROM public.leads WHERE organization_id = $1`, [organizationId]),
    safeRows(() => client.query<{ pipeline_id: string; name: string; key: string; order_index: number; lead_count: number | string }>(
      `SELECT s.pipeline_id, s.name, s.key, s.order_index,
              COUNT(l.id) FILTER (WHERE l.organization_id = $1 AND l.is_demo = FALSE)::INT AS lead_count
         FROM public.crm_pipeline_stages s
         JOIN public.crm_pipelines p ON p.id = s.pipeline_id
         LEFT JOIN public.leads l ON l.stage_id = s.id AND l.organization_id = $1
        WHERE p.organization_id = $1 AND p.is_active = TRUE AND p.is_demo = FALSE AND s.is_active = TRUE
        GROUP BY s.pipeline_id, s.name, s.key, s.order_index
        ORDER BY s.pipeline_id, s.order_index ASC`,
      [organizationId],
    )),
  ])
  const stagesByPipeline = new Map<string, Array<{ name: string; key: string; leadCount: number }>>()
  for (const stage of stages) {
    const bucket = stagesByPipeline.get(stage.pipeline_id) ?? []
    bucket.push({
      name: stage.name,
      key: stage.key,
      leadCount: Number(stage.lead_count ?? 0),
    })
    stagesByPipeline.set(stage.pipeline_id, bucket)
  }
  const activePipelines = pipelines.rows.filter((row) => !row.is_demo)
  return {
    available: true,
    pipelineIds: activePipelines.map((row) => row.id).sort(),
    demoPipelineIds: pipelines.rows.filter(row => row.is_demo).map((row) => row.id).sort(),
    pipelineCount: activePipelines.length,
    demoPipelineCount: pipelines.rows.filter(row => row.is_demo).length,
    leadCount: Number(leads.rows[0]?.total ?? 0),
    demoLeadCount: Number(leads.rows[0]?.demo ?? 0),
    inactiveLeadCount: Number(leads.rows[0]?.inactive ?? 0),
    pipelines: activePipelines.slice(0, 10).map((row) => ({
      id: row.id,
      name: row.name,
      isDefault: Boolean(row.is_default),
      stages: stagesByPipeline.get(row.id) ?? [],
    })),
  }
}

async function safeRows<T>(query: () => Promise<{ rows: T[] }>): Promise<T[]> {
  try { return (await query()).rows }
  catch { return [] }
}
