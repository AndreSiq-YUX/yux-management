import { useMemo, useState } from 'react'
import { Check, ExternalLink, Facebook, Instagram, Layers, Megaphone, ShieldCheck, X } from 'lucide-react'
import toast from 'react-hot-toast'
import { portalButtonClasses } from '@/components/portal-ui'
import {
  metaMarketingService,
  type MetaMarketingOAuthBundle,
  type MetaOAuthDiscoveryResult,
} from '@/services/metaMarketingService'

export interface MetaAssetConnectModalProps {
  open: boolean
  contractId: string
  returnPath?: string
  defaultBundle?: MetaMarketingOAuthBundle
  discovery?: MetaOAuthDiscoveryResult | null
  onClose: () => void
  onConnected?: () => void
  onRedirect?: (url: string) => void
}

const BUNDLE_OPTIONS: Array<{
  value: MetaMarketingOAuthBundle
  title: string
  description: string
  badge?: string
}> = [
  {
    value: 'full',
    title: 'Completo (Facebook, Instagram e Meta Ads)',
    description: 'Conecta páginas, perfis Instagram Business, contas de anúncio e pixels em uma única autorização.',
    badge: 'Recomendado',
  },
  {
    value: 'organic',
    title: 'Somente Redes Orgânicas (Facebook e Instagram)',
    description: 'Agendamento de posts, Reels, Carrosséis, Stories e leitura de métricas orgânicas.',
  },
  {
    value: 'ads',
    title: 'Somente Mídia Paga (Meta Ads)',
    description: 'Gestão de campanhas, conjuntos, criativos, pixels e estatísticas de anúncios.',
  },
]

