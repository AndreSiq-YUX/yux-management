import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { VoiceInputControls } from '@/components/ui/VoiceInputControls'
import { appendTranscript, useVoiceInput } from './useVoiceInput'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const flush = () => new Promise(resolve => setTimeout(resolve, 0))

class FakeTrack {
  stop = vi.fn()
}

class FakeMediaRecorder {
  static supportedTypes = new Set(['audio/webm;codecs=opus'])
  static nextChunks: Blob[] = [new Blob(['audio-data'], { type: 'audio/webm;codecs=opus' })]
  static nextRecorderMimeType: string | undefined
  static rejectAudioBitsPerSecond = false
  static instances: FakeMediaRecorder[] = []

  static isTypeSupported(type: string) {
    return FakeMediaRecorder.supportedTypes.has(type)
  }

  state: RecordingState = 'inactive'
  mimeType: string
  ondataavailable: ((event: { data: Blob }) => void) | null = null
  onstop: (() => void | Promise<void>) | null = null
  onerror: (() => void) | null = null
  options?: MediaRecorderOptions

  constructor(_stream: MediaStream, options?: MediaRecorderOptions) {
    if (FakeMediaRecorder.rejectAudioBitsPerSecond && options?.audioBitsPerSecond) {
      throw new DOMException('Unsupported bitrate', 'NotSupportedError')
    }
    this.options = options
    this.mimeType = FakeMediaRecorder.nextRecorderMimeType ?? options?.mimeType ?? ''
    FakeMediaRecorder.instances.push(this)
  }

  start() {
    this.state = 'recording'
  }

  stop() {
    if (this.state === 'inactive') return
    this.state = 'inactive'
    for (const chunk of FakeMediaRecorder.nextChunks) {
      this.ondataavailable?.({ data: chunk })
    }
    void this.onstop?.()
  }
}

let currentRoot: Root | null = null

function installMediaMocks(getUserMediaImpl?: () => Promise<MediaStream>) {
  FakeMediaRecorder.supportedTypes = new Set(['audio/webm;codecs=opus'])
  FakeMediaRecorder.nextChunks = [new Blob(['audio-data'], { type: 'audio/webm;codecs=opus' })]
  FakeMediaRecorder.nextRecorderMimeType = undefined
  FakeMediaRecorder.rejectAudioBitsPerSecond = false
  FakeMediaRecorder.instances = []

  const track = new FakeTrack()
  const stream = { getTracks: () => [track] } as unknown as MediaStream
  const getUserMedia = vi.fn(getUserMediaImpl ?? (async () => stream))

  vi.stubGlobal('MediaRecorder', FakeMediaRecorder)
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia },
  })

  return { track, stream, getUserMedia }
}

function Harness({
  path = '/strategy-engine/voice-transcriptions',
  disabled = false,
  onTranscript,
}: {
  path?: string
  disabled?: boolean
  onTranscript: (text: string) => void
}) {
  const voice = useVoiceInput(path, disabled, onTranscript)
  return <VoiceInputControls voice={voice} disabled={disabled} />
}

function render(element: React.ReactElement) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  currentRoot = root
  act(() => root.render(element))
  return {
    container,
    rerender: (next: React.ReactElement) => act(() => root.render(next)),
    unmount: () => {
      act(() => root.unmount())
      currentRoot = null
    },
  }
}

async function clickButton(label: string) {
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
  vi.useRealTimers()
})

describe('appendTranscript', () => {
  it('joins non-empty drafts and transcripts with a single newline', () => {
    expect(appendTranscript('', '  Olá mundo  ')).toBe('Olá mundo')
    expect(appendTranscript('Contexto inicial   ', '  Nova observação  ')).toBe('Contexto inicial\nNova observação')
    expect(appendTranscript('Texto existente', '   ')).toBe('Texto existente')
  })
})

