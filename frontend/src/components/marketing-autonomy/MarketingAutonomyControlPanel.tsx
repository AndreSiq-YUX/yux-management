import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertOctagon,
  CheckCircle2,
  Clock3,
  DollarSign,
  Lock,
  PauseCircle,
  PlayCircle,
  Save,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { ErrorState, SkeletonCard, StatusChip, portalButtonClasses } from '@/components/portal-ui'
import { formatRelativeTime } from '@/lib/client-portal/portalDisplay'
import {
  marketingAutonomyService,
  type AccountAutonomyOverride,
  type AutonomyPreset,
  type BrandGuardrails,
  type CircuitBreakerGuardrails,
  type EditorialGuardrails,
  type FinancialGuardrails,
  type MarketingAutonomyStateResponse,
  type MatrixState,
} from '@/services/marketingAutonomyService'
import {
  metaMarketingService,
  type MetaMarketingAdConnection,
  type MetaMarketingPublishingConnection,
} from '@/services/metaMarketingService'

const PRESET_ORDER: AutonomyPreset[] = ['L0', 'L1', 'L2', 'L3', 'L4']

const MATRIX_STATE_LABELS: Record<MatrixState, string> = {
  blocked: 'Proibido',
  draft_only: 'Só rascunho',
  requires_approval: 'Pede permissão',
  auto_with_guardrails: 'Autônomo',
}

export interface MarketingAutonomyControlPanelProps {
  contractId: string
}

