import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MissionConversationComposer } from './MissionConversationComposer'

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

function render(element: React.ReactElement) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  currentRoot = root
  act(() => root.render(element))
  return root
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

describe('MissionConversationComposer voice input', () => {
  it('transcribes audio to the mission endpoint, blocks sending while busy, and lets the user send the transcript', async () => {
    installMediaMocks()
    const onSend = vi.fn(async () => {})
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ text: 'Montar campanha para indústrias de Londrina' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }))
    vi.stubGlobal('fetch', fetchMock)

    render(
      <MissionConversationComposer
        organizationId="org-123"
        initialValue="Objetivo:"
        onSend={onSend}
      />,
    )

    const sendButton = () => document.body.querySelector('button[aria-label="Enviar mensagem"]') as HTMLButtonElement
    expect(sendButton().disabled).toBe(false)

    await clickLabel('Gravar áudio')
    expect(sendButton().disabled).toBe(true)

    await clickLabel('Concluir gravação e transcrever')

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/action-engine/mission-conversations/voice-transcriptions?organizationId=org-123',
      expect.objectContaining({ method: 'POST' }),
    )
    const textarea = document.body.querySelector('textarea') as HTMLTextAreaElement
    expect(textarea.value).toBe('Objetivo:\nMontar campanha para indústrias de Londrina')
    expect(sendButton().disabled).toBe(false)

    await clickLabel('Enviar mensagem')
    expect(onSend).toHaveBeenCalledWith('Objetivo:\nMontar campanha para indústrias de Londrina')
  })

  it('appends transcript cleanly in controlled mode via value and onValueChange', async () => {
    installMediaMocks()
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ text: 'Detalhes falados pelo usuário' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })))

    function ControlledWrapper() {
      const [draft, setDraft] = useState('Rascunho controlado')
      return (
        <MissionConversationComposer
          organizationId="org-456"
          value={draft}
          onValueChange={setDraft}
          onSend={vi.fn()}
        />
      )
    }

    render(<ControlledWrapper />)
    await clickLabel('Gravar áudio')
    await clickLabel('Concluir gravação e transcrever')

    const textarea = document.body.querySelector('textarea') as HTMLTextAreaElement
    expect(textarea.value).toBe('Rascunho controlado\nDetalhes falados pelo usuário')
  })

  it('disables the microphone button when organizationId is empty', () => {
    installMediaMocks()
    render(<MissionConversationComposer organizationId="" onSend={vi.fn()} />)

    const micButton = document.body.querySelector('button[aria-label="Gravar áudio"]') as HTMLButtonElement
    expect(micButton.disabled).toBe(true)
  })
})
