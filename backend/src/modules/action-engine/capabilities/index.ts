import { CapabilityRegistry } from '../capability-registry.js'
import { radarCapabilities } from './radar.js'
import { crmLeadAssignOwner, crmLeadTimelineRead, crmPipelineSnapshot, crmRecoveryCandidatesSearch, crmTaskCreate } from './crm.js'
import { growthSegmentPreview } from './growth.js'
import { humanTaskCreate } from './human.js'
import { reportsRecoveredRevenueSnapshot } from './reports.js'
import { systemApprovalAwait, systemEvaluationCheckpoint, systemReadinessCheck, systemPreparationReadinessCheck, systemSignalWait } from './system.js'
import { crmSequenceEnroll, emailMessageQueue, omnichannelMessageDraft, whatsappTemplateQueue } from './communications.js'
import { automationFlowExecute } from './automation.js'
import { crmPipelineCreateDraft, crmPipelineInspect, crmPipelinePublish, crmPipelineSimulate } from './crm-funnel.js'
import {
  automationFlowCreateDraft, automationFlowPublish, automationFlowSimulate,
  crmSequenceCreateDraft, crmSequencePublish, crmSequenceSimulate,
  emailTemplateCreateDraft, emailTemplatePublish, emailTemplatesInspect,
} from './email-nurture.js'
import { campaignCreateDraft, campaignCreativeAttachDraft, campaignMetricsSnapshot, campaignProviderActivate, campaignProviderCreatePaused, campaignProviderPause, campaignStateInspect, marketingCreativeGenerateDraft } from './campaigns.js'
import { campaignAcquisitionAttachDraft, campaignTrackingValidate, landingPageCreateDraft, leadFormConfigureDraft } from './acquisition.js'
import {
  campaignBudgetDecreaseBounded, campaignBudgetIncrease, campaignOptimizationEvaluate,
  marketingCreativeOptimizationDraft,
} from './campaign-optimization.js'
import { campaignExtendedCapabilities } from './campaigns-extended.js'
import { socialOrganicCapabilities } from './social.js'

export function createActionEngineCapabilityRegistry(): CapabilityRegistry {
  const registry=new CapabilityRegistry()
    .register(systemReadinessCheck)
    .register(systemPreparationReadinessCheck)
    .register(systemApprovalAwait)
    .register(systemSignalWait)
    .register(systemEvaluationCheckpoint)
    .register(crmPipelineSnapshot)
    .register(crmPipelineInspect)
    .register(crmPipelineSimulate)
    .register(crmPipelineCreateDraft)
    .register(crmPipelinePublish)
    .register(emailTemplatesInspect)
    .register(emailTemplateCreateDraft)
    .register(emailTemplatePublish)
    .register(crmSequenceCreateDraft)
    .register(crmSequenceSimulate)
    .register(crmSequencePublish)
    .register(automationFlowCreateDraft)
    .register(automationFlowSimulate)
    .register(automationFlowPublish)
    .register(campaignStateInspect)
    .register(campaignCreateDraft)
    .register(marketingCreativeGenerateDraft)
    .register(campaignCreativeAttachDraft)
    .register(landingPageCreateDraft)
    .register(leadFormConfigureDraft)
    .register(campaignAcquisitionAttachDraft)
    .register(campaignTrackingValidate)
    .register(campaignProviderCreatePaused)
    .register(campaignProviderActivate)
    .register(campaignProviderPause)
    .register(campaignMetricsSnapshot)
    .register(campaignOptimizationEvaluate)
    .register(campaignBudgetDecreaseBounded)
    .register(campaignBudgetIncrease)
    .register(marketingCreativeOptimizationDraft)
    .register(crmRecoveryCandidatesSearch)
    .register(crmLeadTimelineRead)
    .register(growthSegmentPreview)
    .register(humanTaskCreate)
    .register(crmTaskCreate)
    .register(crmLeadAssignOwner)
    .register(reportsRecoveredRevenueSnapshot)
    .register(omnichannelMessageDraft)
    .register(crmSequenceEnroll)
    .register(emailMessageQueue)
    .register(whatsappTemplateQueue)
    .register(automationFlowExecute)
  for(const capability of radarCapabilities)registry.register(capability)
  for(const capability of campaignExtendedCapabilities)registry.register(capability)
  for(const capability of socialOrganicCapabilities)registry.register(capability)
  return registry
}
