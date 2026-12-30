import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { expect, it } from 'vitest'
import { createContextAwarePool } from '../../src/db/client.js'
import { runWithDatabaseRequestContext } from '../../src/db/request-context.js'
import { addCompanyStrategyToMissionPlanning } from '../../src/modules/action-engine/mission-company-strategy.js'
import { buildMissionPlanRequest, getMissionPlanningLimits } from '../../src/modules/action-engine/mission-plan-request.js'
import { reportLegacyStudioBrand } from '../../src/modules/marketing-studio/legacy-brand-report.js'
import { createIntegrationRig } from './support/rig.js'

const brand = (contractId: string, marker: string, extra: Record<string, unknown> = {}) => ({
  contractId, toneOfVoice: `Tom ${marker}`, persona: `Persona ${marker}`, brandVoiceSummary: `Voz ${marker}`,
  vocabularyDo: ['parceria'], vocabularyDont: [`proibido ${marker}`], forbiddenTopics: [`tema ${marker}`], priorityTopics: [],
  visualIdentity: { logoUrl: '', colors: ['#112233'], typography: [], designStyle: '', imageryStyle: '', graphicElements: [] },
  visualGuidelines: '', complianceNotes: `Norma ${marker} ${'x'.repeat(1500)}`, status: 'active', ...extra,
})

it('missions receive only the company profile and the brand of their own contract', async () => {
  const rig = await createIntegrationRig({ queueMode: 'stub' })
  const pool = createContextAwarePool(new pg.Pool({ connectionString: rig.serviceDatabaseUrl('yux_worker') }), 'worker')
  const { organizationA, organizationB, contractA, contractB } = rig.ids
  const siblingContract = randomUUID()
  const root = (organizationId: string) => `/api/company-intelligence/organizations/${organizationId}`
  type Context = { companyContext: Record<string, unknown>; knowledgeItems: Array<Record<string, unknown>>; sourceIds: string[]; contextHash: string }
  const planning = (organizationId: string, contractId: string | null) => runWithDatabaseRequestContext(
    { role: 'client_admin', organizationIds: [organizationId], serviceRole: 'worker' },
    () => addCompanyStrategyToMissionPlanning<Context>(pool, { organizationId, contractId, query: 'Lançar campanha', context: {
      companyContext: { icp: 'Cozinhas industriais' }, knowledgeItems: [], sourceIds: [], contextHash: 'a'.repeat(64) } }),
  )
  const save = async (role: 'client_admin_A' | 'client_admin_B', organizationId: string, path: string, body: unknown) => {
    const response = await rig.request(role, 'PUT', `${root(organizationId)}/${path}`, body)
    expect(response.statusCode, JSON.stringify(response.body)).toBe(200)
  }
  try {
    await rig.sql(`INSERT INTO public.contracts (id,client_id,package_id,status)
      SELECT $1,client_id,package_id,status FROM public.contracts WHERE id=$2`, [siblingContract, contractA])
    await save('client_admin_A', organizationA, 'profile', { tradeName: 'Empresa A', industry: 'Alimentos', positioning: 'Entrega regional',
      differentiators: ['Produção própria'], emails: ['contato@empresa-a.test'], phones: ['11999990000'], internalNotes: 'NOTA INTERNA' })
    await save('client_admin_A', organizationA, 'brand', brand(contractA, 'A'))
    await save('client_admin_A', organizationA, 'brand', brand(siblingContract, 'IRMAO'))
    await save('client_admin_B', organizationB, 'brand', brand(contractB, 'B'))

    const context = await planning(organizationA, contractA)
    expect(context.companyContext).toMatchObject({
      icp: 'Cozinhas industriais',
      company_profile: { trade_name: 'Empresa A', industry: 'Alimentos', differentiators: ['Produção própria'] },
      brand_rules: { tone_of_voice: 'Tom A', vocabulary_dont: ['proibido A'], forbidden_topics: ['tema A'], visual_identity: { colors: ['#112233'] } },
      brand_provenance: { brand: { id: expect.any(String), updatedAt: expect.any(String) } },
    })
    expect(String((context.companyContext.brand_rules as Record<string, unknown>).compliance_notes)).toHaveLength(1508)
    const serialized = JSON.stringify(context)
    for (const absent of ['IRMAO', 'Tom B', 'NOTA INTERNA', 'contato@empresa-a.test', '11999990000']) expect(serialized).not.toContain(absent)

    // The request carries the rules once, where the specialists read them.
    const mission = { id: rig.ids.missionA, organizationId: organizationA, contractId: contractA, goal: {}, parameters: {}, budget: {}, autonomyEnvelope: {}, packSelection: {} }
    const request = await runWithDatabaseRequestContext(
      { role: 'client_admin', organizationIds: [organizationA], serviceRole: 'worker' },
      () => buildMissionPlanRequest(pool, mission as never, { packs: [], serializablePacks: [], capabilityCatalog: [] } as never,
        context as never, false, getMissionPlanningLimits(mission as never)),
    ) as { strategy_context: { brandRules: unknown; companyContext: Record<string, unknown> } }
    expect(request.strategy_context.brandRules).toEqual(context.companyContext.brand_rules)
    expect(request.strategy_context.companyContext).toHaveProperty('company_profile')
    expect(request.strategy_context.companyContext).not.toHaveProperty('brand_rules')

    // Changing the brand changes the context identity, so a plan can be traced to what it used.
    expect((await planning(organizationA, contractA)).contextHash).toBe(context.contextHash)
    await save('client_admin_A', organizationA, 'brand', brand(contractA, 'A2'))
    expect((await planning(organizationA, contractA)).contextHash).not.toBe(context.contextHash)

    const withoutContract = await planning(organizationA, null)
    expect(withoutContract.companyContext).toMatchObject({ company_profile: { trade_name: 'Empresa A' }, brand_rules: {},
      brand_provenance: { brand: null, contractRequired: true } })
    await save('client_admin_A', organizationA, 'brand', brand(contractA, 'A', { status: 'draft' }))
    expect((await planning(organizationA, contractA)).companyContext.brand_rules).toEqual({})

    // A worker scoped to one account cannot read the other account's brand.
    await expect(runWithDatabaseRequestContext(
      { role: 'client_admin', organizationIds: [organizationA], serviceRole: 'worker' },
      () => pool.query('SELECT id FROM public.marketing_brand_profiles WHERE organization_id=$1', [organizationB]),
    )).resolves.toMatchObject({ rows: [] })
  } finally { await pool.end(); await rig.close() }
})

