import { useEffect, useRef, useState } from 'react'
import { ApiClientError, apiBinaryRequest } from '@/lib/apiClient'

const recordingLimitMs = 120_000
const maxAudioBytes = 4 * 1024 * 1024
const audioTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/ogg']
const supportedUploadTypes = new Set(['audio/webm', 'audio/mp4', 'audio/ogg'])

type Status = 'idle' | 'requesting' | 'recording' | 'transcribing'
type Capture = {
  controller: AbortController
  stream?: MediaStream
  recorder?: MediaRecorder
  timer?: number
}

export function useVoiceInput(path: string | undefined, disabled: boolean, insertTranscript: (text: string) => void) {
  const [status, setStatus] = useState<Status>('idle')
  const [error, setError] = useState('')
  const active = useRef<Capture | null>(null)
  const insertTranscriptRef = useRef(insertTranscript)
  insertTranscriptRef.current = insertTranscript
  const supported = typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia)

  useEffect(() => {
    setStatus('idle')
    setError('')
    return () => {
      if (active.current) disposeCapture(active.current)
      active.current = null
    }
  }, [path, disabled])

  const finish = (capture: Capture) => {
    disposeCapture(capture)
    if (active.current === capture) active.current = null
    setStatus('idle')
  }

  const stopCapture = (capture: Capture | null) => {
    if (!capture || active.current !== capture) return
    const recorder = capture.recorder
    if (recorder?.state !== 'recording') return
    window.clearTimeout(capture.timer)
    recorder.stop()
    setStatus('transcribing')
  }

  const stop = () => stopCapture(active.current)

  const cancel = () => {
    if (active.current) finish(active.current)
  }

  const start = async () => {
    if (!path || !supported || disabled || active.current) return
    const capture: Capture = { controller: new AbortController() }
    active.current = capture
    setError('')
    setStatus('requesting')

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (active.current !== capture) {
        stream.getTracks().forEach(track => track.stop())
        return
      }
      capture.stream = stream
      const mimeType = typeof MediaRecorder.isTypeSupported === 'function'
        ? audioTypes.find(type => MediaRecorder.isTypeSupported(type))
        : undefined
      const recorder = createRecorder(stream, mimeType)
      capture.recorder = recorder
      const chunks: Blob[] = []
      recorder.ondataavailable = event => {
        if (event.data.size) chunks.push(event.data)
      }
      recorder.onerror = () => {
        if (active.current !== capture) return
        setError('A gravação foi interrompida. Tente gravar novamente.')
        finish(capture)
      }
      recorder.onstop = async () => {
        window.clearTimeout(capture.timer)
        stream.getTracks().forEach(track => track.stop())
        capture.stream = undefined
        if (active.current !== capture) return
        setStatus('transcribing')

        try {
          const type = (recorder.mimeType || chunks[0]?.type || mimeType || '').split(';', 1)[0].trim().toLowerCase()
          if (!supportedUploadTypes.has(type)) {
            throw new Error('O formato gravado por este navegador não é compatível.')
          }
          const audio = new Blob(chunks, { type })
          if (!audio.size) throw new Error('Nenhum áudio foi gravado. Tente novamente.')
          if (audio.size > maxAudioBytes) throw new Error('A gravação ficou grande demais. Grave um áudio mais curto.')

          const { text } = await apiBinaryRequest<{ text: string }>(path, audio, { 'Content-Type': type }, {
            method: 'POST',
            signal: capture.controller.signal,
          })
          if (active.current === capture) insertTranscriptRef.current(text)
        } catch (cause) {
          if (active.current === capture) setError(transcriptionError(cause))
        } finally {
          if (active.current === capture) finish(capture)
        }
      }
      recorder.start()
      capture.timer = window.setTimeout(() => stopCapture(capture), recordingLimitMs)
      setStatus('recording')
    } catch (cause) {
      if (active.current !== capture) return
      setError(microphoneError(cause))
      finish(capture)
    }
  }

  return { status, error, supported, busy: status !== 'idle', start, stop, cancel }
}

function createRecorder(stream: MediaStream, mimeType?: string) {
  const options: MediaRecorderOptions = mimeType
    ? { mimeType, audioBitsPerSecond: 64_000 }
    : { audioBitsPerSecond: 64_000 }
  try {
    return new MediaRecorder(stream, options)
  } catch (cause) {
    if (errorName(cause) !== 'NotSupportedError') throw cause
    return mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)
  }
}

function disposeCapture(capture: Capture) {
  capture.controller.abort()
  window.clearTimeout(capture.timer)
  if (capture.recorder) {
    capture.recorder.onstop = null
    capture.recorder.ondataavailable = null
    capture.recorder.onerror = null
    if (capture.recorder.state !== 'inactive') {
      try { capture.recorder.stop() } catch { /* ignore teardown state races */ }
    }
  }
  capture.stream?.getTracks().forEach(track => track.stop())
}

function errorName(cause: unknown) {
  if (!cause || typeof cause !== 'object' || !('name' in cause)) return ''
  return typeof cause.name === 'string' ? cause.name : ''
}

function microphoneError(cause: unknown) {
  const name = errorName(cause)
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Permita o acesso ao microfone nas configurações do site e tente novamente.'
  }
  if (name === 'NotFoundError') return 'Nenhum microfone foi encontrado.'
  if (name === 'NotReadableError' || name === 'AbortError') {
    return 'O microfone está em uso por outro aplicativo ou indisponível.'
  }
  return 'Não foi possível iniciar a gravação. Verifique se o microfone está disponível.'
}

function transcriptionError(cause: unknown) {
  if (cause instanceof ApiClientError) {
    if (cause.status === 401 || cause.status === 403) return 'Seu acesso à transcrição expirou ou está indisponível.'
    if (cause.status === 400 && cause.message === 'empty_audio') return 'Nenhum áudio foi gravado. Tente novamente.'
    if (cause.status === 413) return 'A gravação ficou grande demais. Grave um áudio mais curto.'
    if (cause.status === 415) return 'O formato gravado por este navegador não é compatível.'
    if (cause.status === 429) return 'Limite de transcrições atingido. Aguarde um minuto e tente novamente.'
    if (cause.message === 'no_speech_detected') return 'Nenhuma fala foi identificada. Tente gravar novamente.'
    if (cause.status === 422) return 'Não foi possível ler o áudio gravado. Tente gravar novamente.'
    if (cause.status === 503) return 'A transcrição está indisponível. Você pode digitar sua mensagem.'
  } else if (cause instanceof Error && cause.name === 'Error') {
    return cause.message
  }
  return 'Não foi possível transcrever o áudio. Tente novamente.'
}

export function appendTranscript(draft: string, transcript: string) {
  return [draft.trimEnd(), transcript.trim()].filter(Boolean).join('\n')
}
