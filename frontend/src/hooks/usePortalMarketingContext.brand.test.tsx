import { act } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { render } from '@/components/portal-ui/__tests__/render'
import { marketingStudioService } from '@/services/marketingStudioService'
import { usePlatformStore } from '@/stores/platformStore'
import { usePortalMarketingContext } from './usePortalMarketingContext'

vi.mock('@/services/campaignService', () => ({ campaignService: { getPortalCampaigns: vi.fn() } }))
vi.mock('@/services/marketingStudioService', () => ({
  marketingStudioService: { getSettings: vi.fn(), getBrandProfile: vi.fn(), getProductsServices: vi.fn(), getKnowledgeDocuments: vi.fn(), searchKnowledge: vi.fn() },
}))
vi.mocked(marketingStudioService.getProductsServices).mockResolvedValue([])
vi.mocked(marketingStudioService.getKnowledgeDocuments).mockResolvedValue([])
vi.mocked(marketingStudioService.searchKnowledge).mockResolvedValue([])
vi.mocked(marketingStudioService.getSettings).mockResolvedValue({
  toneOfVoice: 'Tom antigo', persona: 'Persona antiga', forbiddenTopics: ['tema'], priorityTopics: [],
} as never)

function Probe() {
  const { brandReadiness, loading } = usePortalMarketingContext({ resources: ['settings', 'brandProfile', 'productsServices', 'knowledgeDocuments'] })
  return <p>{loading ? 'carregando' : brandReadiness.checks.filter(check => check.ready).map(check => check.key).join(',') || 'nada pronto'}</p>
}

afterEach(() => usePlatformStore.setState({ activeContract: null as never }))

it.each([
  ['ignora os valores antigos do Estúdio quando falta a marca em Empresa', null, 'nada pronto'],
  ['considera a marca cadastrada em Empresa', { toneOfVoice: 'Tom', persona: 'Persona', brandVoiceSummary: 'Voz', forbiddenTopics: ['x'] }, 'tone,restrictions'],
])('%s', async (_title, brandProfile, expected) => {
  usePlatformStore.setState({ activeContract: { id: 'contract-1' } as never, isLoading: false })
  vi.mocked(marketingStudioService.getBrandProfile).mockResolvedValue(brandProfile as never)
  const { container, unmount } = await render(<Probe />)
  await act(async () => { await Promise.resolve() })
  expect(container.textContent).toBe(expected)
  await unmount()
})
