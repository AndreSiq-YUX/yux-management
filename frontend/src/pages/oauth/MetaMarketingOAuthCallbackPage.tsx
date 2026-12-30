import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { AlertTriangle, Loader2 } from 'lucide-react'
import { portalButtonClasses } from '@/components/portal-ui'
import {
  META_MARKETING_DISCOVERY_STORAGE_KEY,
  metaMarketingService,
} from '@/services/metaMarketingService'

export function MetaMarketingOAuthCallbackPage() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const oauthError = searchParams.get('error_description') || searchParams.get('error')
    if (oauthError) {
      setError(`A autorização na Meta não foi concluída: ${oauthError}`)
      return
    }

    const code = searchParams.get('code')
    const state = searchParams.get('state')
    if (!code || !state) {
      setError('Parâmetros OAuth ausentes no retorno da Meta.')
      return
    }

    let cancelled = false
    void metaMarketingService
      .completeOAuth({ code, state })
      .then(result => {
        if (cancelled) return
        sessionStorage.setItem(META_MARKETING_DISCOVERY_STORAGE_KEY, JSON.stringify(result))
        const target = result.returnPath && result.returnPath.startsWith('/')
          ? result.returnPath
          : '/portal/empresa/integracoes'
        navigate(target, { replace: true })
      })
      .catch(err => {
        if (cancelled) return
        setError(err instanceof Error ? err.message : 'Falha ao validar a autorização da Meta.')
      })

    return () => {
      cancelled = true
    }
  }, [navigate, searchParams])

  return (
    <main className="grid min-h-[60vh] place-items-center p-6">
      <div className="w-full max-w-md rounded-xl border border-yx-line bg-yx-surface p-6 text-center text-yx-fg shadow-sm">
        {error ? (
          <>
            <AlertTriangle className="mx-auto h-8 w-8 text-amber-500" />
            <h1 className="mt-3 font-display text-base font-semibold">Não foi possível conectar com a Meta</h1>
            <p className="mt-2 text-sm text-yx-fg-2">{error}</p>
            <button
              type="button"
              onClick={() => navigate('/portal/empresa/integracoes', { replace: true })}
              className={portalButtonClasses('primary', 'mt-5')}
            >
              Voltar para Conexões
            </button>
          </>
        ) : (
          <>
            <Loader2 className="mx-auto h-8 w-8 animate-spin text-yx-blue" />
            <h1 className="mt-3 font-display text-base font-semibold">Carregando seus ativos da Meta...</h1>
            <p className="mt-2 text-sm text-yx-fg-2">
              Estamos validando a autorização e listando suas páginas, contas Instagram Business e contas de anúncio.
            </p>
          </>
        )}
      </div>
    </main>
  )
}
