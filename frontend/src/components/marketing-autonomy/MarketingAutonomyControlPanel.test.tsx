import { act } from 'react-dom/test-utils'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MarketingAutonomyControlPanel } from './MarketingAutonomyControlPanel'
import { marketingAutonomyService, type MarketingAutonomyStateResponse } from '@/services/marketingAutonomyService'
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

function makeState(killActive = false): MarketingAutonomyStateResponse {
  return {
    featureEnabled: true,
    profile: {
      organizationId: '11111111-1111-1111-1111-111111111111',
      clientId: '22222222-2222-2222-2222-222222222222',
      contractId: '33333333-3333-3333-3333-333333333333',
      autonomyPreset: 'L2',
      capabilityMatrix: {
        'social.post.schedule': 'requires_approval',
        'social.post.delete_published': 'blocked',
      },
      financialGuardrails: {
        maxDailySpendBrl: 200,
        maxMonthlySpendBrl: 3000,
        maxSingleCampaignDailyBrl: 150,
        maxBudgetIncreasePct24h: 15,
        dualApprovalThresholdBrl: 500,
        requireValidTracking: true,
      },
      editorialGuardrails: {
        maxPostsPerDay: 2,
        maxPostsPerWeek: 7,
        minHoursBetweenPosts: 4,
        quietHoursStart: '22:00',
        quietHoursEnd: '07:00',
        timezone: 'America/Sao_Paulo',
        allowedDaysOfWeek: [1, 2, 3, 4, 5, 6],
        allowedFormats: ['feed_image', 'carousel', 'reels'],
      },
      brandGuardrails: {
        forbiddenTerms: [],
        sensitiveTopics: ['cura garantida'],
        requiredDisclaimers: [],
        downgradeOnWarning: true,
        requireValidMediaRatio: true,
      },
      circuitBreakers: {
        pauseOnTrackingLossHours: 6,
        maxConsecutiveApiErrors: 3,
        pauseOnDisapprovedAd: true,
        maxCpaSpikePct: 50,
        digestFrequency: 'daily',
      },
    },
    accountOverrides: [],
    organizationKillSwitch: { active: killActive, reason: killActive ? 'Pausa manual' : null, activatedAt: null },
    presets: {
      L0: { label: 'L0 — Observador', shortLabel: 'Observador', missionMode: 'shadow', summary: 'Apenas lê métricas.', humanRole: 'Você faz tudo.' },
      L1: { label: 'L1 — Estrategista', shortLabel: 'Estrategista', missionMode: 'prepare', summary: 'Cria estratégia.', humanRole: 'Você executa.' },
      L2: { label: 'L2 — Copiloto', shortLabel: 'Copiloto', missionMode: 'assisted', summary: 'Cria rascunhos.', humanRole: 'Você aprova.' },
      L3: { label: 'L3 — Híbrido', shortLabel: 'Híbrido Supervisionado', missionMode: 'autonomous', summary: 'Executa parte.', humanRole: 'Aprova sensíveis.' },
      L4: { label: 'L4 — Piloto', shortLabel: 'Piloto Automático', missionMode: 'autonomous', summary: 'Executa com guardrails.', humanRole: 'Só exceções.' },
    },
    catalog: [
      {
        key: 'social.post.schedule',
        domain: 'social_organic',
        title: 'Agendar post no calendário (FB/IG)',
        description: 'Agenda publicação automática.',
        risk: 'medium',
        effect: 'external',
        defaultApproval: 'risk_based',
        existing: false,
        allowedStates: ['blocked', 'requires_approval', 'auto_with_guardrails'],
        defaultsByPreset: { L0: 'blocked', L1: 'blocked', L2: 'requires_approval', L3: 'auto_with_guardrails', L4: 'auto_with_guardrails' },
      },
      {
        key: 'social.post.delete_published',
        domain: 'social_organic',
        title: 'Excluir post já publicado',
        description: 'Destrutiva.',
        risk: 'high',
        effect: 'destructive',
        defaultApproval: 'always',
        existing: false,
        allowedStates: ['blocked'],
        defaultsByPreset: { L0: 'blocked', L1: 'blocked', L2: 'blocked', L3: 'blocked', L4: 'blocked' },
      },
    ],
    auditLog: [],
  }
}

describe('MarketingAutonomyControlPanel', () => {
  it('allows switching to L3, saving profile, and triggering one-click emergency Kill Switch', async () => {
    vi.spyOn(marketingAutonomyService, 'getState').mockResolvedValue(makeState(false))
    vi.spyOn(metaMarketingService, 'listConnections').mockResolvedValue({ adConnections: [], publishingConnections: [] })
    const saveSpy = vi.spyOn(marketingAutonomyService, 'saveProfile').mockResolvedValue({
      ...makeState(false),
      profile: { ...makeState(false).profile, autonomyPreset: 'L3' },
    })
    const killSpy = vi.spyOn(marketingAutonomyService, 'setKillSwitch').mockResolvedValue({ active: true, reason: 'Pausa' })

    const root = createRoot(document.body.appendChild(document.createElement('div')))
    await act(async () => {
      root.render(<MarketingAutonomyControlPanel contractId="33333333-3333-3333-3333-333333333333" />)
    })

    expect(document.body.textContent).toContain('Agendar post no calendário')
    expect(document.body.textContent).toContain('Destrutiva (sempre bloqueada)')

    await act(async () => {
      findButton(/Híbrido Supervisionado/i)?.click()
    })
    await act(async () => {
      findButton(/Salvar configurações/i)?.click()
    })

    expect(saveSpy).toHaveBeenCalledWith(expect.objectContaining({
      contractId: '33333333-3333-3333-3333-333333333333',
      autonomyPreset: 'L3',
      capabilityMatrix: expect.objectContaining({
        'social.post.schedule': 'auto_with_guardrails',
        'social.post.delete_published': 'blocked',
      }),
    }))

    await act(async () => {
      findButton(/Pausar Agentes IA Agora/i)?.click()
    })
    expect(killSpy).toHaveBeenCalledWith(expect.objectContaining({
      contractId: '33333333-3333-3333-3333-333333333333',
      enabled: true,
    }))

    act(() => root.unmount())
  })
})