it('lists old Studio brand values that are missing from or different in Empresa', async () => {
  const rig = await createIntegrationRig({ queueMode: 'stub' })
  const pool = createContextAwarePool(new pg.Pool({ connectionString: rig.serviceDatabaseUrl('yux_api') }), 'api')
  const { organizationA, contractA } = rig.ids
  const report = () => runWithDatabaseRequestContext({ role: 'yux_admin', organizationIds: [], serviceRole: 'api' }, () => reportLegacyStudioBrand(pool))
  try {
    await rig.sql(`INSERT INTO public.marketing_studio_settings
        (organization_id,client_id,contract_id,tone_of_voice,persona,visual_preferences,forbidden_topics)
      SELECT $1,client_id,id,'Tom antigo',' persona a ','Fotos claras',ARRAY['tema a'] FROM public.contracts WHERE id=$2
      ON CONFLICT (contract_id) DO UPDATE SET tone_of_voice=EXCLUDED.tone_of_voice,persona=EXCLUDED.persona,
        visual_preferences=EXCLUDED.visual_preferences,forbidden_topics=EXCLUDED.forbidden_topics`, [organizationA, contractA])
    await rig.request('client_admin_A', 'PUT', `/api/company-intelligence/organizations/${organizationA}/brand`, brand(contractA, 'A'))
    const finding = (await report()).find(item => item.contractId === contractA)
    expect(finding?.fields).toEqual([
      { field: 'tone_of_voice', studioValue: 'Tom antigo', companyValue: 'Tom A', situation: 'different' },
      { field: 'visual_preferences', studioValue: 'Fotos claras', companyValue: null, situation: 'missing_in_company' },
    ])
  } finally { await pool.end(); await rig.close() }
})
