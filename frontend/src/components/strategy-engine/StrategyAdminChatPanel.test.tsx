import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { StrategyAdminChatPanel } from './StrategyAdminChatPanel'
import { strategyEngineService } from '@/services/strategyEngineService'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const flush = () => new Promise(resolve => setTimeout(resolve, 0))

class FakeMediaRecorder {
  static isTypeSupported(type: string) {
    return type === 'audio/webm;codecs=opus'
  }

  state: RecordingState = 'inactive'
  mimeType = 'audio/webm;codecs=opus'
  ondataavailable: ((event: { data: Blob }) => void) | null = null
  onstop: (() => void | Promise<void>) | null = null
  onerror: (() => void) | null = null

  start() {
    this.state = 'recording'
  }

  stop() {
    if (this.state === 'inactive') return
    this.state = 'inactive'
    this.ondataavailable?.({ data: new Blob(['voice-bytes'], { type: 'audio/webm;codecs=opus' }) })
    void this.onstop?.()
  }
}

let currentRoot: Root | null = null

function installMediaMocks() {
  const track = { stop: vi.fn() }
  const stream = { getTracks: () => [track] } as unknown as MediaStream
  vi.stubGlobal('MediaRecorder', FakeMediaRecorder)
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: vi.fn(async () => stream) },
  })
}

async function clickLabel(label: string) {
  const button = document.body.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement | null
  if (!button) throw new Error(`Button not found: ${label}`)
  await act(async () => {
    button.click()
    await flush()
  })
}

afterEach(() => {
  if (currentRoot) {
    act(() => currentRoot?.unmount())
    currentRoot = null
  }
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('StrategyAdminChatPanel voice input', () => {
  it('transcribes audio to the strategy endpoint, locks navigation controls while recording, and appends transcript', async () => {
    installMediaMocks()
    vi.spyOn(strategyEngineService, 'getStrategyChatMessages').mockResolvedValue([])
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ text: 'Cliente tem ticket médio de 12 mil e perde leads no follow-up' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }))
    vi.stubGlobal('fetch', fetchMock)

    const container = document.createElement('div')
    document.body.appendChild(container)
    currentRoot = createRoot(container)
    await act(async () => {
      currentRoot!.render(
        <StrategyAdminChatPanel
          organizations={[{ id: 'org-1', name: 'Acme Industrial', clientId: 'cli-1', clientName: 'Acme' } as never]}
          sessions={[]}
          providers={[]}
          modelRoutes={[]}
          onRefreshSessions={vi.fn(async () => {})}
        />,
      )
      await flush()
    })

    const submitButton = () => document.body.querySelector('button[type="submit"]') as HTMLButtonElement
    const selects = () => Array.from(document.body.querySelectorAll('select')) as HTMLSelectElement[]

    await clickLabel('Gravar áudio')
    expect(submitButton().disabled).toBe(true)
    expect(selects().every(select => select.disabled)).toBe(true)

    await clickLabel('Concluir gravação e transcrever')

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/strategy-engine/voice-transcriptions',
      expect.objectContaining({ method: 'POST' }),
    )
    const textarea = document.body.querySelector('textarea') as HTMLTextAreaElement
    expect(textarea.value).toContain('Cliente tem ticket médio de 12 mil e perde leads no follow-up')
    expect(submitButton().disabled).toBe(false)
    expect(selects().every(select => !select.disabled)).toBe(true)
  })
})