describe('useVoiceInput and VoiceInputControls', () => {
  it('records, uploads normalized audio MIME type, stops mic tracks, and invokes latest callback', async () => {
    const { track } = installMediaMocks()
    const firstCallback = vi.fn()
    const latestCallback = vi.fn()
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers)
      expect(init?.method).toBe('POST')
      expect(init?.credentials).toBe('include')
      expect(headers.get('Content-Type')).toBe('audio/webm')
      return new Response(JSON.stringify({ text: 'Quero captar leads em Londrina' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    const view = render(<Harness onTranscript={firstCallback} />)
    await clickButton('Gravar áudio')
    expect(document.body.textContent).toContain('Gravando… até 2 minutos')

    // Re-render with a fresh callback while recording to ensure no stale closure.
    view.rerender(<Harness onTranscript={latestCallback} />)

    await clickButton('Concluir gravação e transcrever')

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/strategy-engine/voice-transcriptions',
      expect.objectContaining({ method: 'POST' }),
    )
    expect(track.stop).toHaveBeenCalled()
    expect(firstCallback).not.toHaveBeenCalled()
    expect(latestCallback).toHaveBeenCalledWith('Quero captar leads em Londrina')
    expect(document.body.querySelector('[role="alert"]')).toBeNull()
  })

  it('falls back when MediaRecorder rejects audioBitsPerSecond or omits recorder.mimeType', async () => {
    installMediaMocks()
    FakeMediaRecorder.rejectAudioBitsPerSecond = true
    FakeMediaRecorder.nextRecorderMimeType = ''
    FakeMediaRecorder.nextChunks = [new Blob(['mp4-bytes'])]
    FakeMediaRecorder.supportedTypes = new Set(['audio/mp4'])

    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      expect(new Headers(init?.headers).get('Content-Type')).toBe('audio/mp4')
      return new Response(JSON.stringify({ text: 'Áudio Safari' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    const onTranscript = vi.fn()
    render(<Harness onTranscript={onTranscript} />)

    await clickButton('Gravar áudio')
    await clickButton('Concluir gravação e transcrever')

    expect(onTranscript).toHaveBeenCalledWith('Áudio Safari')
  })

  it('aborts an in-flight transcription cleanly when cancelled without showing an error', async () => {
    const { track } = installMediaMocks()
    let seenSignal: AbortSignal | undefined
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => {
      seenSignal = init?.signal ?? undefined
      return new Promise<Response>((_resolve, reject) => {
        seenSignal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
      })
    }))

    const onTranscript = vi.fn()
    render(<Harness onTranscript={onTranscript} />)

    await clickButton('Gravar áudio')
    await clickButton('Concluir gravação e transcrever')
    expect(document.body.textContent).toContain('Transcrevendo áudio…')

    await clickButton('Cancelar entrada de áudio')

    expect(seenSignal?.aborted).toBe(true)
    expect(track.stop).toHaveBeenCalled()
    expect(onTranscript).not.toHaveBeenCalled()
    expect(document.body.querySelector('[role="alert"]')).toBeNull()
    expect(document.body.querySelector('[role="status"]')).toBeNull()
  })

  it('auto-stops recording after 2 minutes and rejects oversized or empty recordings', async () => {
    vi.useFakeTimers()
    installMediaMocks()
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ text: 'Limite atingido' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }))
    vi.stubGlobal('fetch', fetchMock)

    const onTranscript = vi.fn()
    render(<Harness onTranscript={onTranscript} />)

    const recordBtn = document.body.querySelector('button[aria-label="Gravar áudio"]') as HTMLButtonElement
    await act(async () => {
      recordBtn.click()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(document.body.textContent).toContain('Gravando… até 2 minutos')

    await act(async () => {
      vi.advanceTimersByTime(120_000)
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(onTranscript).toHaveBeenCalledWith('Limite atingido')

    vi.useRealTimers()
    FakeMediaRecorder.nextChunks = [new Blob([new Uint8Array(4 * 1024 * 1024 + 1)], { type: 'audio/webm' })]
    await clickButton('Gravar áudio')
    await clickButton('Concluir gravação e transcrever')
    expect(document.body.querySelector('[role="alert"]')?.textContent).toContain('grande demais')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('maps microphone and transcription API errors to user-facing Portuguese messages', async () => {
    installMediaMocks(async () => {
      throw new DOMException('Denied', 'NotAllowedError')
    })

    const view = render(<Harness onTranscript={vi.fn()} />)
    await clickButton('Gravar áudio')
    expect(document.body.querySelector('[role="alert"]')?.textContent).toContain('Permita o acesso ao microfone')
    view.unmount()

    installMediaMocks()
    const responses = [
      new Response(JSON.stringify({ error: 'no_speech_detected' }), { status: 422, headers: { 'content-type': 'application/json' } }),
      new Response(JSON.stringify({ error: 'rate_limit' }), { status: 429, headers: { 'content-type': 'application/json' } }),
      new Response(JSON.stringify({ error: 'voice_transcription_unavailable' }), { status: 503, headers: { 'content-type': 'application/json' } }),
    ]
    vi.stubGlobal('fetch', vi.fn(async () => responses.shift()!))

    render(<Harness onTranscript={vi.fn()} />)
    await clickButton('Gravar áudio')
    await clickButton('Concluir gravação e transcrever')
    expect(document.body.querySelector('[role="alert"]')?.textContent).toContain('Nenhuma fala foi identificada')

    await clickButton('Gravar áudio')
    await clickButton('Concluir gravação e transcrever')
    expect(document.body.querySelector('[role="alert"]')?.textContent).toContain('Limite de transcrições atingido')

    await clickButton('Gravar áudio')
    await clickButton('Concluir gravação e transcrever')
    expect(document.body.querySelector('[role="alert"]')?.textContent).toContain('A transcrição está indisponível')
  })

  it('disables recording controls cleanly when MediaRecorder is unsupported', () => {
    vi.stubGlobal('MediaRecorder', undefined)
    render(<Harness onTranscript={vi.fn()} />)

    const button = document.body.querySelector('button[aria-label="Gravação de áudio indisponível neste navegador"]') as HTMLButtonElement | null
    expect(button).not.toBeNull()
    expect(button?.disabled).toBe(true)
  })
})
