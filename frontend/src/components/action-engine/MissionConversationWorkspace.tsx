import { usePlatformStore } from '@/stores/platformStore'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, BookOpen, ExternalLink, Loader2, MoreHorizontal, XCircle } from 'lucide-react'
import { Link } from 'react-router-dom'
import { MissionConversationComposer } from './MissionConversationComposer'
import { MissionConversationThread } from './MissionConversationThread'
import { MissionContextDrawer } from './MissionContextDrawer'
import { MissionInlineCorrectionPanel } from './MissionInlineCorrectionPanel'
import { actionEngineService } from '@/services/actionEngineService'
import { ApiClientError } from '@/lib/apiClient'
import type { ResolvedCorrectionTarget } from '@/lib/workspace/correctionTargets'
import type { DecisionReasonKey, MissionConversation, MissionConversationMessage, MissionConversationMissingContext, MissionConversationPlanReference } from '@/types/actionEngine'

type Props = {
  conversationId: string
  organizationId: string
  canWrite: boolean
  backHref: string
  missionHref: (missionId: string) => string
  correctionTarget?: (missing: MissionConversationMissingContext) => ResolvedCorrectionTarget | null
  pollMaxSeconds?: number
}

const POLLING_STATUSES = new Set(['collecting_context', 'planning'])

