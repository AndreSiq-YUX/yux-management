import { describe, expect, it } from 'vitest'
import {
  DEFAULT_META_ADS_GRAPH_VERSION,
  buildMetaCampaignRequests,
  createMetaSplitTest,
  executeProviderAdapter,
  fetchMetaAccountCampaigns,
  fetchMetaInsightsBreakdown,
} from '../src/lib/edge-compat/adsProvider.js'
import { campaignAbTestLaunch } from '../src/modules/action-engine/capabilities/campaigns-extended.js'

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('Meta Ads Marketing API v25+ Adapter (Phase 4)', () => {
  it('builds complete campaign/adset/creative/ad requests with targeting, promoted_object, UTM url_tags, and Advantage+ Creative in PAUSED state', () => {
    const reqs = buildMetaCampaignRequests({
      graphVersion: DEFAULT_META_ADS_GRAPH_VERSION,
      accessToken: 'meta-token',
      adAccountId: 'act_555001',
      campaign: {
        name: 'Campanha Diagnóstico',
        objective: 'lead_generation',
        dailyBudget: 120,
        landingPageUrl: 'https://yux.com.br/diagnostico',
        headline: 'Diagnóstico em 48h',
        body: 'Organize seu atendimento pelo WhatsApp.',
        pageId: 'page_101',
        instagramActorId: 'ig_202',
        imageHash: 'img_hash_abc',
        ctaType: 'LEARN_MORE',
        utmTags: 'utm_source=meta&utm_medium=paid&utm_campaign=diagnostico',
        advantagePlusCreative: true,
        targeting: {
          geo_locations: { countries: ['BR'] },
          age_min: 25,
          age_max: 55,
          targeting_automation: { advantage_audience: 1 },
        },
        promotedObject: {
          page_id: 'page_101',
          pixel_id: 'px_999',
          custom_event_type: 'LEAD',
        },
      },
    })

    expect(reqs).toHaveLength(4)
    expect(reqs[0]?.url).toContain('/v25.0/act_555001/campaigns')
    expect(reqs[0]?.body?.objective).toBe('OUTCOME_LEADS')
    expect(reqs[0]?.body?.status).toBe('PAUSED')

    expect(String(reqs[1]?.body?.targeting)).toContain('"age_min":25')
    expect(String(reqs[1]?.body?.promoted_object)).toContain('"pixel_id":"px_999"')
    expect(reqs[1]?.body?.daily_budget).toBe(12000)

    expect(String(reqs[2]?.body?.object_story_spec)).toContain('"instagram_user_id":"ig_202"')
    expect(String(reqs[2]?.body?.object_story_spec)).toContain('"image_hash":"img_hash_abc"')
    expect(String(reqs[2]?.body?.degrees_of_freedom_spec)).toContain('OPT_IN')
    expect(reqs[2]?.body?.url_tags).toBe('utm_source=meta&utm_medium=paid&utm_campaign=diagnostico')

    expect(reqs[3]?.body?.status).toBe('PAUSED')
  })

  it('auto-uploads ad image via /adimages during executeProviderAdapter create_campaign on v25.0', async () => {
    const urls: string[] = []
    const fetcher: typeof fetch = async (input) => {
      const url = String(input)
      urls.push(url)
      if (url.includes('/adimages')) return jsonResponse({ images: { banner: { hash: 'hash_uploaded_777' } } })
      if (url.includes('/campaigns')) return jsonResponse({ id: 'camp_ext_1' })
      if (url.includes('/adsets')) return jsonResponse({ id: 'adset_ext_1' })
      if (url.includes('/adcreatives')) return jsonResponse({ id: 'creative_ext_1' })
      if (url.includes('/ads')) return jsonResponse({ id: 'ad_ext_1' })
      throw new Error(`Unexpected URL: ${url}`)
    }

    const res = await executeProviderAdapter({
      provider: 'meta',
      action: 'create_campaign',
      localMutationId: 'mut-1',
      requestPayload: {
        accessToken: 'tok',
        adAccountId: '555001',
        campaign: {
          name: 'Campanha Teste',
          objective: 'conversions',
          dailyBudget: 80,
          landingPageUrl: 'https://yux.com.br',
          headline: 'Oferta',
          body: 'Texto',
          pageId: 'page_101',
          imageUrl: 'https://cdn.example.com/ad.jpg',
          advantagePlusCreative: true,
        },
      },
      fetcher,
    })

    expect(res.status).toBe('succeeded')
    expect(res.externalCampaignId).toBe('camp_ext_1')
    expect(res.externalAdSetId).toBe('adset_ext_1')
    expect(res.externalAdId).toBe('ad_ext_1')
    expect(urls.some(u => u.includes('/v25.0/act_555001/adimages'))).toBe(true)
  })

  it('imports remote Meta campaigns and parses multi-level Insights breakdown (leads, WhatsApp conversations, ROAS, frequency)', async () => {
    const fetcher: typeof fetch = async (input) => {
      const url = String(input)
      if (url.includes('/act_555001/campaigns')) {
        return jsonResponse({
          data: [{
            id: '2385001',
            name: 'Captação WhatsApp',
            objective: 'OUTCOME_LEADS',
            status: 'ACTIVE',
            effective_status: 'ACTIVE',
            daily_budget: '15000',
            updated_time: '2026-12-21T10:00:00Z',
          }],
        })
      }
      if (url.includes('/act_555001/insights')) {
        return jsonResponse({
          data: [{
            campaign_id: '2385001',
            campaign_name: 'Captação WhatsApp',
            date_start: '2026-12-14',
            date_stop: '2026-12-21',
            spend: '420.50',
            impressions: '18500',
            clicks: '620',
            ctr: '3.35',
            cpc: '0.68',
            cpm: '22.73',
            frequency: '1.42',
            actions: [
              { action_type: 'lead', value: '18' },
              { action_type: 'onsite_conversion.messaging_conversation_started_7d', value: '12' },
            ],
            purchase_roas: [{ action_type: 'omni_purchase', value: '4.2' }],
          }],
        })
      }
      throw new Error(`Unexpected URL: ${url}`)
    }

    const campaigns = await fetchMetaAccountCampaigns({ adAccountId: '555001', accessToken: 'tok', fetcher })
    expect(campaigns).toHaveLength(1)
    expect(campaigns[0]?.objective).toBe('lead_generation')
    expect(campaigns[0]?.dailyBudgetBrl).toBe(150)

    const insights = await fetchMetaInsightsBreakdown({
      objectId: '555001',
      accessToken: 'tok',
      level: 'campaign',
      datePreset: 'last_7d',
      fetcher,
    })
    expect(insights).toHaveLength(1)
    expect(insights[0]?.leads).toBe(30)
    expect(insights[0]?.whatsappConversations).toBe(12)
    expect(insights[0]?.purchaseRoas).toBe(4.2)
    expect(insights[0]?.frequency).toBe(1.42)
  })

  it('creates a real Meta SPLIT_TEST (ad_studies) dividing audience across disjoint cells and rejects single/overlapping cells', async () => {
    let postedUrl = ''
    let postedBody = ''
    const fetcher: typeof fetch = async (input, init) => {
      postedUrl = String(input)
      postedBody = String(init?.body ?? '')
      return jsonResponse({ id: 'study_9001' })
    }

    // Reject overlapping ad sets between cells.
    await expect(createMetaSplitTest({
      businessId: '908069556385083',
      name: 'Teste Inválido',
      startTimeUnix: 1767139200,
      endTimeUnix: 1767744000,
      cells: [
        { name: 'Controle', treatmentPercentage: 50, adSetIds: ['adset_1'] },
        { name: 'Variante', treatmentPercentage: 50, adSetIds: ['adset_1'] },
      ],
      accessToken: 'tok',
      fetcher,
    })).rejects.toThrow('meta_split_test_overlapping_entities')

    // Reject percentages that do not sum to 100.
    await expect(createMetaSplitTest({
      businessId: '908069556385083',
      name: 'Teste Soma Errada',
      startTimeUnix: 1767139200,
      endTimeUnix: 1767744000,
      cells: [
        { name: 'Controle', treatmentPercentage: 40, adSetIds: ['adset_1'] },
        { name: 'Variante', treatmentPercentage: 40, adSetIds: ['adset_2'] },
      ],
      accessToken: 'tok',
      fetcher,
    })).rejects.toThrow('meta_split_test_percentages_must_sum_to_100')

    // Valid 50/50 split test across disjoint ad sets.
    const study = await createMetaSplitTest({
      businessId: '908069556385083',
      name: 'Teste Criativo A vs B',
      description: 'Isolamento de gancho visual',
      startTimeUnix: 1767139200,
      endTimeUnix: 1767744000,
      cells: [
        { name: 'Controle A', treatmentPercentage: 50, adSetIds: ['adset_1'] },
        { name: 'Variante B', treatmentPercentage: 50, adSetIds: ['adset_2'] },
      ],
      accessToken: 'tok',
      fetcher,
    })
    expect(study.adStudyId).toBe('study_9001')
    expect(postedUrl).toContain('/v25.0/908069556385083/ad_studies')
    expect(postedBody).toContain('type=SPLIT_TEST')
    expect(postedBody).toContain('treatment_percentage')
    expect(postedBody).toContain('adset_1')
    expect(postedBody).toContain('adset_2')

    // Capability schema also rejects non-split or overlapping inputs.
    const invalidSchema = campaignAbTestLaunch.inputSchema.safeParse({
      campaignId: '11111111-1111-4111-8111-111111111111',
      businessId: '908069556385083',
      experimentName: 'Falso AB',
      startTimeIso: '2026-12-31T00:00:00.000Z',
      endTimeIso: '2027-01-07T00:00:00.000Z',
      cells: [
        { name: 'A', treatmentPercentage: 50, adSetIds: ['adset_same'] },
        { name: 'B', treatmentPercentage: 50, adSetIds: ['adset_same'] },
      ],
      expectedContentHash: 'a'.repeat(64),
    })
    expect(invalidSchema.success).toBe(false)
  })
})
