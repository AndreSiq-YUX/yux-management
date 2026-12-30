import { act } from 'react-dom/test-utils'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MetaCampaignBuilder } from './MetaCampaignBuilder'
import { campaignService } from '@/services/campaignService'
import { metaMarketingService } from '@/services/metaMarketingService'

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

function findButton(label: RegExp) {
  return Array.from(document.querySelectorAll('button')).find(btn => label.test(btn.textContent ?? ''))
}

describe('MetaCampaignBuilder (6-step real wizard + Ad Preview Simulator)', () => {
  it('renders only the 4 DB-valid ODAX objectives, navigates all 6 steps, and embeds SocialPostPreviewSimulator in Ad mode', async () => {
    vi.spyOn(metaMarketingService, 'listConnections').mockResolvedValue({
      adConnections: [{
        id: 'conn-ads-1',
        kind: 'ads',
        provider: 'meta',
        name: 'Meta Ads - Conta Principal',
        status: 'connected',
        externalAccountId: '555001',
        scopes: ['ads_management', 'ads_read'],
        tokenKind: 'user_long_lived',
        tokenExpiresAt: null,
        reauthRequiredAt: null,
        lastHealthCheckAt: null,
        defaultPageId: 'page_101',
        defaultInstagramActorId: 'ig_202',
        defaultPixelId: 'px_999',
        assetMetadata: {},
        protectedError: null,
        updatedAt: null,
      }],
      publishingConnections: [{
        id: 'conn-fb-1',
        kind: 'publishing',
        provider: 'meta_facebook',
        name: 'Clínica YUX',
        status: 'connected',
        username: null,
        externalAssetId: 'page_101',
        externalAssetName: 'Clínica YUX',
        parentAssetId: null,
        avatarUrl: null,
        scopes: [],
        tokenExpiresAt: null,
        reauthRequiredAt: null,
        lastVerifiedAt: null,
        lastHealthCheckAt: null,
        publicConfig: {},
        protectedError: null,
        updatedAt: null,
      }],
    })
    vi.spyOn(campaignService, 'getProviderConnections').mockResolvedValue([])

    const root = createRoot(document.body.appendChild(document.createElement('div')))
    await act(async () => {
      root.render(
        <MetaCampaignBuilder
          contract={{ id: '33333333-3333-3333-3333-333333333333', clientId: '22222222-2222-2222-2222-222222222222', name: 'Contrato YUX' } as any}
          organizationId="11111111-1111-1111-1111-111111111111"
          onBack={vi.fn()}
          onSaveDraft={vi.fn()}
          onSubmitForApproval={vi.fn()}
        />,
      )
    })

    // Step 1: 4 ODAX objectives (no unsupported 'Engajamento') + Ad Preview Simulator showing 'Patrocinado'
    expect(document.body.textContent).toContain('Leads (ODAX)')
    expect(document.body.textContent).toContain('Vendas (ODAX)')
    expect(document.body.textContent).not.toContain('Engajamento')
    expect(document.body.textContent).toContain('Patrocinado')

    // Navigate to Step 2 (Configuração da campanha)
    await act(async () => { findButton(/2\. Configuração da campanha/i)?.click() })
    expect(document.body.textContent).toContain('2. Conta Meta Ads, orçamento e cronograma')
    expect(document.body.textContent).toContain('act_555001')

    // Navigate to Step 3 (Público)
    await act(async () => { findButton(/3\. Público e segmentação/i)?.click() })
    expect(document.body.textContent).toContain('Advantage+ Audience')

    // Navigate to Step 4 (Criativos)
    await act(async () => { findButton(/4\. Criativos e anúncios/i)?.click() })
    expect(document.body.textContent).toContain('Advantage+ Creative')

    // Navigate to Step 5 (Rastreamento)
    await act(async () => { findButton(/5\. Rastreamento e destino/i)?.click() })
    expect(document.body.textContent).toContain('ID do Meta Pixel / Dataset')

    // Navigate to Step 6 (Revisão)
    await act(async () => { findButton(/6\. Revisão e envio/i)?.click() })
    expect(document.body.textContent).toContain('6. Revisão final e estrutura da campanha')

    act(() => root.unmount())
  })
})