export function MarketingAutonomyControlPanel({ contractId }: MarketingAutonomyControlPanelProps) {
  const [state, setState] = useState<MarketingAutonomyStateResponse | null>(null)
  const [adConnections, setAdConnections] = useState<MetaMarketingAdConnection[]>([])
  const [publishingConnections, setPublishingConnections] = useState<MetaMarketingPublishingConnection[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [togglingKill, setTogglingKill] = useState(false)
  const [activeDomain, setActiveDomain] = useState<'social_organic' | 'paid_media'>('social_organic')

  const [preset, setPreset] = useState<AutonomyPreset>('L2')
  const [matrix, setMatrix] = useState<Record<string, MatrixState>>({})
  const [financial, setFinancial] = useState<FinancialGuardrails | null>(null)
  const [editorial, setEditorial] = useState<EditorialGuardrails | null>(null)
  const [brand, setBrand] = useState<BrandGuardrails | null>(null)
  const [breakers, setBreakers] = useState<CircuitBreakerGuardrails | null>(null)
  const [forbiddenTermsInput, setForbiddenTermsInput] = useState('')
  const [disclaimersInput, setDisclaimersInput] = useState('')

  const hydrate = useCallback((next: MarketingAutonomyStateResponse) => {
    setState(next)
    setPreset(next.profile.autonomyPreset)
    setMatrix({ ...next.profile.capabilityMatrix })
    setFinancial({ ...next.profile.financialGuardrails })
    setEditorial({ ...next.profile.editorialGuardrails })
    setBrand({ ...next.profile.brandGuardrails })
    setBreakers({ ...next.profile.circuitBreakers })
    setForbiddenTermsInput(next.profile.brandGuardrails.forbiddenTerms.join(', '))
    setDisclaimersInput(next.profile.brandGuardrails.requiredDisclaimers.join(', '))
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [autonomy, conns] = await Promise.all([
        marketingAutonomyService.getState(contractId),
        metaMarketingService.listConnections(contractId).catch(() => ({ adConnections: [], publishingConnections: [] })),
      ])
      hydrate(autonomy)
      setAdConnections(conns.adConnections)
      setPublishingConnections(conns.publishingConnections)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível carregar as permissões de autonomia.')
    } finally {
      setLoading(false)
    }
  }, [contractId, hydrate])

  useEffect(() => {
    void load()
  }, [load])

  const domainCapabilities = useMemo(
    () => (state?.catalog ?? []).filter(item => item.domain === activeDomain),
    [activeDomain, state?.catalog],
  )

  const handleSelectPreset = (nextPreset: AutonomyPreset) => {
    setPreset(nextPreset)
    if (!state) return
    const nextMatrix: Record<string, MatrixState> = {}
    for (const cap of state.catalog) {
      nextMatrix[cap.key] = cap.defaultsByPreset[nextPreset]
    }
    setMatrix(nextMatrix)
  }

  const handleSave = async () => {
    if (!financial || !editorial || !brand || !breakers) return
    setSaving(true)
    try {
      const updated = await marketingAutonomyService.saveProfile({
        contractId,
        autonomyPreset: preset,
        capabilityMatrix: matrix,
        financialGuardrails: financial,
        editorialGuardrails: editorial,
        brandGuardrails: {
          ...brand,
          forbiddenTerms: forbiddenTermsInput.split(',').map(s => s.trim()).filter(Boolean),
          requiredDisclaimers: disclaimersInput.split(',').map(s => s.trim()).filter(Boolean),
        },
        circuitBreakers: breakers,
      })
      hydrate(updated)
      toast.success(`Política de autonomia salva (${preset}).`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao salvar política de autonomia.')
    } finally {
      setSaving(false)
    }
  }

  const handleToggleKillSwitch = async () => {
    if (!state) return
    const nextEnabled = !state.organizationKillSwitch.active
    setTogglingKill(true)
    try {
      await marketingAutonomyService.setKillSwitch({
        contractId,
        enabled: nextEnabled,
        reason: nextEnabled
          ? 'Pausa de emergência acionada no Portal pelo cliente'
          : 'Agentes IA retomados pelo cliente no Portal',
      })
      toast.success(nextEnabled ? 'Todos os agentes de IA foram pausados imediatamente.' : 'Agentes de IA retomados.')
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao atualizar o Kill Switch.')
    } finally {
      setTogglingKill(false)
    }
  }

  const handleAccountOverride = async (
    accountKind: 'ads' | 'publishing',
    connectionId: string,
    next: Partial<AccountAutonomyOverride>,
  ) => {
    const existing = state?.accountOverrides.find(
      item => item.accountKind === accountKind && item.connectionId === connectionId,
    )
    try {
      await marketingAutonomyService.saveAccountOverride({
        contractId,
        accountKind,
        connectionId,
        paused: next.paused ?? existing?.paused ?? false,
        pauseReason: next.pauseReason ?? existing?.pauseReason ?? null,
        autonomyPresetCap: next.autonomyPresetCap !== undefined ? next.autonomyPresetCap : (existing?.autonomyPresetCap ?? null),
        capabilityOverrides: next.capabilityOverrides ?? existing?.capabilityOverrides ?? {},
      })
      toast.success('Regra da conta atualizada.')
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao salvar sobrescrita da conta.')
    }
  }

  if (loading) return <SkeletonCard lines={8} />
  if (error || !state || !financial || !editorial || !brand || !breakers) {
    return <ErrorState title="Não foi possível carregar o controle de autonomia." description={error || 'Tente novamente.'} onRetry={() => void load()} />
  }

  const killActive = state.organizationKillSwitch.active

  return (
    <div className="space-y-6">
      {/* 1-Click Emergency Kill Switch */}
      <section
        className={`flex flex-col gap-4 rounded-[10px] border p-5 sm:flex-row sm:items-center sm:justify-between ${
          killActive
            ? 'border-red-500/40 bg-red-500/10'
            : 'border-yx-line bg-yx-surface'
        }`}
      >
        <div className="flex items-start gap-3">
          {killActive ? (
            <AlertOctagon className="mt-0.5 h-6 w-6 shrink-0 text-red-600" />
          ) : (
            <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" />
          )}
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-base font-semibold text-yx-fg">
                {killActive ? 'Kill Switch ativo — Agentes de IA pausados' : 'Operação de Agentes IA liberada conforme matriz'}
              </h2>
              <StatusChip variant={killActive ? 'crit' : 'ok'}>
                {killActive ? 'Pausado' : `Nível ${preset}`}
              </StatusChip>
            </div>
            <p className="mt-1 text-xs text-yx-fg-2">
              {killActive
                ? `Nenhuma publicação ou mutação de anúncio pode rodar enquanto o bloqueio estiver ativo. Motivo: ${state.organizationKillSwitch.reason || 'Pausa manual'}.`
                : 'Se precisar interromper qualquer ação automática imediatamente, use o botão de pausa de emergência ao lado.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={togglingKill}
          onClick={handleToggleKillSwitch}
          className={
            killActive
              ? portalButtonClasses('primary', 'shrink-0')
              : 'inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-red-500/40 bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-60'
          }
        >
          {killActive ? <PlayCircle className="h-4 w-4" /> : <PauseCircle className="h-4 w-4" />}
          {togglingKill
            ? 'Aplicando...'
            : killActive
              ? 'Retomar Agentes IA'
              : 'Pausar Agentes IA Agora'}
        </button>
      </section>

      {/* 5 Autonomy Levels (L0-L4) */}
      <section className="rounded-[10px] border border-yx-line bg-yx-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-yx-fg">
              1. Nível base de autonomia dos agentes (L0 a L4)
            </h2>
            <p className="mt-0.5 text-xs text-yx-fg-2">
              Escolha um perfil inicial e personalize qualquer capacidade individualmente na matriz abaixo. Sempre prevalece a regra mais restritiva.
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className={portalButtonClasses('primary')}
          >
            <Save className="h-4 w-4" />
            {saving ? 'Salvando...' : 'Salvar configurações'}
          </button>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-5">
          {PRESET_ORDER.map(level => {
            const meta = state.presets[level]
            const active = preset === level
            return (
              <button
                key={level}
                type="button"
                onClick={() => handleSelectPreset(level)}
                className={`flex flex-col rounded-lg border p-3.5 text-left transition ${
                  active
                    ? 'border-yx-blue bg-yx-blue-soft/45 ring-1 ring-yx-blue'
                    : 'border-yx-line bg-yx-surface hover:border-yx-fg-3'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-display text-sm font-semibold text-yx-fg">{level}</span>
                  {level === 'L2' ? (
                    <span className="rounded-full bg-yx-blue-soft px-2 py-0.5 text-[10px] font-medium text-yx-blue">
                      Padrão
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 text-xs font-semibold text-yx-fg">{meta.shortLabel}</p>
                <p className="mt-1.5 text-[11px] leading-relaxed text-yx-fg-2">{meta.summary}</p>
                <p className="mt-2 border-t border-yx-line pt-2 text-[11px] text-yx-fg-3">{meta.humanRole}</p>
              </button>
            )
          })}
        </div>
      </section>

      {/* Granular 22-Capability Matrix */}
      <section className="rounded-[10px] border border-yx-line bg-yx-surface p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-yx-fg">
              2. Matriz granular de permissões por ação
            </h2>
            <p className="mt-0.5 text-xs text-yx-fg-2">
              Controle exato do que a IA pode fazer no Orgânico (FB/IG) e na Mídia Paga (Meta Ads). Ações destrutivas permanecem bloqueadas.
            </p>
          </div>
          <div className="inline-flex rounded-lg border border-yx-line bg-yx-surface-2 p-1">
            <button
              type="button"
              onClick={() => setActiveDomain('social_organic')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                activeDomain === 'social_organic' ? 'bg-yx-surface text-yx-fg shadow-sm' : 'text-yx-fg-2'
              }`}
            >
              Social Orgânico (FB/IG)
            </button>
            <button
              type="button"
              onClick={() => setActiveDomain('paid_media')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                activeDomain === 'paid_media' ? 'bg-yx-surface text-yx-fg shadow-sm' : 'text-yx-fg-2'
              }`}
            >
              Mídia Paga (Meta Ads)
            </button>
          </div>
        </div>

        <div className="mt-4 divide-y divide-yx-line rounded-lg border border-yx-line">
          {domainCapabilities.map(cap => {
            const current = matrix[cap.key] ?? cap.defaultsByPreset[preset]
            const isDestructive = cap.effect === 'destructive'
            return (
              <div
                key={cap.key}
                className="flex flex-col gap-3 p-3.5 lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-yx-fg">{cap.title}</span>
                    {isDestructive ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2 py-0.5 text-[10px] font-medium text-red-600">
                        <Lock className="h-3 w-3" /> Destrutiva (sempre bloqueada)
                      </span>
                    ) : cap.defaultApproval === 'always' && current === 'auto_with_guardrails' ? (
                      <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-700">
                        Requer AutonomyGrant assinado + guardrails
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-xs text-yx-fg-2">{cap.description}</p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(['blocked', 'draft_only', 'requires_approval', 'auto_with_guardrails'] as MatrixState[]).map(option => {
                    const allowed = cap.allowedStates.includes(option)
                    const selected = current === option
                    return (
                      <button
                        key={option}
                        type="button"
                        disabled={!allowed}
                        onClick={() => setMatrix(prev => ({ ...prev, [cap.key]: option }))}
                        className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                          selected
                            ? option === 'blocked'
                              ? 'border-red-500/40 bg-red-500/15 text-red-700'
                              : option === 'auto_with_guardrails'
                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700'
                                : 'border-yx-blue bg-yx-blue-soft text-yx-blue'
                            : 'border-yx-line bg-yx-surface text-yx-fg-2 hover:border-yx-fg-3'
                        } disabled:cursor-not-allowed disabled:opacity-35`}
                      >
                        {MATRIX_STATE_LABELS[option]}
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      </section>

      {/* Guardrails Grid */}
      <section className="grid gap-4 lg:grid-cols-2">
        <article className="space-y-3 rounded-[10px] border border-yx-line bg-yx-surface p-5">
          <div className="flex items-center gap-2">
            <DollarSign className="h-4 w-4 text-yx-blue" />
            <h3 className="font-display text-sm font-semibold text-yx-fg">Guardrails Financeiros (Meta Ads)</h3>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs text-yx-fg-2">
              Teto diário total (R$)
              <input
                type="number"
                min={0}
                value={financial.maxDailySpendBrl}
                onChange={e => setFinancial({ ...financial, maxDailySpendBrl: Number(e.target.value) })}
                className="mt-1 w-full rounded-md border border-yx-line bg-yx-surface px-2.5 py-1.5 text-sm text-yx-fg"
              />
            </label>
            <label className="text-xs text-yx-fg-2">
              Teto mensal total (R$)
              <input
                type="number"
                min={0}
                value={financial.maxMonthlySpendBrl}
                onChange={e => setFinancial({ ...financial, maxMonthlySpendBrl: Number(e.target.value) })}
                className="mt-1 w-full rounded-md border border-yx-line bg-yx-surface px-2.5 py-1.5 text-sm text-yx-fg"
              />
            </label>
            <label className="text-xs text-yx-fg-2">
              Aumento máximo em 24h (máx. 20%)
              <input
                type="number"
                min={1}
                max={20}
                value={financial.maxBudgetIncreasePct24h}
                onChange={e => setFinancial({ ...financial, maxBudgetIncreasePct24h: Math.min(20, Math.max(1, Number(e.target.value))) })}
                className="mt-1 w-full rounded-md border border-yx-line bg-yx-surface px-2.5 py-1.5 text-sm text-yx-fg"
              />
            </label>
            <label className="text-xs text-yx-fg-2">
              Aprovação obrigatória acima de (R$/dia)
              <input
                type="number"
                min={0}
                value={financial.dualApprovalThresholdBrl}
                onChange={e => setFinancial({ ...financial, dualApprovalThresholdBrl: Number(e.target.value) })}
                className="mt-1 w-full rounded-md border border-yx-line bg-yx-surface px-2.5 py-1.5 text-sm text-yx-fg"
              />
            </label>
          </div>
          <label className="flex items-center gap-2 text-xs text-yx-fg-2">
            <input
              type="checkbox"
              checked={financial.requireValidTracking}
              onChange={e => setFinancial({ ...financial, requireValidTracking: e.target.checked })}
            />
            Bloquear ativação automática se Pixel ou UTMs estiverem ausentes/quebrados
          </label>
        </article>

        <article className="space-y-3 rounded-[10px] border border-yx-line bg-yx-surface p-5">
          <div className="flex items-center gap-2">
            <Clock3 className="h-4 w-4 text-yx-blue" />
            <h3 className="font-display text-sm font-semibold text-yx-fg">Guardrails Editoriais &amp; Horários (FB/IG)</h3>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs text-yx-fg-2">
              Máximo de posts por dia
              <input
                type="number"
                min={1}
                max={25}
                value={editorial.maxPostsPerDay}
                onChange={e => setEditorial({ ...editorial, maxPostsPerDay: Number(e.target.value) })}
                className="mt-1 w-full rounded-md border border-yx-line bg-yx-surface px-2.5 py-1.5 text-sm text-yx-fg"
              />
            </label>
            <label className="text-xs text-yx-fg-2">
              Máximo de posts por semana
              <input
                type="number"
                min={1}
                max={100}
                value={editorial.maxPostsPerWeek}
                onChange={e => setEditorial({ ...editorial, maxPostsPerWeek: Number(e.target.value) })}
                className="mt-1 w-full rounded-md border border-yx-line bg-yx-surface px-2.5 py-1.5 text-sm text-yx-fg"
              />
            </label>
            <label className="text-xs text-yx-fg-2">
              Quiet Hours — início (não postar)
              <input
                type="time"
                value={editorial.quietHoursStart}
                onChange={e => setEditorial({ ...editorial, quietHoursStart: e.target.value })}
                className="mt-1 w-full rounded-md border border-yx-line bg-yx-surface px-2.5 py-1.5 text-sm text-yx-fg"
              />
            </label>
            <label className="text-xs text-yx-fg-2">
              Quiet Hours — fim
              <input
                type="time"
                value={editorial.quietHoursEnd}
                onChange={e => setEditorial({ ...editorial, quietHoursEnd: e.target.value })}
                className="mt-1 w-full rounded-md border border-yx-line bg-yx-surface px-2.5 py-1.5 text-sm text-yx-fg"
              />
            </label>
          </div>
        </article>

        <article className="space-y-3 rounded-[10px] border border-yx-line bg-yx-surface p-5">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-yx-blue" />
            <h3 className="font-display text-sm font-semibold text-yx-fg">Brand Guardrails &amp; Compliance</h3>
          </div>
          <label className="block text-xs text-yx-fg-2">
            Palavras/termos proibidos (separados por vírgula)
            <input
              type="text"
              value={forbiddenTermsInput}
              onChange={e => setForbiddenTermsInput(e.target.value)}
              placeholder="ex.: grátis para sempre, milagre, 100% garantido"
              className="mt-1 w-full rounded-md border border-yx-line bg-yx-surface px-2.5 py-1.5 text-sm text-yx-fg"
            />
          </label>
          <label className="block text-xs text-yx-fg-2">
            Disclaimers obrigatórios (separados por vírgula)
            <input
              type="text"
              value={disclaimersInput}
              onChange={e => setDisclaimersInput(e.target.value)}
              placeholder="ex.: Consulte condições, CRM 12345"
              className="mt-1 w-full rounded-md border border-yx-line bg-yx-surface px-2.5 py-1.5 text-sm text-yx-fg"
            />
          </label>
          <label className="flex items-center gap-2 text-xs text-yx-fg-2">
            <input
              type="checkbox"
              checked={brand.downgradeOnWarning}
              onChange={e => setBrand({ ...brand, downgradeOnWarning: e.target.checked })}
            />
            Se detectar alerta de marca ou proporção inválida, exigir aprovação humana automaticamente
          </label>
        </article>

        <article className="space-y-3 rounded-[10px] border border-yx-line bg-yx-surface p-5">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-yx-blue" />
            <h3 className="font-display text-sm font-semibold text-yx-fg">Auto-Contenção (Circuit Breakers)</h3>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs text-yx-fg-2">
              Pausar autonomia se perder tracking (horas)
              <input
                type="number"
                min={1}
                max={168}
                value={breakers.pauseOnTrackingLossHours}
                onChange={e => setBreakers({ ...breakers, pauseOnTrackingLossHours: Number(e.target.value) })}
                className="mt-1 w-full rounded-md border border-yx-line bg-yx-surface px-2.5 py-1.5 text-sm text-yx-fg"
              />
            </label>
            <label className="text-xs text-yx-fg-2">
              Pausar se CPA subir acima de (%)
              <input
                type="number"
                min={5}
                max={500}
                value={breakers.maxCpaSpikePct}
                onChange={e => setBreakers({ ...breakers, maxCpaSpikePct: Number(e.target.value) })}
                className="mt-1 w-full rounded-md border border-yx-line bg-yx-surface px-2.5 py-1.5 text-sm text-yx-fg"
              />
            </label>
          </div>
          <label className="flex items-center gap-2 text-xs text-yx-fg-2">
            <input
              type="checkbox"
              checked={breakers.pauseOnDisapprovedAd}
              onChange={e => setBreakers({ ...breakers, pauseOnDisapprovedAd: e.target.checked })}
            />
            Pausar autonomia imediatamente se algum anúncio for reprovado pela Meta
          </label>
        </article>
      </section>

      {/* Per-Account Overrides */}
      {adConnections.length > 0 || publishingConnections.length > 0 ? (
        <section className="rounded-[10px] border border-yx-line bg-yx-surface p-5">
          <h2 className="font-display text-base font-semibold text-yx-fg">
            3. Restrições por conta conectada
          </h2>
          <p className="mt-0.5 text-xs text-yx-fg-2">
            Você pode pausar a IA ou aplicar um nível máximo mais restritivo em uma conta específica sem alterar o restante do contrato.
          </p>
          <div className="mt-3 space-y-2.5">
            {[
              ...adConnections.map(c => ({ kind: 'ads' as const, id: c.id, name: c.name, subtitle: `Meta Ads · ${c.externalAccountId ?? ''}` })),
              ...publishingConnections.map(c => ({ kind: 'publishing' as const, id: c.id, name: c.name, subtitle: c.provider === 'meta_instagram' ? 'Instagram Business' : 'Página Facebook' })),
            ].map(conn => {
              const ov = state.accountOverrides.find(item => item.accountKind === conn.kind && item.connectionId === conn.id)
              const paused = Boolean(ov?.paused)
              return (
                <div
                  key={`${conn.kind}:${conn.id}`}
                  className="flex flex-col gap-3 rounded-lg border border-yx-line bg-yx-surface-2/40 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-yx-fg">{conn.name}</span>
                      {paused ? <StatusChip variant="crit">IA Pausada</StatusChip> : <StatusChip variant="ok">Ativo</StatusChip>}
                    </div>
                    <p className="text-xs text-yx-fg-3">{conn.subtitle}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`Teto de autonomia para ${conn.name}`}
                      value={ov?.autonomyPresetCap ?? ''}
                      onChange={e =>
                        void handleAccountOverride(conn.kind, conn.id, {
                          autonomyPresetCap: (e.target.value || null) as AutonomyPreset | null,
                        })
                      }
                      className="rounded-md border border-yx-line bg-yx-surface px-2.5 py-1.5 text-xs text-yx-fg"
                    >
                      <option value="">Usar padrão do contrato ({preset})</option>
                      {PRESET_ORDER.map(level => (
                        <option key={level} value={level}>Limitar no máximo a {level}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        void handleAccountOverride(conn.kind, conn.id, {
                          paused: !paused,
                          pauseReason: !paused ? 'Conta pausada individualmente pelo cliente' : null,
                        })
                      }
                      className={portalButtonClasses('ghost')}
                    >
                      {paused ? 'Retomar conta' : 'Pausar IA nesta conta'}
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      ) : null}

      {/* Recent Audit Log */}
      {state.auditLog.length > 0 ? (
        <section className="rounded-[10px] border border-yx-line bg-yx-surface p-5">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-yx-blue" />
            <h2 className="font-display text-sm font-semibold text-yx-fg">Histórico recente de governança</h2>
          </div>
          <div className="mt-3 divide-y divide-yx-line text-xs">
            {state.auditLog.slice(0, 8).map(entry => (
              <div key={entry.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="font-medium text-yx-fg">{entry.reason || entry.eventType}</span>
                <span className="text-yx-fg-3">{formatRelativeTime(entry.createdAt)}</span>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  )
}
