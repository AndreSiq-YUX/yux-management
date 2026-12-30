import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  FileText,
  Gauge,
  Globe2,
  Image,
  Link2,
  Megaphone,
  MousePointer2,
  Radio,
  Save,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Target,
  Users,
  Zap,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import {
  PageHeader,
  ResponsiveTable,
  StatusChip,
  portalButtonClasses,
} from '@/components/portal-ui'
import { SocialPostPreviewSimulator } from '@/components/social-organic/SocialPostPreviewSimulator'
import { campaignService } from '@/services/campaignService'
import {
  metaMarketingService,
  type MetaMarketingAdConnection,
  type MetaMarketingPublishingConnection,
} from '@/services/metaMarketingService'
import { cn } from '@/lib/utils'
import type { AdProviderConnection, CreateCampaignDraftInput } from '@/types/campaign'
import type { ContractDetails } from '@/types/platform'

type BuilderStepKey = 'strategy' | 'campaign' | 'audience' | 'creative' | 'tracking' | 'review'
// Strictly aligned to the 4 objectives accepted by campaigns.objective CHECK constraint.
type CampaignObjectiveOption = 'lead_generation' | 'conversions' | 'traffic' | 'awareness'
type BuilderStatus = 'complete' | 'editing' | 'pending' | 'blocked'

interface MetaCampaignBuilderProps {
  contract: ContractDetails
  organizationId?: string
  onBack: () => void
  onSaveDraft: (input: CreateCampaignDraftInput) => Promise<void>
  onSubmitForApproval: (input: CreateCampaignDraftInput) => Promise<void>
}

interface BuilderStep {
  key: BuilderStepKey
  label: string
  description: string
  icon: LucideIcon
  status: BuilderStatus
}

interface ObjectiveCard {
  key: CampaignObjectiveOption
  label: string
  description: string
  icon: LucideIcon
}

interface CampaignFormState {
  objective: CampaignObjectiveOption
  name: string
  offer: string
  promise: string
  specialAdCategory: 'NONE' | 'CREDIT' | 'EMPLOYMENT' | 'HOUSING'
  selectedConnectionId: string
  startsAt: string
  endsAt: string
  /** Públicos separados por vírgula. */
  audience: string
  country: string
  ageMin: string
  ageMax: string
  gender: 'all' | 'female' | 'male'
  advantageAudience: boolean
  dailyBudget: string
  totalBudget: string
  destinationType: 'landing_page' | 'lead_form' | 'whatsapp'
  landingPageUrl: string
  pixelId: string
  utmCampaign: string
  adHeadline: string
  adText: string
  adCta: string
  mediaUrl: string
  mediaType: 'image' | 'video'
  advantagePlusCreative: boolean
}

const objectiveCards: ObjectiveCard[] = [
  { key: 'lead_generation', label: 'Leads (ODAX)', description: 'Capturar contatos no WhatsApp, formulário ou CRM.', icon: Target },
  { key: 'conversions', label: 'Vendas (ODAX)', description: 'Otimizar para evento comercial ou compra via Pixel.', icon: BarChart3 },
  { key: 'traffic', label: 'Tráfego (ODAX)', description: 'Levar visitantes qualificados para uma página.', icon: MousePointer2 },
  { key: 'awareness', label: 'Reconhecimento (ODAX)', description: 'Expandir alcance e lembrança da marca.', icon: Radio },
]

const emptyForm: CampaignFormState = {
  objective: 'lead_generation',
  name: '',
  offer: '',
  promise: '',
  specialAdCategory: 'NONE',
  selectedConnectionId: '',
  startsAt: new Date().toISOString().slice(0, 10),
  endsAt: '',
  audience: '',
  country: 'BR',
  ageMin: '21',
  ageMax: '55',
  gender: 'all',
  advantageAudience: true,
  dailyBudget: '',
  totalBudget: '',
  destinationType: 'landing_page',
  landingPageUrl: '',
  pixelId: '',
  utmCampaign: '',
  adHeadline: '',
  adText: '',
  adCta: 'Saiba mais',
  mediaUrl: '',
  mediaType: 'image',
  advantagePlusCreative: true,
}

const STEP_ORDER: BuilderStepKey[] = ['strategy', 'campaign', 'audience', 'creative', 'tracking', 'review']

const NEUTRAL_ACCOUNT_LABEL = 'Conta de anúncios: verificar na publicação'