export function MissionConversationWorkspace({ conversationId, organizationId, canWrite, backHref, missionHref, correctionTarget, pollMaxSeconds = 5 }: Props) {
  const mode=usePlatformStore(state=>state.mode)
  const strategyHref=mode==='portal'?'/portal/empresa/estrategia':`/client-workspaces/${organizationId}/empresa/estrategia`
  const [conversation, setConversation] = useState<MissionConversation | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [contextOpen, setContextOpen] = useState(false)
  const [acceptedTurn, setAcceptedTurn] = useState<number | null>(null)
  const [pendingRetry, setPendingRetry] = useState<{ message: string; clientMessageId: string; expectedVersion: number } | null>(null)
  const [inlineCorrection, setInlineCorrection] = useState<{ missing: MissionConversationMissingContext; target: ResolvedCorrectionTarget } | null>(null)
  const pollingAttempt = useRef(0)
  const mounted = useRef(true)
  const sending = useRef(false)
  const conversationStatus = conversation?.status
  const conversationVersion = conversation?.version
  const shouldPoll = conversationStatus ? POLLING_STATUSES.has(conversationStatus) : false

  const load = useCallback(async () => {
    const next = await actionEngineService.getMissionConversation(conversationId, organizationId)
    if (!mounted.current || sending.current) return next
    setConversation(current => current?.id === next.id && current.version > next.version ? current : next)
    if (!POLLING_STATUSES.has(next.status)) {
      setAcceptedTurn(null)
      pollingAttempt.current = 0
    }
    return next
  }, [conversationId, organizationId])

  useEffect(() => {
    mounted.current = true
    setLoading(true)
    setError(null)
    load().catch(cause => setError(readError(cause))).finally(() => { if (mounted.current) setLoading(false) })
    return () => { mounted.current = false }
  }, [load])

  useEffect(() => {
    if (!shouldPoll) return
    let cancelled = false
    let timer: number | undefined
    const poll = async () => {
      try {
        const next = await load()
        if (cancelled || !POLLING_STATUSES.has(next.status)) return
      } catch (cause) {
        if (!cancelled) setError(readError(cause))
      }
      if (cancelled) return
      const delays = [1000, 2000, 4000]
      const delay = Math.min(delays[Math.min(pollingAttempt.current, delays.length - 1)], pollMaxSeconds * 1000)
      pollingAttempt.current += 1
      timer = window.setTimeout(poll, delay)
    }
    void poll()
    return () => { cancelled = true; if (timer !== undefined) window.clearTimeout(timer) }
  }, [shouldPoll, conversationVersion, load, pollMaxSeconds])

  useEffect(() => {
    const onFocus = () => { if (shouldPoll) void load() }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [shouldPoll, load])

  const send = async (message: string, retry?: { clientMessageId: string; expectedVersion: number }) => {
    if (!conversation || !canWrite || acceptedTurn != null || sending.current) return false
    sending.current = true
    const request = retry ?? (pendingRetry?.message === message ? pendingRetry : undefined)
    const clientMessageId = request?.clientMessageId ?? crypto.randomUUID()
    const expectedVersion = request?.expectedVersion ?? conversation.version
    const optimistic = optimisticMessage(conversation, message, clientMessageId)
    setConversation({ ...conversation, messages: [...conversation.messages, optimistic] })
    setAcceptedTurn(expectedVersion)
    setPendingRetry(null)
    setError(null)
    try {
      const result = await actionEngineService.appendMissionConversationMessage(conversation.id, {
        organizationId, expectedVersion, message, clientMessageId,
      })
      if (!mounted.current) return false
      setConversation(result.conversation)
      setDraft(current => current.trim() === message ? '' : current)
      pollingAttempt.current = 0
      if (!POLLING_STATUSES.has(result.conversation.status)) setAcceptedTurn(null)
      return true
    } catch (cause) {
      if (!mounted.current) return false
      let latest = conversation
      if (cause instanceof ApiClientError && cause.status === 409) {
        latest = await actionEngineService.getMissionConversation(conversation.id, organizationId).catch(() => conversation)
        if (!mounted.current) return false
      }
      setConversation(latest)
      setAcceptedTurn(null)
      setPendingRetry(['awaiting_user', 'brief_confirmation', 'blocked'].includes(latest.status)
        ? { message, clientMessageId, expectedVersion: latest.version }
        : null)
      setError(readError(cause))
      return false
    } finally {
      sending.current = false
    }
  }

  const confirmBrief = async () => {
    if (!conversation?.briefHash) return
    setAcceptedTurn(conversation.version)
    try {
      const result = await actionEngineService.confirmMissionConversationBrief(conversation.id, {
        organizationId, expectedVersion: conversation.version, briefHash: conversation.briefHash,
      })
      setConversation(result.conversation)
    } catch (cause) {
      setError(readError(cause)); setAcceptedTurn(null)
    }
  }

  const approvePlan = async (reference: MissionConversationPlanReference) => {
    if (!conversation?.missionId) return
    setAcceptedTurn(conversation.version); setError(null)
    try {
      await actionEngineService.approveMissionConversationPlan({
        organizationId, missionId: conversation.missionId, planId: reference.planId,
        approvalId: reference.approvalId, expectedMissionVersion: reference.missionVersion,
        subjectHash: reference.subjectHash,
      })
      await load()
    } catch (cause) { setError(readError(cause)); setAcceptedTurn(null) }
  }

  const requestPlanChanges = async (reference: MissionConversationPlanReference, reasonKey: DecisionReasonKey, comment?: string) => {
    if (!conversation) return
    setAcceptedTurn(conversation.version); setError(null)
    try {
      await actionEngineService.decideApproval(organizationId, {
        id: reference.approvalId, missionId: conversation.missionId ?? '', planId: reference.planId,
        approvalType: 'plan', status: 'pending', subjectHash: reference.subjectHash,
        requestedPayload: {}, createdAt: new Date().toISOString(),
      }, 'changes_requested', reasonKey, comment)
      await load()
    } catch (cause) { setError(readError(cause)); setAcceptedTurn(null) }
  }

  const cancel = async () => {
    if (!conversation) return
    try {
      setConversation(await actionEngineService.cancelMissionConversation(conversation.id, { organizationId, expectedVersion: conversation.version }))
    } catch (cause) { setError(readError(cause)) }
  }

  const retryProcessing = async () => {
    if (!conversation || acceptedTurn != null) return
    setAcceptedTurn(conversation.version)
    setError(null)
    try {
      const result = await actionEngineService.retryMissionConversationProcessing(conversation.id, {
        organizationId, expectedVersion: conversation.version,
      })
      setConversation(result.conversation)
      pollingAttempt.current = 0
    } catch (cause) {
      setError(readError(cause))
      setAcceptedTurn(null)
      await load().catch(() => undefined)
    }
  }

  if (loading) return <div className="grid min-h-[520px] place-items-center"><Loader2 className="h-6 w-6 animate-spin text-yx-blue" /></div>
  if (!conversation) return <div className="rounded-lg border border-yx-crit-line bg-yx-crit-soft p-5 text-sm text-yx-crit">{error ?? 'Conversa não encontrada.'}</div>
  const recordedProcessingError = typeof conversation.contextReadiness.processingError === 'string'
    ? conversation.contextReadiness.processingError
    : null
  const staleProcessing = conversation.status === 'collecting_context'
    && Date.now() - Date.parse(conversation.updatedAt) >= 30_000
  const processingError = recordedProcessingError ?? (staleProcessing ? 'conversation_processing_stalled' : null)
  const processing = (POLLING_STATUSES.has(conversation.status) && !processingError) || acceptedTurn != null
  const canInteract = canWrite && !['cancelled', 'converted'].includes(conversation.status)
  const writable = canInteract && conversation.status !== 'awaiting_plan_approval'
  const preparing = conversation.messages.at(-1)?.structuredPayload.crmPreparation === 'running'
  const liveStatus = processing ? (preparing ? 'Criando rascunhos para sua revisão.' : 'O agente está consultando a estratégia YUX e o contexto da empresa.') : statusLabel(conversation.status)

  return (
    <div className="flex min-h-[calc(100vh-7.5rem)] flex-col overflow-hidden border border-yx-line bg-yx-surface shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-yx-line px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <Link aria-label="Voltar para missões" className="rounded-full p-2 text-yx-fg-3 hover:bg-yx-surface-2" to={backHref}><ArrowLeft className="h-4 w-4" /></Link>
          <div className="min-w-0"><p className="truncate text-sm font-semibold text-yx-fg">{conversation.title}</p><p className="mt-0.5 text-xs text-yx-fg-3">{statusLabel(conversation.status)}</p></div>
        </div>
        <div className="flex items-center gap-2">
          <button className="inline-flex h-9 items-center gap-2 rounded-lg border border-yx-line px-3 text-xs font-semibold text-yx-fg-2 hover:bg-yx-surface-2" onClick={() => setContextOpen(true)} type="button"><BookOpen className="h-4 w-4" />Contexto usado</button>
          {conversation.missionId ? <Link className="inline-flex h-9 items-center gap-2 rounded-lg bg-yx-blue px-3 text-xs font-semibold text-white" to={missionHref(conversation.missionId)}>{conversation.messages.at(-1)?.structuredPayload.crmPreparation === 'completed' ? 'Revisar rascunhos' : 'Ver missão'} <ExternalLink className="h-3.5 w-3.5" /></Link> : null}
          {writable && !processing ? <button aria-label="Cancelar conversa" className="rounded-full p-2 text-yx-fg-3 hover:bg-yx-crit-soft hover:text-yx-crit" onClick={() => void cancel()} type="button"><XCircle className="h-4 w-4" /></button> : <MoreHorizontal className="h-4 w-4 text-yx-fg-3" />}
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        <MissionConversationThread strategyHref={strategyHref} conversation={conversation} processing={processing} processingError={processingError} canWrite={canInteract} onQuickReply={message => void send(message)} onConfirmBrief={() => void confirmBrief()} onRetry={pendingRetry ? () => void send(pendingRetry.message, pendingRetry) : processingError ? () => void retryProcessing() : undefined} onApprovePlan={reference => void approvePlan(reference)} onRequestPlanChanges={(reference, reasonKey, comment) => void requestPlanChanges(reference, reasonKey, comment)} correctionTarget={correctionTarget} onInlineCorrection={(missing, target) => setInlineCorrection({ missing, target })} />
        <div className="border-t border-yx-line bg-yx-surface px-4 py-4 sm:px-6"><div className="mx-auto max-w-3xl">{error ? <div role="alert" className="mb-2 flex items-center justify-between gap-3 text-xs text-yx-crit"><span>{error}</span>{pendingRetry ? <button className="shrink-0 font-semibold hover:underline" onClick={() => void send(pendingRetry.message, pendingRetry)} type="button">Tentar novamente</button> : null}</div> : null}{inlineCorrection ? <MissionInlineCorrectionPanel missing={inlineCorrection.missing} target={inlineCorrection.target} busy={processing} onCancel={() => setInlineCorrection(null)} onSave={async message => { if (await send(message)) setInlineCorrection(null) }} /> : null}{writable ? <MissionConversationComposer key={conversation.id} organizationId={organizationId} disabled={processing} value={draft} onValueChange={setDraft} onSend={send} /> : <p className="rounded-lg bg-yx-surface-2 p-3 text-center text-sm text-yx-fg-3">{conversation.status === 'cancelled' ? 'Esta conversa foi encerrada.' : 'Acompanhe a próxima etapa na missão.'}</p>}<p className="mt-2 text-center text-[11px] text-yx-fg-3">Nada é executado externamente sem passar pelas regras e aprovações da YUX.</p></div></div>
      </div>
      <p aria-live="polite" className="sr-only">{liveStatus}</p>
      <MissionContextDrawer conversation={conversation} open={contextOpen} onClose={() => setContextOpen(false)} correctionTarget={correctionTarget} onInlineCorrection={(missing, target) => { setContextOpen(false); setInlineCorrection({ missing, target }) }} />
    </div>
  )
}

function optimisticMessage(conversation: MissionConversation, content: string, clientMessageId: string): MissionConversationMessage {
  return { id: `pending-${clientMessageId}`, organizationId: conversation.organizationId, conversationId: conversation.id, sequence: conversation.messages.length + 1, actorType: 'user', messageKind: 'text', content, structuredPayload: {}, sourceRefs: [], clientMessageId, createdAt: new Date().toISOString() }
}

function readError(cause: unknown) {
  if (cause instanceof ApiClientError && [502, 503, 504].includes(cause.status)) {
    return 'O serviço está temporariamente indisponível. Seu texto foi preservado; tente novamente em instantes.'
  }
  if (cause instanceof TypeError) return 'Não foi possível conectar ao serviço. Seu texto foi preservado; tente novamente em instantes.'
  if (cause instanceof ApiClientError && cause.message === 'mission_conversation_version_conflict') {
    return 'A conversa foi atualizada. Sua mensagem não foi enviada; revise e tente novamente.'
  }
  return cause instanceof Error ? cause.message : 'Não foi possível continuar a conversa agora.'
}

function statusLabel(status: MissionConversation['status']) {
  return ({ collecting_context: 'Analisando contexto', awaiting_user: 'Aguardando sua resposta', brief_confirmation: 'Briefing pronto para confirmar', planning: 'Preparando plano', awaiting_plan_approval: 'Plano aguardando decisão', converted: 'Missão criada', blocked: 'Precisa de correção', cancelled: 'Conversa encerrada' } satisfies Record<MissionConversation['status'], string>)[status]
}
