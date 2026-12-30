import { ShieldCheck } from 'lucide-react'
import { PortalPage } from '@/components/client-portal/PortalPage'
import { EmptyState, SkeletonCard } from '@/components/portal-ui'
import { MarketingAutonomyControlPanel } from '@/components/marketing-autonomy/MarketingAutonomyControlPanel'
import { usePlatformStore } from '@/stores/platformStore'

export function PortalMarketingAutonomyPage() {
  const activeContract = usePlatformStore(state => state.activeContract)
  const isPlatformLoading = usePlatformStore(state => state.isLoading)

  return (
    <PortalPage
      eyebrow="Marketing · Governança IA"
      title="Autonomia e Permissões dos Agentes IA"
      description="Defina exatamente o que os agentes de IA podem planejar, preparar como rascunho, enviar para aprovação ou executar automaticamente nas suas redes sociais e campanhas Meta Ads."
      related={[
        { label: 'Conexões da empresa', href: '/portal/empresa/integracoes' },
        { label: 'Calendário editorial', href: '/portal/marketing/calendario' },
        { label: 'Campanhas', href: '/portal/marketing/campanhas' },
        { label: 'Aprovações', href: '/portal/projetos/aprovacoes' },
      ]}
    >
      {isPlatformLoading ? (
        <SkeletonCard lines={6} />
      ) : !activeContract ? (
        <EmptyState
          icon={ShieldCheck}
          title="Nenhum contrato ativo"
          description="Selecione ou ative um contrato para configurar os níveis de autonomia dos agentes de IA."
        />
      ) : (
        <MarketingAutonomyControlPanel contractId={activeContract.id} />
      )}
    </PortalPage>
  )
}
