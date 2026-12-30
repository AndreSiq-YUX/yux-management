import { useCallback, useEffect, useState } from 'react'
import { Facebook, Instagram, Megaphone, PlugZap, RefreshCw, Unplug } from 'lucide-react'
import toast from 'react-hot-toast'
import { StatusChip, portalButtonClasses, type StatusChipVariant } from '@/components/portal-ui'
import { formatRelativeTime, statusLabel } from '@/lib/client-portal/portalDisplay'
import {
  META_MARKETING_DISCOVERY_STORAGE_KEY,
  metaMarketingService,
  type MetaMarketingAdConnection,
  type MetaMarketingOAuthBundle,
  type MetaMarketingPublicConfig,
  type MetaMarketingPublishingConnection,
  type MetaOAuthDiscoveryResult,
} from '@/services/metaMarketingService'
import { MetaAssetConnectModal } from './MetaAssetConnectModal'

const STATUS_VARIANTS: Record<string, StatusChipVariant> = {
  connected: 'ok',
  stale: 'warn',
  needs_reauth: 'warn',
  needs_setup: 'warn',
  failed: 'crit',
  disabled: 'neutral',
}

function readStagedDiscovery(): MetaOAuthDiscoveryResult | null {
  try {
    const raw = sessionStorage.getItem(META_MARKETING_DISCOVERY_STORAGE_KEY)
    if (!raw) return null
    return JSON.parse(raw) as MetaOAuthDiscoveryResult
  } catch {
    return null
  }
}

export interface MetaMarketingConnectionsPanelProps {
  contractId: string
  returnPath?: string
  onChanged?: () => void
}