export function MetaAssetConnectModal({
  open,
  contractId,
  returnPath = '/portal/empresa/integracoes',
  defaultBundle = 'full',
  discovery = null,
  onClose,
  onConnected,
  onRedirect,
}: MetaAssetConnectModalProps) {
  const [bundle, setBundle] = useState<MetaMarketingOAuthBundle>(defaultBundle)
  const [starting, setStarting] = useState(false)
  const [binding, setBinding] = useState(false)
  const [selectedAdAccountIds, setSelectedAdAccountIds] = useState<string[]>(() =>
    discovery?.adAccounts.map(item => item.externalId) ?? [],
  )
  const [selectedPageIds, setSelectedPageIds] = useState<string[]>(() =>
    discovery?.pages.map(item => item.externalId) ?? [],
  )
  const [selectedInstagramIds, setSelectedInstagramIds] = useState<string[]>(() =>
    discovery?.instagramAccounts.map(item => item.externalId) ?? [],
  )
  const [pixelByAccount, setPixelByAccount] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {}
    for (const account of discovery?.adAccounts ?? []) {
      if (account.pixels[0]?.id) initial[account.externalId] = account.pixels[0].id
    }
    return initial
  })
  const [pageByAccount, setPageByAccount] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {}
    const defaultPage = discovery?.pages[0]?.externalId
    if (defaultPage) {
      for (const account of discovery?.adAccounts ?? []) {
        initial[account.externalId] = defaultPage
      }
    }
    return initial
  })

  const totalSelected = useMemo(
    () => selectedAdAccountIds.length + selectedPageIds.length + selectedInstagramIds.length,
    [selectedAdAccountIds.length, selectedInstagramIds.length, selectedPageIds.length],
  )

  if (!open) return null

  const toggleItem = (list: string[], id: string, setter: (next: string[]) => void) => {
    setter(list.includes(id) ? list.filter(item => item !== id) : [...list, id])
  }

  const handleStartOAuth = async () => {
    setStarting(true)
    try {
      const response = await metaMarketingService.startOAuth({
        contractId,
        bundle,
        returnPath,
      })
      if (onRedirect) {
        onRedirect(response.authorizeUrl)
      } else {
        window.location.assign(response.authorizeUrl)
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Não foi possível iniciar a conexão com a Meta.'
      toast.error(message)
      setStarting(false)
    }
  }

  const handleBind = async () => {
    if (!discovery) return
    if (totalSelected === 0) {
      toast.error('Selecione ao menos um ativo (conta de anúncio, página ou perfil Instagram).')
      return
    }

    setBinding(true)
    try {
      const adAccounts = selectedAdAccountIds.map(externalAccountId => {
        const chosenPageId = pageByAccount[externalAccountId] || null
        const matchingIg = chosenPageId
          ? discovery.instagramAccounts.find(ig => ig.parentPageId === chosenPageId)?.externalId ?? null
          : discovery.instagramAccounts[0]?.externalId ?? null
        return {
          externalAccountId,
          defaultPageId: chosenPageId,
          defaultInstagramActorId: matchingIg,
          defaultPixelId: pixelByAccount[externalAccountId] || null,
        }
      })

      await metaMarketingService.bindAssets({
        contractId,
        sessionId: discovery.sessionId,
        adAccounts,
        facebookPageIds: selectedPageIds,
        instagramAccountIds: selectedInstagramIds,
      })
      toast.success('Ativos da Meta vinculados com sucesso.')
      onConnected?.()
      onClose()
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Erro ao salvar os ativos selecionados.'
      toast.error(message)
    } finally {
      setBinding(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="meta-connect-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-yx-line bg-yx-surface p-6 text-yx-fg shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-yx-line pb-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-yx-blue">
              Marketing &amp; Anúncios · Meta
            </p>
            <h2 id="meta-connect-modal-title" className="mt-1 font-display text-lg font-semibold">
              {discovery ? 'Selecione os ativos da Meta para vincular' : 'Conectar contas da Meta'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modal"
            className="rounded-lg p-1.5 text-yx-fg-3 hover:bg-yx-surface-2 hover:text-yx-fg"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {!discovery ? (
          <div className="mt-5 space-y-4">
            <p className="text-sm text-yx-fg-2">
              Escolha o que deseja conectar neste contrato. Esta autorização usa o aplicativo dedicado de
              <strong> Marketing &amp; Anúncios</strong> e não interfere nos seus canais de atendimento (WhatsApp/Inbox).
            </p>

            <div className="space-y-2.5">
              {BUNDLE_OPTIONS.map(option => {
                const active = bundle === option.value
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setBundle(option.value)}
                    className={`flex w-full items-start gap-3 rounded-lg border p-3.5 text-left transition ${
                      active
                        ? 'border-yx-blue bg-yx-blue-soft/40'
                        : 'border-yx-line bg-yx-surface hover:border-yx-fg-3'
                    }`}
                  >
                    <span
                      className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border ${
                        active ? 'border-yx-blue bg-yx-blue text-white' : 'border-yx-line'
                      }`}
                    >
                      {active ? <Check className="h-3.5 w-3.5" /> : null}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-yx-fg">{option.title}</span>
                        {option.badge ? (
                          <span className="rounded-full bg-yx-blue-soft px-2 py-0.5 text-[11px] font-medium text-yx-blue">
                            {option.badge}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-xs text-yx-fg-2">{option.description}</p>
                    </div>
                  </button>
                )
              })}
            </div>

            <div className="flex items-start gap-2.5 rounded-lg border border-yx-line bg-yx-surface-2/60 p-3 text-xs text-yx-fg-2">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-yx-blue" />
              <span>
                Os tokens ficam criptografados (AES-256-GCM) e isolados por organização. Você escolhe exatamente quais
                páginas, perfis e contas de anúncio deseja vincular após a autorização na Meta.
              </span>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button type="button" onClick={onClose} className={portalButtonClasses('ghost')}>
                Cancelar
              </button>
              <button
                type="button"
                disabled={starting}
                onClick={handleStartOAuth}
                className={portalButtonClasses('primary')}
              >
                {starting ? 'Redirecionando...' : 'Continuar com a Meta'}
                <ExternalLink aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            {discovery.adAccounts.length > 0 ? (
              <section className="space-y-2.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-yx-fg">
                  <Megaphone className="h-4 w-4 text-yx-blue" />
                  <span>Contas de Anúncio ({discovery.adAccounts.length})</span>
                </div>
                {discovery.adAccounts.map(account => {
                  const checked = selectedAdAccountIds.includes(account.externalId)
                  return (
                    <div key={account.externalId} className="rounded-lg border border-yx-line p-3.5">
                      <label className="flex cursor-pointer items-center gap-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleItem(selectedAdAccountIds, account.externalId, setSelectedAdAccountIds)}
                          className="h-4 w-4 rounded border-yx-line text-yx-blue"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-yx-fg">{account.name}</p>
                          <p className="text-xs text-yx-fg-3">
                            act_{account.externalId} · {account.currency}
                            {account.timeZone ? ` · ${account.timeZone}` : ''}
                          </p>
                        </div>
                      </label>

                      {checked ? (
                        <div className="mt-3 grid gap-2.5 border-t border-yx-line pt-3 sm:grid-cols-2">
                          {account.pixels.length > 0 ? (
                            <label className="block text-xs text-yx-fg-2">
                              Pixel padrão
                              <select
                                value={pixelByAccount[account.externalId] || ''}
                                onChange={event =>
                                  setPixelByAccount(prev => ({ ...prev, [account.externalId]: event.target.value }))
                                }
                                className="mt-1 w-full rounded-md border border-yx-line bg-yx-surface px-2.5 py-1.5 text-xs text-yx-fg"
                              >
                                <option value="">Nenhum pixel selecionado</option>
                                {account.pixels.map(pixel => (
                                  <option key={pixel.id} value={pixel.id}>
                                    {pixel.name} ({pixel.id})
                                  </option>
                                ))}
                              </select>
                            </label>
                          ) : null}

                          {discovery.pages.length > 0 ? (
                            <label className="block text-xs text-yx-fg-2">
                              Página padrão para anúncios
                              <select
                                value={pageByAccount[account.externalId] || ''}
                                onChange={event =>
                                  setPageByAccount(prev => ({ ...prev, [account.externalId]: event.target.value }))
                                }
                                className="mt-1 w-full rounded-md border border-yx-line bg-yx-surface px-2.5 py-1.5 text-xs text-yx-fg"
                              >
                                <option value="">Selecionar página</option>
                                {discovery.pages.map(page => (
                                  <option key={page.externalId} value={page.externalId}>
                                    {page.name}
                                  </option>
                                ))}
                              </select>
                            </label>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </section>
            ) : null}

            {discovery.pages.length > 0 ? (
              <section className="space-y-2.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-yx-fg">
                  <Facebook className="h-4 w-4 text-yx-blue" />
                  <span>Páginas do Facebook ({discovery.pages.length})</span>
                </div>
                {discovery.pages.map(page => (
                  <label
                    key={page.externalId}
                    className="flex cursor-pointer items-center gap-3 rounded-lg border border-yx-line p-3"
                  >
                    <input
                      type="checkbox"
                      checked={selectedPageIds.includes(page.externalId)}
                      onChange={() => toggleItem(selectedPageIds, page.externalId, setSelectedPageIds)}
                      className="h-4 w-4 rounded border-yx-line text-yx-blue"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-yx-fg">{page.name}</p>
                      <p className="text-xs text-yx-fg-3">
                        ID {page.externalId}
                        {page.category ? ` · ${page.category}` : ''}
                      </p>
                    </div>
                  </label>
                ))}
              </section>
            ) : null}

            {discovery.instagramAccounts.length > 0 ? (
              <section className="space-y-2.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-yx-fg">
                  <Instagram className="h-4 w-4 text-yx-blue" />
                  <span>Contas Instagram Business ({discovery.instagramAccounts.length})</span>
                </div>
                {discovery.instagramAccounts.map(ig => (
                  <label
                    key={ig.externalId}
                    className="flex cursor-pointer items-center gap-3 rounded-lg border border-yx-line p-3"
                  >
                    <input
                      type="checkbox"
                      checked={selectedInstagramIds.includes(ig.externalId)}
                      onChange={() => toggleItem(selectedInstagramIds, ig.externalId, setSelectedInstagramIds)}
                      className="h-4 w-4 rounded border-yx-line text-yx-blue"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-yx-fg">
                        {ig.username ? `@${ig.username}` : ig.name}
                      </p>
                      <p className="text-xs text-yx-fg-3">
                        {ig.name}
                        {ig.followersCount !== null ? ` · ${ig.followersCount.toLocaleString('pt-BR')} seguidores` : ''}
                      </p>
                    </div>
                  </label>
                ))}
              </section>
            ) : null}

            {discovery.adAccounts.length === 0 && discovery.pages.length === 0 && discovery.instagramAccounts.length === 0 ? (
              <div className="rounded-lg border border-yx-line bg-yx-surface-2 p-4 text-sm text-yx-fg-2">
                <div className="flex items-center gap-2 font-medium text-yx-fg">
                  <Layers className="h-4 w-4" />
                  <span>Nenhum ativo elegível encontrado nesta conta Meta</span>
                </div>
                <p className="mt-1 text-xs">
                  Verifique se o seu usuário tem permissão de administração na Página, no perfil Instagram Business e na
                  Conta de Anúncios desejada.
                </p>
              </div>
            ) : null}

            <div className="flex items-center justify-between gap-3 border-t border-yx-line pt-4">
              <p className="text-xs text-yx-fg-3">
                {totalSelected} {totalSelected === 1 ? 'ativo selecionado' : 'ativos selecionados'}
              </p>
              <div className="flex items-center gap-2">
                <button type="button" onClick={onClose} className={portalButtonClasses('ghost')}>
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={binding || totalSelected === 0}
                  onClick={handleBind}
                  className={portalButtonClasses('primary')}
                >
                  {binding ? 'Vinculando...' : 'Vincular selecionados'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
