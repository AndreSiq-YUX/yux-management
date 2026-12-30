import { useCallback, useEffect, useState } from 'react'
import { BarChart3, Bookmark, ExternalLink, Eye, RefreshCw, Share2, Users } from 'lucide-react'
import toast from 'react-hot-toast'
import { ErrorState, SkeletonCard, portalButtonClasses } from '@/components/portal-ui'
import {
  socialOrganicService,
  type SocialInsightsDashboardResponse,
} from '@/services/socialOrganicService'

const DAY_NAMES = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

export function SocialInsightsPanel({ contractId }: { contractId: string }) {
  const [days, setDays] = useState<7 | 30 | 90>(30)
  const [data, setData] = useState<SocialInsightsDashboardResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [syncing, setSyncing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setData(await socialOrganicService.getInsights(contractId, days))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível carregar as métricas orgânicas.')
    } finally {
      setLoading(false)
    }
  }, [contractId, days])

  useEffect(() => {
    void load()
  }, [load])

  const handleSync = async () => {
    setSyncing(true)
    try {
      const res = await socialOrganicService.syncInsights(contractId)
      toast.success(`Sincronizado: ${res.accountsSynced} contas e ${res.postsSynced} posts atualizados.`)
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao sincronizar insights da Meta.')
    } finally {
      setSyncing(false)
    }
  }

  if (loading) return <SkeletonCard lines={5} />
  if (error || !data) {
    return <ErrorState title="Erro ao carregar desempenho orgânico." description={error || 'Tente novamente.'} onRetry={() => void load()} />
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-yx-line bg-yx-surface-2 p-1">
          {([7, 30, 90] as const).map(window => (
            <button
              key={window}
              type="button"
              onClick={() => setDays(window)}
              className={`rounded-md px-3 py-1 text-xs font-medium ${
                days === window ? 'bg-yx-surface text-yx-fg shadow-sm' : 'text-yx-fg-2'
              }`}
            >
              Últimos {window}d
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={syncing || !data.publishingEnabled}
          onClick={() => void handleSync()}
          className={portalButtonClasses('ghost')}
        >
          <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
          {syncing ? 'Sincronizando...' : 'Sincronizar métricas v25'}
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <article className="rounded-lg border border-yx-line bg-yx-surface p-4">
          <div className="flex items-center gap-2 text-xs text-yx-fg-3"><Eye className="h-4 w-4" /> Visualizações (v25)</div>
          <p className="mt-1 font-display text-2xl font-semibold text-yx-fg">{data.kpis.views.toLocaleString('pt-BR')}</p>
          <p className="mt-0.5 text-xs text-yx-fg-2">Alcance: {data.kpis.reach.toLocaleString('pt-BR')}</p>
        </article>
        <article className="rounded-lg border border-yx-line bg-yx-surface p-4">
          <div className="flex items-center gap-2 text-xs text-yx-fg-3"><BarChart3 className="h-4 w-4" /> Engajamento médio</div>
          <p className="mt-1 font-display text-2xl font-semibold text-yx-fg">{data.kpis.avgEngagementRate}%</p>
          <p className="mt-0.5 text-xs text-yx-fg-2">{data.kpis.totalInteractions.toLocaleString('pt-BR')} interações</p>
        </article>
        <article className="rounded-lg border border-yx-line bg-yx-surface p-4">
          <div className="flex items-center gap-2 text-xs text-yx-fg-3"><Bookmark className="h-4 w-4" /> Salvamentos &amp; Envios</div>
          <p className="mt-1 font-display text-2xl font-semibold text-yx-fg">{data.kpis.saved.toLocaleString('pt-BR')}</p>
          <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-yx-fg-2"><Share2 className="h-3 w-3" /> {data.kpis.shares.toLocaleString('pt-BR')} compartilhamentos</p>
        </article>
        <article className="rounded-lg border border-yx-line bg-yx-surface p-4">
          <div className="flex items-center gap-2 text-xs text-yx-fg-3"><Users className="h-4 w-4" /> Seguidores</div>
          <p className="mt-1 font-display text-2xl font-semibold text-yx-fg">{data.kpis.followers.toLocaleString('pt-BR')}</p>
          <p className="mt-0.5 text-xs text-yx-fg-2">
            Saldo no período: {data.kpis.followsDelta >= 0 ? `+${data.kpis.followsDelta}` : data.kpis.followsDelta}
          </p>
        </article>
      </div>

      {data.topPosts.length > 0 ? (
        <section className="rounded-lg border border-yx-line bg-yx-surface p-4">
          <h3 className="font-display text-sm font-semibold text-yx-fg">Ranking de posts publicados</h3>
          <div className="mt-3 divide-y divide-yx-line text-xs">
            {data.topPosts.map(post => (
              <div key={post.externalPostId} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-yx-fg">{post.title}</p>
                  <p className="text-yx-fg-3">{post.provider} · {post.socialFormat}</p>
                </div>
                <div className="flex items-center gap-4 text-yx-fg-2">
                  <span>{post.views.toLocaleString('pt-BR')} views</span>
                  <span>{post.saved} salvos</span>
                  <span className="font-semibold text-yx-fg">{post.engagementRate}% eng.</span>
                  {post.publishedUrl ? (
                    <a href={post.publishedUrl} target="_blank" rel="noreferrer" className="text-yx-blue hover:underline">
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : (
        <p className="rounded-lg border border-yx-line bg-yx-surface p-4 text-xs text-yx-fg-2">
          Nenhuma métrica sincronizada ainda neste período. Conecte sua Página do Facebook ou Instagram Business e clique em Sincronizar métricas v25.
        </p>
      )}

      {data.bestSlots.length > 0 ? (
        <section className="rounded-lg border border-yx-line bg-yx-surface p-4">
          <h3 className="font-display text-sm font-semibold text-yx-fg">Melhores dias e horários da conta</h3>
          <p className="mt-1 text-xs text-yx-fg-3">
            Base estatística: {data.bestSlotsMeta?.totalMeasuredPosts ?? data.topPosts.length} posts medidos (mínimo de{' '}
            {data.bestSlotsMeta?.minPostsPerSlotRequired ?? 3} posts por faixa horária).
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {data.bestSlots.slice(0, 6).map(slot => (
              <span
                key={`${slot.dayOfWeek}-${slot.hourOfDay}`}
                className="rounded-full border border-yx-blue/30 bg-yx-blue-soft/40 px-3 py-1 text-xs font-medium text-yx-fg"
              >
                {DAY_NAMES[slot.dayOfWeek]} às {String(slot.hourOfDay).padStart(2, '0')}h · {slot.avgEngagementRate}% eng. ({slot.postCount} posts)
              </span>
            ))}
          </div>
        </section>
      ) : data.bestSlotsMeta ? (
        <section className="rounded-lg border border-yx-line bg-yx-surface p-4">
          <h3 className="font-display text-sm font-semibold text-yx-fg">Melhores dias e horários da conta</h3>
          <p className="mt-1 text-xs text-yx-fg-2">
            Amostra insuficiente para recomendar horários com confiança ({data.bestSlotsMeta.totalMeasuredPosts}/
            {data.bestSlotsMeta.minTotalPostsRequired} posts medidos no período; são necessários ao menos{' '}
            {data.bestSlotsMeta.minPostsPerSlotRequired} posts na mesma faixa horária).
          </p>
        </section>
      ) : null}
    </div>
  )
}