export function MetaMarketingConnectionsPanel({
  contractId,
  returnPath = '/portal/empresa/integracoes',
  onChanged,
}: MetaMarketingConnectionsPanelProps) {
  const [config, setConfig] = useState<MetaMarketingPublicConfig | null>(null)
  const [adConnections, setAdConnections] = useState<MetaMarketingAdConnection[]>([])
  const [publishingConnections, setPublishingConnections] = useState<MetaMarketingPublishingConnection[]>([])
  const [loading, setLoading] = useState(true)
  const [modalOpen, setModalOpen] = useState(false)
  const [discovery, setDiscovery] = useState<MetaOAuthDiscoveryResult | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [cfg, conns] = await Promise.all([
        metaMarketingService.getConfig(),
        metaMarketingService.listConnections(contractId),
      ])
      setConfig(cfg)
      setAdConnections(conns.adConnections)
      setPublishingConnections(conns.publishingConnections)
    } catch {
      setConfig(null)
    } finally {
      setLoading(false)
    }
  }, [contractId])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    const staged = readStagedDiscovery()
    if (staged) {
      sessionStorage.removeItem(META_MARKETING_DISCOVERY_STORAGE_KEY)
      setDiscovery(staged)
      setModalOpen(true)
    }
  }, [])

  const handleHealth = async (kind: 'ads' | 'publishing', connectionId: string) => {
    setBusyId(connectionId)
    try {
      const result = await metaMarketingService.checkHealth(kind, connectionId)
      if (result.isValid) {
        toast.success(
          result.daysRemaining !== null
            ? `Conexão válida (${result.daysRemaining} dias restantes no token).`
            : 'Conexão válida e sem expiração automática.',
        )
      } else {
        toast.error('Token inválido ou expirado. Clique em Conectar para reautorizar.')
      }
      await load()
      onChanged?.()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Erro ao verificar a conexão.')
    } finally {
      setBusyId(null)
    }
  }

  const handleDisconnect = async (kind: 'ads' | 'publishing', connectionId: string) => {
    setBusyId(connectionId)
    try {
      await metaMarketingService.disconnect(kind, connectionId)
      toast.success('Conexão desvinculada. Seu histórico de campanhas e posts foi mantido.')
      await load()
      onChanged?.()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Erro ao desvincular a conexão.')
    } finally {
      setBusyId(null)
    }
  }

  const canConnect = Boolean(config?.enabled && config?.configured)

  return (
    <section className="space-y-3 rounded-[10px] border border-yx-line bg-yx-surface p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-yx-blue">
            Marketing &amp; Anúncios — Meta
          </p>
          <h2 className="mt-0.5 font-display text-base font-semibold text-yx-fg">
            Facebook, Instagram Business e Meta Ads
          </h2>
          <p className="mt-1 text-xs text-yx-fg-2">
            Gerenciado pelo app dedicado de Marketing &amp; Anúncios (separado dos Canais de Atendimento WhatsApp/Inbox).
          </p>
        </div>

        <button
          type="button"
          disabled={!canConnect}
          onClick={() => {
            setDiscovery(null)
            setModalOpen(true)
          }}
          className={portalButtonClasses('primary', 'shrink-0')}
        >
          <PlugZap aria-hidden="true" className="h-4 w-4" />
          Conectar Meta (FB, IG e Ads)
        </button>
      </div>

      {!loading && config && !canConnect ? (
        <p className="rounded-lg border border-yx-line bg-yx-surface-2/60 px-3 py-2 text-xs text-yx-fg-2">
          {!config.enabled
            ? 'A integração Meta Marketing & Social está aguardando ativação da feature flag neste ambiente.'
            : 'Configure META_MARKETING_APP_ID, META_MARKETING_APP_SECRET e META_MARKETING_ADS_REDIRECT_URI para habilitar a conexão.'}
        </p>
      ) : null}

      {adConnections.length > 0 || publishingConnections.length > 0 ? (
        <div className="space-y-2.5 pt-1">
          {adConnections.map(conn => (
            <article
              key={conn.id}
              className="flex flex-col gap-3 rounded-lg border border-yx-line bg-yx-surface-2/40 p-3.5 sm:flex-row sm:items-center"
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-yx-blue-soft text-yx-blue">
                <Megaphone className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-yx-fg">{conn.name}</h3>
                  <StatusChip variant={STATUS_VARIANTS[conn.status] ?? 'neutral'}>
                    {statusLabel(conn.status)}
                  </StatusChip>
                </div>
                <p className="mt-0.5 text-xs text-yx-fg-3">
                  Meta Ads · {conn.externalAccountId ? `act_${conn.externalAccountId}` : 'Conta vinculada'}
                  {conn.defaultPixelId ? ` · Pixel ${conn.defaultPixelId}` : ''}
                  {conn.tokenKind === 'system_user'
                    ? ' · System User (sem expiração)'
                    : conn.tokenExpiresAt
                      ? ` · Token expira ${formatRelativeTime(conn.tokenExpiresAt)}`
                      : ''}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  disabled={busyId === conn.id}
                  onClick={() => handleHealth('ads', conn.id)}
                  className={portalButtonClasses('ghost')}
                >
                  <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
                  Verificar
                </button>
                <button
                  type="button"
                  disabled={busyId === conn.id}
                  onClick={() => handleDisconnect('ads', conn.id)}
                  className={portalButtonClasses('ghost')}
                >
                  <Unplug aria-hidden="true" className="h-3.5 w-3.5" />
                  Desvincular
                </button>
              </div>
            </article>
          ))}

          {publishingConnections.map(conn => (
            <article
              key={conn.id}
              className="flex flex-col gap-3 rounded-lg border border-yx-line bg-yx-surface-2/40 p-3.5 sm:flex-row sm:items-center"
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-yx-blue-soft text-yx-blue">
                {conn.provider === 'meta_instagram' ? <Instagram className="h-4 w-4" /> : <Facebook className="h-4 w-4" />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-yx-fg">{conn.name}</h3>
                  <StatusChip variant={STATUS_VARIANTS[conn.status] ?? 'neutral'}>
                    {statusLabel(conn.status)}
                  </StatusChip>
                </div>
                <p className="mt-0.5 text-xs text-yx-fg-3">
                  {conn.provider === 'meta_instagram' ? 'Instagram Business' : 'Página Facebook'}
                  {conn.externalAssetId ? ` · ID ${conn.externalAssetId}` : ''}
                  {conn.lastHealthCheckAt ? ` · Verificado ${formatRelativeTime(conn.lastHealthCheckAt)}` : ''}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  disabled={busyId === conn.id}
                  onClick={() => handleHealth('publishing', conn.id)}
                  className={portalButtonClasses('ghost')}
                >
                  <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
                  Verificar
                </button>
                <button
                  type="button"
                  disabled={busyId === conn.id}
                  onClick={() => handleDisconnect('publishing', conn.id)}
                  className={portalButtonClasses('ghost')}
                >
                  <Unplug aria-hidden="true" className="h-3.5 w-3.5" />
                  Desvincular
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : null}

      <MetaAssetConnectModal
        open={modalOpen}
        contractId={contractId}
        returnPath={returnPath}
        discovery={discovery}
        onClose={() => {
          setModalOpen(false)
          setDiscovery(null)
        }}
        onConnected={() => {
          void load()
          onChanged?.()
        }}
      />
    </section>
  )
}

export function MetaMarketingConnectBanner({
  contractId,
  bundle,
  returnPath,
  title,
  description,
  onConnected,
}: {
  contractId: string
  bundle: MetaMarketingOAuthBundle
  returnPath: string
  title: string
  description: string
  onConnected?: () => void
}) {
  const [visible, setVisible] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [discovery, setDiscovery] = useState<MetaOAuthDiscoveryResult | null>(null)

  useEffect(() => {
    let active = true
    void Promise.all([
      metaMarketingService.getConfig(),
      metaMarketingService.listConnections(contractId),
    ])
      .then(([cfg, conns]) => {
        if (!active) return
        if (!cfg.enabled || !cfg.configured) {
          setVisible(false)
          return
        }
        const hasAds = conns.adConnections.some(item => item.status === 'connected')
        const hasOrganic = conns.publishingConnections.some(item => item.status === 'connected')
        setVisible(bundle === 'ads' ? !hasAds : bundle === 'organic' ? !hasOrganic : !hasAds || !hasOrganic)
      })
      .catch(() => {
        if (active) setVisible(false)
      })
    return () => {
      active = false
    }
  }, [bundle, contractId])

  useEffect(() => {
    const staged = readStagedDiscovery()
    if (staged) {
      sessionStorage.removeItem(META_MARKETING_DISCOVERY_STORAGE_KEY)
      setDiscovery(staged)
      setModalOpen(true)
    }
  }, [])

  if (!visible && !modalOpen) return null

  return (
    <>
      {visible ? (
        <div className="flex flex-col gap-3 rounded-[10px] border border-yx-blue/30 bg-yx-blue-soft/35 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-yx-fg">{title}</p>
            <p className="mt-0.5 text-xs text-yx-fg-2">{description}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              setDiscovery(null)
              setModalOpen(true)
            }}
            className={portalButtonClasses('primary', 'shrink-0')}
          >
            <PlugZap aria-hidden="true" className="h-4 w-4" />
            Conectar agora
          </button>
        </div>
      ) : null}

      <MetaAssetConnectModal
        open={modalOpen}
        contractId={contractId}
        defaultBundle={bundle}
        returnPath={returnPath}
        discovery={discovery}
        onClose={() => {
          setModalOpen(false)
          setDiscovery(null)
        }}
        onConnected={() => {
          setVisible(false)
          onConnected?.()
        }}
      />
    </>
  )
}
