import { act } from 'react-dom/test-utils'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MetaAssetConnectModal } from './MetaAssetConnectModal'
import { metaMarketingService } from '@/services/metaMarketingService'

vi.mock('react-hot-toast', () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

function findButton(label: RegExp) {
  return Array.from(document.querySelectorAll('button')).find(btn => label.test(btn.textContent ?? ''))
}

describe('MetaAssetConnectModal', () => {
  it('starts OAuth with the selected bundle and redirects to Meta authorizeUrl', async () => {
    const startSpy = vi.spyOn(metaMarketingService, 'startOAuth').mockResolvedValue({
      sessionId: 'sess-1',
      authorizeUrl: 'https://www.facebook.com/v25.0/dialog/oauth?client_id=777&config_id=cfg_1',
      state: 'state-1',
      bundle: 'organic',
      expiresAt: '2026-12-21T14:00:00Z',
      usesLoginConfig: true,
      graphVersion: 'v25.0',
    })
    const onRedirect = vi.fn()
    const root = createRoot(document.body.appendChild(document.createElement('div')))

    await act(async () => {
      root.render(
        <MetaAssetConnectModal
          open
          contractId="33333333-3333-3333-3333-333333333333"
          onClose={vi.fn()}
          onRedirect={onRedirect}
        />,
      )
    })

    await act(async () => {
      findButton(/Somente Redes Orgânicas/i)?.click()
    })
    await act(async () => {
      findButton(/Continuar com a Meta/i)?.click()
    })

    expect(startSpy).toHaveBeenCalledWith({
      contractId: '33333333-3333-3333-3333-333333333333',
      bundle: 'organic',
      returnPath: '/portal/empresa/integracoes',
    })
    expect(onRedirect).toHaveBeenCalledWith(
      'https://www.facebook.com/v25.0/dialog/oauth?client_id=777&config_id=cfg_1',
    )
    act(() => root.unmount())
  })

  it('binds selected Ad Account, Pixel, Facebook Page and Instagram Business account', async () => {
    const bindSpy = vi.spyOn(metaMarketingService, 'bindAssets').mockResolvedValue({
      boundAds: [{ connectionId: 'c1', adAccountId: 'a1', externalAccountId: '555001', name: 'Conta Principal' }],
      boundPublishing: [
        { connectionId: 'p1', provider: 'meta_facebook', externalAssetId: 'page_101', name: 'YUX Clinica' },
        { connectionId: 'p2', provider: 'meta_instagram', externalAssetId: 'ig_202', name: '@yuxclinica' },
      ],
    })
    const onConnected = vi.fn()
    const onClose = vi.fn()
    const root = createRoot(document.body.appendChild(document.createElement('div')))

    await act(async () => {
      root.render(
        <MetaAssetConnectModal
          open
          contractId="33333333-3333-3333-3333-333333333333"
          discovery={{
            sessionId: '99999999-9999-9999-9999-999999999999',
            bundle: 'full',
            returnPath: '/portal/empresa/integracoes',
            expiresAt: '2027-02-20T00:00:00Z',
            grantedScopes: ['ads_management', 'pages_manage_posts', 'instagram_content_publish'],
            adAccounts: [{
              externalId: '555001',
              name: 'Conta Principal',
              currency: 'BRL',
              timeZone: 'America/Sao_Paulo',
              status: '1',
              businessId: '908069556385083',
              pixels: [{ id: 'px_999', name: 'Pixel Principal' }],
            }],
            pages: [{
              externalId: 'page_101',
              name: 'YUX Clinica',
              category: 'Medical',
              avatarUrl: null,
              tasks: ['MANAGE'],
              instagramBusinessAccount: {
                externalId: 'ig_202',
                parentPageId: 'page_101',
                username: 'yuxclinica',
                name: 'YUX Clinica Oficial',
                avatarUrl: null,
                followersCount: 12400,
              },
            }],
            instagramAccounts: [{
              externalId: 'ig_202',
              parentPageId: 'page_101',
              username: 'yuxclinica',
              name: 'YUX Clinica Oficial',
              avatarUrl: null,
              followersCount: 12400,
            }],
          }}
          onClose={onClose}
          onConnected={onConnected}
        />,
      )
    })

    expect(document.body.textContent).toContain('Conta Principal')
    expect(document.body.textContent).toContain('@yuxclinica')

    await act(async () => {
      findButton(/Vincular selecionados/i)?.click()
    })

    expect(bindSpy).toHaveBeenCalledWith({
      contractId: '33333333-3333-3333-3333-333333333333',
      sessionId: '99999999-9999-9999-9999-999999999999',
      adAccounts: [{
        externalAccountId: '555001',
        defaultPageId: 'page_101',
        defaultInstagramActorId: 'ig_202',
        defaultPixelId: 'px_999',
      }],
      facebookPageIds: ['page_101'],
      instagramAccountIds: ['ig_202'],
    })
    expect(onConnected).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)
    act(() => root.unmount())
  })
})