export function MetaCampaignBuilder({
  contract,
  organizationId,
  onBack,
  onSaveDraft,
  onSubmitForApproval,
}: MetaCampaignBuilderProps) {
  const [activeStep, setActiveStep] = useState<BuilderStepKey>('strategy')
  const [form, setForm] = useState<CampaignFormState>(emptyForm)
  const [isSaving, setIsSaving] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [connection, setConnection] = useState<AdProviderConnection | null>(null)
  const [metaAdConnections, setMetaAdConnections] = useState<MetaMarketingAdConnection[]>([])
  const [metaPublishingConnections, setMetaPublishingConnections] = useState<MetaMarketingPublishingConnection[]>([])

  useEffect(() => {
    let cancelled = false
    const loadConnection = async () => {
      try {
        const metaConns = await metaMarketingService.listConnections(contract.id)
        if (!cancelled) {
          setMetaAdConnections(metaConns.adConnections)
          setMetaPublishingConnections(metaConns.publishingConnections)
          const firstMeta = metaConns.adConnections.find(c => c.status === 'connected') || metaConns.adConnections[0]
          if (firstMeta) {
            setForm(prev => ({
              ...prev,
              selectedConnectionId: prev.selectedConnectionId || firstMeta.id,
              pixelId: prev.pixelId || firstMeta.defaultPixelId || '',
            }))
          }
        }
      } catch {
        // Fallback silently to legacy provider connections below.
      }
      try {
        const connections = await campaignService.getProviderConnections()
        const metaConnections = connections.filter(item =>
          item.provider === 'meta'
          && (item.contractId === contract.id || (!item.contractId && item.clientId === contract.clientId)),
        )
        const preferred = metaConnections.find(item => item.status === 'connected') || metaConnections[0] || null
        if (!cancelled) setConnection(preferred)
      } catch {
        // Sem dado real da conta: o chip neutro continua valendo.
        if (!cancelled) setConnection(null)
      }
    }
    void loadConnection()
    return () => { cancelled = true }
  }, [contract.clientId, contract.id])

  const selectedMetaAdConnection = useMemo(
    () => metaAdConnections.find(item => item.id === form.selectedConnectionId) ?? metaAdConnections[0] ?? null,
    [form.selectedConnectionId, metaAdConnections],
  )
  const linkedPage = useMemo(
    () => metaPublishingConnections.find(item => item.provider === 'meta_facebook' && item.status === 'connected') ?? metaPublishingConnections[0] ?? null,
    [metaPublishingConnections],
  )
  const linkedInstagram = useMemo(
    () => metaPublishingConnections.find(item => item.provider === 'meta_instagram' && item.status === 'connected') ?? null,
    [metaPublishingConnections],
  )

  const audienceTags = useMemo(() => splitList(form.audience), [form.audience])
  const dailyBudget = toAmount(form.dailyBudget)
  const totalBudget = toAmount(form.totalBudget)
  const canSave = Boolean(organizationId) && form.name.trim().length > 0 && dailyBudget > 0

  const readiness = useMemo(
    () => buildReadiness(form, audienceTags, connection),
    [form, audienceTags, connection],
  )
  const steps = useMemo<BuilderStep[]>(() => {
    const done = {
      strategy: form.name.trim() !== '' && form.offer.trim() !== '' && form.promise.trim() !== '',
      campaign: dailyBudget > 0,
      audience: audienceTags.length > 0,
      creative: form.adHeadline.trim() !== '' && form.adText.trim() !== '',
      tracking: form.utmCampaign.trim() !== '',
    }
    const statusOf = (key: Exclude<BuilderStepKey, 'review'>): BuilderStatus =>
      activeStep === key ? 'editing' : done[key] ? 'complete' : 'pending'

    return [
      { key: 'strategy', label: 'Estratégia', description: 'Oferta, promessa e objetivo.', icon: Sparkles, status: statusOf('strategy') },
      { key: 'campaign', label: 'Configuração da campanha', description: 'Orçamento e estrutura.', icon: SlidersHorizontal, status: statusOf('campaign') },
      { key: 'audience', label: 'Público e segmentação', description: 'Quem deve ver o anúncio.', icon: Users, status: statusOf('audience') },
      { key: 'creative', label: 'Criativos e anúncios', description: 'Título, texto e chamada.', icon: Image, status: statusOf('creative') },
      { key: 'tracking', label: 'Rastreamento e destino', description: 'UTM e vínculo com o CRM.', icon: Link2, status: statusOf('tracking') },
      { key: 'review', label: 'Revisão e envio', description: 'Pendências, aprovação e envio.', icon: ShieldCheck, status: activeStep === 'review' ? 'editing' : readiness.blockers > 0 ? 'blocked' : 'pending' },
    ]
  }, [activeStep, audienceTags.length, dailyBudget, form, readiness.blockers])

  const payload = useMemo<CreateCampaignDraftInput>(() => ({
    organizationId: organizationId || '',
    clientId: contract.clientId,
    contractId: contract.id,
    providerConnectionId: selectedMetaAdConnection?.id || connection?.id || undefined,
    provider: 'meta',
    name: form.name.trim(),
    objective: form.objective,
    dailyBudget,
    totalBudget: totalBudget > 0 ? totalBudget : undefined,
    startsAt: form.startsAt ? new Date(`${form.startsAt}T00:00:00Z`).toISOString() : undefined,
    endsAt: form.endsAt ? new Date(`${form.endsAt}T23:59:59Z`).toISOString() : undefined,
    utmCampaign: form.utmCampaign.trim() || undefined,
  }), [connection?.id, contract.clientId, contract.id, dailyBudget, form, organizationId, selectedMetaAdConnection?.id, totalBudget])

  const handleSaveDraft = async () => {
    setIsSaving(true)
    try {
      await onSaveDraft(payload)
    } finally {
      setIsSaving(false)
    }
  }

  const handleSubmitForApproval = async () => {
    setIsSubmitting(true)
    try {
      await onSubmitForApproval(payload)
    } finally {
      setIsSubmitting(false)
    }
  }

  const setField = <K extends keyof CampaignFormState>(key: K) => (value: CampaignFormState[K]) =>
    setForm(current => ({ ...current, [key]: value }))


  const structure: StructureItem[] = [
    { level: 'Campanha', icon: Megaphone, name: form.name.trim() || 'Não definido', role: objectiveLabel(form.objective), filled: form.name.trim() !== '' },
    { level: 'Conjunto', icon: Users, name: audienceTags.join(', ') || 'Não definido', role: 'Público principal', filled: audienceTags.length > 0 },
    { level: 'Anúncio', icon: Image, name: form.adHeadline.trim() || 'Não definido', role: 'Título do anúncio', filled: form.adHeadline.trim() !== '' },
  ]


  const stepIndex = STEP_ORDER.indexOf(activeStep)
  const goToRelativeStep = (delta: number) => {
    const next = STEP_ORDER[Math.min(STEP_ORDER.length - 1, Math.max(0, stepIndex + delta))]
    if (next) setActiveStep(next)
  }

  return (
    <div className="w-full space-y-6">
      <button type="button" onClick={onBack} className={portalButtonClasses('ghost')}>
        <ArrowLeft aria-hidden="true" />
        Voltar para campanhas
      </button>

      <PageHeader
        title="Nova campanha Meta Ads"
        lead="Monte e revise sua campanha: estratégia, público, orçamento, anúncio e rastreamento."
        meta={
          <>
            {contract.name ? <StatusChip icon={Megaphone}>{`Contrato: ${contract.name}`}</StatusChip> : null}
            {connection ? (
              <StatusChip icon={Globe2} variant={connection.status === 'connected' ? 'ok' : 'warn'}>
                {`Conta Meta: ${connection.name}`}
              </StatusChip>
            ) : (
              <StatusChip icon={Globe2}>{NEUTRAL_ACCOUNT_LABEL}</StatusChip>
            )}
            <StatusChip icon={FileText} variant="warn">Rascunho</StatusChip>
          </>
        }
        actions={
          <>
            <button
              type="button"
              title="Salvar rascunho"
              className={portalButtonClasses('ghost')}
              disabled={isSaving || !canSave}
              onClick={handleSaveDraft}
            >
              <Save aria-hidden="true" />
              {isSaving ? 'Salvando...' : 'Salvar rascunho'}
            </button>
            <button
              type="button"
              title="Enviar para aprovação"
              className={portalButtonClasses('ghost')}
              disabled={isSubmitting || !canSave}
              onClick={handleSubmitForApproval}
            >
              <Send aria-hidden="true" />
              {isSubmitting ? 'Enviando...' : 'Enviar para aprovação'}
            </button>
            <button
              type="button"
              title="Revisar antes de enviar"
              className={portalButtonClasses('primary')}
              onClick={() => setActiveStep('review')}
            >
              <Zap aria-hidden="true" />
              Revisar antes de enviar
            </button>
          </>
        }
      />
      {!canSave ? <p className="-mt-3 text-xs text-yx-fg-3">Informe o nome e o orçamento diário para salvar ou enviar.</p> : null}

      <div className="grid gap-4 2xl:grid-cols-[280px_minmax(0,1fr)_380px]">
        <nav aria-label="Etapas da campanha" className={cn(cardClasses, 'overflow-hidden self-start')}>
          <div className="border-b border-yx-line px-4 py-4">
            <p className={eyebrowClasses}>Etapas da campanha</p>
            <p className="mt-1 text-xs leading-5 text-yx-fg-3">Siga as etapas até enviar para aprovação.</p>
          </div>
          <div className="divide-y divide-yx-line">
            {steps.map((step, index) => (
              <button
                key={step.key}
                type="button"
                aria-current={activeStep === step.key ? 'step' : undefined}
                onClick={() => setActiveStep(step.key)}
                className={cn(
                  'flex min-h-12 w-full items-start gap-3 px-4 py-3.5 text-left transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-yx-blue',
                  activeStep === step.key ? 'bg-yx-blue-soft' : 'bg-yx-surface hover:bg-yx-surface-2',
                )}
              >
                <span
                  className={cn(
                    'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border',
                    step.status === 'editing' && 'border-yx-blue bg-yx-blue-soft text-yx-blue',
                    step.status === 'complete' && 'border-yx-ok-line bg-yx-ok-soft text-yx-ok',
                    step.status === 'pending' && 'border-yx-line-strong bg-yx-surface text-yx-fg-3',
                    step.status === 'blocked' && 'border-yx-warn-line bg-yx-warn-soft text-yx-warn',
                  )}
                >
                  <step.icon aria-hidden="true" className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-yx-fg">{index + 1}. {step.label}</span>
                    <StepStatus status={step.status} />
                  </span>
                  <span className="mt-1 block text-xs leading-5 text-yx-fg-3">{step.description}</span>
                </span>
              </button>
            ))}
          </div>
        </nav>

        <div className="min-w-0 space-y-4">
          {activeStep === 'strategy' ? (
            <BuilderCard title="1. Estratégia e objetivo (ODAX)" description="Defina o objetivo oficial da Meta, a oferta e a tese comercial antes da configuração técnica.">
              <div className="space-y-5">
                <div>
                  <SectionLabel icon={Target} label="Objetivo da campanha" />
                  <div className="mt-3 grid grid-cols-1 gap-3 min-[560px]:grid-cols-2 xl:grid-cols-4">
                    {objectiveCards.map(objective => (
                      <button
                        key={objective.key}
                        type="button"
                        aria-pressed={form.objective === objective.key}
                        onClick={() => setField('objective')(objective.key)}
                        className={cn(
                          'min-h-[110px] rounded-lg border bg-yx-surface p-4 text-left transition-colors',
                          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yx-blue',
                          form.objective === objective.key
                            ? 'border-yx-blue bg-yx-blue-soft'
                            : 'border-yx-line-strong hover:border-yx-blue',
                        )}
                      >
                        <span
                          className={cn(
                            'flex h-9 w-9 items-center justify-center rounded-full border',
                            form.objective === objective.key ? 'border-yx-blue bg-yx-surface text-yx-blue' : 'border-yx-line-strong text-yx-fg-3',
                          )}
                        >
                          <objective.icon aria-hidden="true" className="h-4 w-4" />
                        </span>
                        <span className="mt-3 block text-sm font-semibold text-yx-fg">{objective.label}</span>
                        <span className="mt-1 block text-xs leading-5 text-yx-fg-3">{objective.description}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid gap-4 xl:grid-cols-2">
                  <EditableField label="Nome da campanha" value={form.name} placeholder="Ex.: Captação de leads - Julho" onChange={setField('name')} />
                  <EditableField label="Oferta principal" value={form.offer} placeholder="Ex.: Diagnóstico gratuito em 48h" onChange={setField('offer')} />
                  <EditableField
                    label="Promessa comercial"
                    value={form.promise}
                    placeholder="Ex.: Reduzir a perda de leads por demora no atendimento"
                    onChange={setField('promise')}
                    className="xl:col-span-2"
                  />
                </div>

                <label className="block text-xs font-medium text-yx-fg-2">
                  Categoria especial de anúncios da Meta
                  <select
                    value={form.specialAdCategory}
                    onChange={e => setField('specialAdCategory')(e.target.value as CampaignFormState['specialAdCategory'])}
                    className="mt-1 w-full rounded-lg border border-yx-line-strong bg-yx-surface px-3 py-2 text-sm text-yx-fg"
                  >
                    <option value="NONE">Nenhuma categoria especial</option>
                    <option value="CREDIT">Crédito / Financeiro</option>
                    <option value="EMPLOYMENT">Emprego / Vagas</option>
                    <option value="HOUSING">Imóveis / Moradia</option>
                  </select>
                </label>
              </div>
            </BuilderCard>
          ) : null}

          {activeStep === 'campaign' ? (
            <BuilderCard title="2. Conta Meta Ads, orçamento e cronograma" description="Escolha a conta de anúncios vinculada, a verba diária/total e a janela de veiculação.">
              <div className="space-y-4">
                <label className="block text-xs font-medium text-yx-fg-2">
                  Conta de anúncios conectada
                  <select
                    value={form.selectedConnectionId}
                    onChange={e => setField('selectedConnectionId')(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-yx-line-strong bg-yx-surface px-3 py-2 text-sm text-yx-fg"
                  >
                    {metaAdConnections.length === 0 ? (
                      <option value="">{connection ? `${connection.name}` : 'Nenhuma conta Meta Ads vinculada ainda'}</option>
                    ) : (
                      metaAdConnections.map(conn => (
                        <option key={conn.id} value={conn.id}>
                          {conn.name} ({conn.externalAccountId ? `act_${conn.externalAccountId}` : conn.status})
                        </option>
                      ))
                    )}
                  </select>
                </label>

                <div className="grid gap-4 xl:grid-cols-2">
                  <EditableField label="Orçamento diário (R$)" value={form.dailyBudget} placeholder="Ex.: 80" inputMode="decimal" onChange={setField('dailyBudget')} />
                  <EditableField label="Orçamento total (R$)" value={form.totalBudget} placeholder="Ex.: 2400" inputMode="decimal" onChange={setField('totalBudget')} />
                  <label className="block text-xs font-medium text-yx-fg-2">
                    Data de início
                    <input
                      type="date"
                      value={form.startsAt}
                      onChange={e => setField('startsAt')(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-yx-line-strong bg-yx-surface px-3 py-2 text-sm text-yx-fg"
                    />
                  </label>
                  <label className="block text-xs font-medium text-yx-fg-2">
                    Data de término (opcional)
                    <input
                      type="date"
                      value={form.endsAt}
                      onChange={e => setField('endsAt')(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-yx-line-strong bg-yx-surface px-3 py-2 text-sm text-yx-fg"
                    />
                  </label>
                </div>
              </div>
            </BuilderCard>
          ) : null}

          {activeStep === 'audience' ? (
            <BuilderCard title="3. Público e segmentação (Ad Set)" description="Configure localização, faixa etária, interesses e Advantage+ Audience.">
              <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-3">
                  <EditableField label="País (ISO)" value={form.country} placeholder="BR" onChange={setField('country')} />
                  <EditableField label="Idade mínima" value={form.ageMin} placeholder="21" inputMode="numeric" onChange={setField('ageMin')} />
                  <EditableField label="Idade máxima" value={form.ageMax} placeholder="55" inputMode="numeric" onChange={setField('ageMax')} />
                </div>

                <label className="block text-xs font-medium text-yx-fg-2">
                  Gênero
                  <select
                    value={form.gender}
                    onChange={e => setField('gender')(e.target.value as CampaignFormState['gender'])}
                    className="mt-1 w-full rounded-lg border border-yx-line-strong bg-yx-surface px-3 py-2 text-sm text-yx-fg"
                  >
                    <option value="all">Todos</option>
                    <option value="female">Feminino</option>
                    <option value="male">Masculino</option>
                  </select>
                </label>

                <EditableField
                  label="Públicos / Interesses (separados por vírgula)"
                  value={form.audience}
                  placeholder="Ex.: Clínicas médicas, Odontologia, Saúde particular"
                  onChange={setField('audience')}
                />
                <div className="flex flex-wrap gap-2">
                  {audienceTags.length > 0 ? (
                    audienceTags.map(tag => <StatusChip key={tag}>{tag}</StatusChip>)
                  ) : (
                    <span className="text-xs text-yx-fg-3">Nenhum público definido ainda.</span>
                  )}
                </div>

                <label className="flex items-center gap-2 rounded-lg border border-yx-line bg-yx-surface-2 p-3 text-xs text-yx-fg">
                  <input
                    type="checkbox"
                    checked={form.advantageAudience}
                    onChange={e => setField('advantageAudience')(e.target.checked)}
                  />
                  <span>Ativar <strong>Advantage+ Audience</strong> (expansão inteligente de público pela IA da Meta)</span>
                </label>
              </div>
            </BuilderCard>
          ) : null}

          {activeStep === 'creative' ? (
            <BuilderCard title="4. Criativos e Advantage+ Creative" description="Edite copy, mídia e CTA; visualize o resultado fiel no simulador multi-dispositivo ao lado.">
              <div className="space-y-4">
                <div className="grid gap-4 xl:grid-cols-2">
                  <EditableField
                    label="Título do anúncio (Headline)"
                    value={form.adHeadline}
                    placeholder="Ex.: Quanto o atendimento lento custa para você?"
                    onChange={setField('adHeadline')}
                    className="xl:col-span-2"
                  />
                  <EditableField
                    label="Texto principal do anúncio"
                    value={form.adText}
                    placeholder="Ex.: Receba um diagnóstico rápido com plano de ação."
                    onChange={setField('adText')}
                    className="xl:col-span-2"
                  />
                  <EditableField
                    label="Chamada para ação (botão CTA)"
                    value={form.adCta}
                    placeholder="Ex.: Saiba mais"
                    onChange={setField('adCta')}
                  />
                  <label className="block text-xs font-medium text-yx-fg-2">
                    Tipo de mídia
                    <select
                      value={form.mediaType}
                      onChange={e => setField('mediaType')(e.target.value as 'image' | 'video')}
                      className="mt-1 w-full rounded-lg border border-yx-line-strong bg-yx-surface px-3 py-2 text-sm text-yx-fg"
                    >
                      <option value="image">Imagem (/adimages)</option>
                      <option value="video">Vídeo (/advideos)</option>
                    </select>
                  </label>
                  <EditableField
                    label="URL pública da imagem ou vídeo do criativo"
                    value={form.mediaUrl}
                    placeholder="https://..."
                    onChange={setField('mediaUrl')}
                    className="xl:col-span-2"
                  />
                </div>

                <label className="flex items-center gap-2 rounded-lg border border-yx-blue/30 bg-yx-blue-soft/30 p-3 text-xs text-yx-fg">
                  <input
                    type="checkbox"
                    checked={form.advantagePlusCreative}
                    onChange={e => setField('advantagePlusCreative')(e.target.checked)}
                  />
                  <span>Ativar <strong>Advantage+ Creative</strong> (otimizações nativas de criativo via Marketing API v25)</span>
                </label>
              </div>
            </BuilderCard>
          ) : null}

          {activeStep === 'tracking' ? (
            <BuilderCard title="5. Rastreamento (Pixel, Destino e UTM)" description="Configure o Pixel/Dataset, o destino da conversão e os parâmetros UTM para atribuição no CRM.">
              <div className="space-y-4">
                <div className="grid gap-4 xl:grid-cols-2">
                  <label className="block text-xs font-medium text-yx-fg-2">
                    Destino da campanha
                    <select
                      value={form.destinationType}
                      onChange={e => setField('destinationType')(e.target.value as CampaignFormState['destinationType'])}
                      className="mt-1 w-full rounded-lg border border-yx-line-strong bg-yx-surface px-3 py-2 text-sm text-yx-fg"
                    >
                      <option value="landing_page">Landing Page / Site</option>
                      <option value="whatsapp">Click-to-WhatsApp</option>
                      <option value="lead_form">Formulário Instantâneo Meta</option>
                    </select>
                  </label>
                  <EditableField
                    label="ID do Meta Pixel / Dataset"
                    value={form.pixelId}
                    placeholder={selectedMetaAdConnection?.defaultPixelId || 'Ex.: 123456789012345'}
                    onChange={setField('pixelId')}
                  />
                  <EditableField
                    label="URL de destino (Landing Page)"
                    value={form.landingPageUrl}
                    placeholder="https://yux.com.br/diagnostico"
                    onChange={setField('landingPageUrl')}
                    className="xl:col-span-2"
                  />
                  <EditableField
                    label="UTM da campanha (utm_campaign)"
                    value={form.utmCampaign}
                    placeholder="Ex.: diagnostico_48h"
                    onChange={setField('utmCampaign')}
                    className="xl:col-span-2"
                  />
                </div>
              </div>
            </BuilderCard>
          ) : null}

          {activeStep === 'review' ? (
            <>
              <BuilderCard title="6. Revisão final e estrutura da campanha" bodyClassName="p-0">
                <ResponsiveTable<StructureItem>
                  caption="Estrutura da campanha"
                  rows={structure}
                  getRowKey={row => row.level}
                  columns={[
                    {
                      key: 'level',
                      header: 'Nível',
                      render: row => (
                        <span className="inline-flex items-center gap-2 font-semibold text-yx-fg">
                          <row.icon aria-hidden="true" className="h-4 w-4 text-yx-blue" />
                          {row.level}
                        </span>
                      ),
                    },
                    { key: 'name', header: 'Nome', render: row => <span className="font-medium text-yx-fg">{row.name}</span> },
                    { key: 'role', header: 'Papel', render: row => <span className="text-yx-fg-2">{row.role}</span> },
                    {
                      key: 'status',
                      header: 'Status',
                      render: row => <StatusChip variant={row.filled ? 'ok' : 'neutral'}>{row.filled ? 'Preenchido' : 'A preencher'}</StatusChip>,
                    },
                  ]}
                />
              </BuilderCard>

              <section className="grid gap-4 lg:grid-cols-2">
                <ConfigTile
                  icon={Gauge}
                  label="Orçamento"
                  value={dailyBudget > 0 ? `R$ ${form.dailyBudget.trim()}/dia` : 'Não definido'}
                  detail={totalBudget > 0 ? `Total R$ ${form.totalBudget.trim()}` : 'Sempre criada PAUSADA na Meta'}
                />
                <ConfigTile
                  icon={Link2}
                  label="Rastreamento"
                  value={form.utmCampaign.trim() || 'UTM automática'}
                  detail={form.pixelId ? `Pixel ${form.pixelId} · Advantage+ ${form.advantagePlusCreative ? 'ON' : 'OFF'}` : 'Sem Pixel selecionado'}
                />
              </section>
            </>
          ) : null}

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              disabled={stepIndex <= 0}
              onClick={() => goToRelativeStep(-1)}
              className={portalButtonClasses('ghost')}
            >
              <ArrowLeft className="h-4 w-4" /> Etapa anterior
            </button>
            {stepIndex < STEP_ORDER.length - 1 ? (
              <button
                type="button"
                onClick={() => goToRelativeStep(1)}
                className={portalButtonClasses('primary')}
              >
                Próxima etapa <ArrowRight className="h-4 w-4" />
              </button>
            ) : null}
          </div>
        </div>

        <aside className="space-y-4 self-start rounded-[10px] border border-yx-line bg-yx-surface-2 p-4">
          <div>
            <div className="flex items-center justify-between gap-3">
              <p className={eyebrowClasses}>Prontidão da campanha</p>
              <StatusChip variant="neutral">{readiness.score}%</StatusChip>
            </div>
            <div
              role="progressbar"
              aria-label="Prontidão da campanha"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={readiness.score}
              className="mt-3 h-2 rounded-full bg-yx-bar-track"
            >
              <div className="h-2 rounded-full bg-yx-blue" style={{ width: `${readiness.score}%` }} />
            </div>
          </div>

          <ul className="m-0 grid list-none gap-2 p-0">
            {readiness.items.map(item => (
              <li key={item.label} className="flex items-start gap-2 rounded-lg border border-yx-line bg-yx-surface px-3 py-2">
                {item.ok ? (
                  <CheckCircle2 aria-label="Em ordem" className="mt-0.5 h-4 w-4 shrink-0 text-yx-ok" />
                ) : (
                  <AlertCircle aria-label="Requer atenção" className="mt-0.5 h-4 w-4 shrink-0 text-yx-warn" />
                )}
                <div>
                  <p className="text-xs font-semibold text-yx-fg">{item.label}</p>
                  <p className="mt-0.5 text-xs leading-4 text-yx-fg-3">{item.detail}</p>
                </div>
              </li>
            ))}
          </ul>

          <SocialPostPreviewSimulator
            mode="ad"
            profileName={linkedPage?.name || selectedMetaAdConnection?.name || 'Página do anunciante'}
            profileHandle={linkedInstagram?.username || 'suaempresa'}
            profileAvatarUrl={linkedPage?.avatarUrl || linkedInstagram?.avatarUrl || null}
            format={form.mediaType === 'video' ? 'reels' : 'feed_image'}
            caption={form.adText.trim() || 'O texto principal do anúncio aparece aqui.'}
            mediaAssets={form.mediaUrl.trim() ? [{ url: form.mediaUrl.trim(), mediaType: form.mediaType }] : []}
            adHeadline={form.adHeadline.trim() || 'Título do anúncio'}
            adDescription={form.offer.trim() || 'Oferta comercial'}
            adCtaLabel={form.adCta.trim() || 'Saiba mais'}
            defaultSurface="ig_feed"
          />

          <section className={cn(cardClasses, 'p-4')}>
            <p className={eyebrowClasses}>Resumo financeiro</p>
            <p className="mt-2 text-xs leading-5 text-yx-fg-2">
              Toda campanha é enviada à Meta em status <strong>PAUSED</strong> e só inicia gasto após aprovação ou autorização de autonomia.
            </p>
            <div className="mt-3 grid grid-cols-1 gap-2 text-center">
              <MiniMetric label="Orçamento diário" value={dailyBudget > 0 ? `R$ ${form.dailyBudget.trim()}/dia` : 'Não definido'} />
            </div>
          </section>
        </aside>
      </div>
    </div>
  )
}

interface StructureItem {
  level: string
  icon: LucideIcon
  name: string
  role: string
  filled: boolean
}

const cardClasses =
  'min-w-0 rounded-[10px] border border-yx-line bg-yx-surface text-yx-fg shadow-[0_1px_2px_rgba(14,17,32,0.04),0_2px_8px_rgba(14,17,32,0.04)] dark:shadow-none'
const eyebrowClasses = 'font-mono text-[11px] font-medium uppercase tracking-[0.1em] text-yx-fg-3'

function BuilderCard({
  title,
  description,
  badge,
  bodyClassName,
  children,
}: {
  title: string
  description?: string
  badge?: ReactNode
  bodyClassName?: string
  children: ReactNode
}) {
  return (
    <section aria-label={title} className={cn(cardClasses, 'overflow-hidden')}>
      <div className="border-b border-yx-line px-5 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-display text-base font-semibold leading-[1.3] tracking-[-0.01em] text-yx-fg">{title}</h2>
          {badge}
        </div>
        {description ? <p className="mt-1 text-[13px] leading-snug text-yx-fg-3">{description}</p> : null}
      </div>
      <div className={cn('p-5', bodyClassName)}>{children}</div>
    </section>
  )
}

function StepStatus({ status }: { status: BuilderStatus }) {
  const label = status === 'complete' ? 'Completo' : status === 'editing' ? 'Em edição' : status === 'blocked' ? 'Bloqueado' : 'A fazer'
  const className =
    status === 'complete' ? 'text-yx-ok' : status === 'editing' ? 'text-yx-blue' : status === 'blocked' ? 'text-yx-warn' : 'text-yx-fg-3'

  return <span className={cn('whitespace-nowrap text-xs font-semibold', className)}>{label}</span>
}

function SectionLabel({ icon: Icon, label }: { icon: LucideIcon; label: string }) {
  return (
    <div className="flex items-center gap-2">
      <Icon aria-hidden="true" className="h-4 w-4 text-yx-blue" />
      <p className={eyebrowClasses}>{label}</p>
    </div>
  )
}

function EditableField({
  label,
  value,
  onChange,
  placeholder,
  inputMode,
  className,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  inputMode?: 'text' | 'decimal' | 'numeric'
  className?: string
}) {
  return (
    <label className={cn('block rounded-lg border border-yx-line-strong bg-yx-surface p-3.5 focus-within:border-yx-blue focus-within:ring-2 focus-within:ring-yx-blue/30', className)}>
      <span className={eyebrowClasses}>{label}</span>
      <input
        value={value}
        placeholder={placeholder}
        inputMode={inputMode}
        onChange={event => onChange(event.target.value)}
        className="mt-2 h-10 w-full border-0 bg-transparent p-0 text-sm font-semibold text-yx-fg outline-none placeholder:font-normal placeholder:text-yx-fg-3"
      />
    </label>
  )
}

function ConfigTile({ icon: Icon, label, value, detail }: { icon: LucideIcon; label: string; value: string; detail: string }) {
  return (
    <div className={cn(cardClasses, 'p-4')}>
      <Icon aria-hidden="true" className="h-4 w-4 text-yx-blue" />
      <p className={cn(eyebrowClasses, 'mt-3')}>{label}</p>
      <p className="mt-2 font-display text-lg font-bold text-yx-fg">{value}</p>
      <p className="mt-1 truncate text-xs text-yx-fg-3">{detail}</p>
    </div>
  )
}

function MiniMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-yx-line bg-yx-surface-2 px-2 py-3">
      <p className="text-xs font-bold text-yx-fg">{value}</p>
      <p className="mt-1 text-xs text-yx-fg-3">{label}</p>
    </div>
  )
}

function buildReadiness(form: CampaignFormState, audienceTags: string[], connection: AdProviderConnection | null) {
  const connected = connection?.status === 'connected'
  const items = [
    {
      label: 'Conta de anúncios',
      detail: connection
        ? `${connection.name}${connected ? '' : ' (requer atenção)'}`
        : 'Será verificada na publicação.',
      ok: connected,
    },
    { label: 'Nome e oferta', detail: form.name.trim() && form.offer.trim() ? 'Definidos.' : 'Informe o nome da campanha e a oferta.', ok: form.name.trim() !== '' && form.offer.trim() !== '' },
    { label: 'Público definido', detail: audienceTags.length > 0 ? `${audienceTags.length} ${audienceTags.length === 1 ? 'público informado' : 'públicos informados'}.` : 'Informe ao menos um público.', ok: audienceTags.length > 0 },
    { label: 'Orçamento', detail: toAmount(form.dailyBudget) > 0 ? 'Orçamento diário informado.' : 'Informe o orçamento diário.', ok: toAmount(form.dailyBudget) > 0 },
    { label: 'Anúncio', detail: form.adHeadline.trim() && form.adText.trim() ? 'Título e texto informados.' : 'Informe o título e o texto do anúncio.', ok: form.adHeadline.trim() !== '' && form.adText.trim() !== '' },
    { label: 'UTM configurada', detail: form.utmCampaign.trim() || 'Informe a UTM da campanha.', ok: form.utmCampaign.trim() !== '' },
    { label: 'Aprovação do cliente', detail: 'Necessária antes de publicar no provedor.', ok: false },
  ]
  const okCount = items.filter(item => item.ok).length
  return {
    items,
    score: Math.round((okCount / items.length) * 100),
    blockers: items.length - okCount,
  }
}

function splitList(value: string) {
  return value.split(',').map(item => item.trim()).filter(Boolean)
}

function toAmount(value: string) {
  const parsed = Number(value.trim().replace(',', '.'))
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
}

function objectiveLabel(objective: CampaignObjectiveOption) {
  return objectiveCards.find(card => card.key === objective)?.label || 'Leads'
}
