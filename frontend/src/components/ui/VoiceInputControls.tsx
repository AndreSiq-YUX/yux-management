import { Loader2, Mic, Square, X } from 'lucide-react'
import type { useVoiceInput } from '@/hooks/useVoiceInput'

const buttonClass = 'grid h-9 w-9 shrink-0 place-items-center rounded-full border border-slate-200 text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50'

export function VoiceInputControls({ voice, disabled }: { voice: ReturnType<typeof useVoiceInput>; disabled?: boolean }) {
  const { status, error, supported, busy, start, stop, cancel } = voice
  const recording = status === 'recording'
  const label = recording ? 'Concluir gravação e transcrever' : 'Gravar áudio'
  const hint = supported ? `${label} com a OpenAI` : 'Gravação de áudio indisponível neste navegador'
  const statusText = {
    idle: '',
    requesting: 'Aguardando acesso ao microfone…',
    recording: 'Gravando… até 2 minutos',
    transcribing: 'Transcrevendo áudio…',
  }[status]

  return (
    <div className="flex flex-wrap items-center gap-2">
      {statusText && <span role="status" className="text-xs text-slate-600">{statusText}</span>}
      {error && <span role="alert" className="text-xs text-red-700">{error}</span>}
      <button
        aria-label={supported ? label : hint}
        className={`${buttonClass} ${recording ? 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100' : ''}`}
        disabled={disabled || !supported || (busy && !recording)}
        onClick={recording ? stop : () => void start()}
        title={hint}
        type="button"
      >
        {recording
          ? <Square aria-hidden="true" className="h-4 w-4 fill-current" />
          : busy ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
            : <Mic aria-hidden="true" className="h-4 w-4" />}
      </button>
      {busy && (
        <button
          aria-label="Cancelar entrada de áudio"
          className={buttonClass}
          onClick={cancel}
          title="Cancelar entrada de áudio"
          type="button"
        >
          <X aria-hidden="true" className="h-4 w-4" />
        </button>
      )}
    </div>
  )
}
