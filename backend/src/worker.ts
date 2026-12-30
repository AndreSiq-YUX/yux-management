import { DEFAULT_QUEUE_NAME, QUEUE_NAMES, createBullMqJobId, createWorker, type JobQueueClass } from './jobs/queue.js'
import { createRoutedJobQueue } from './jobs/router.js'
import { acquireSchedulerLeadership, type SchedulerLeadership } from './jobs/scheduler-leadership.js'
import { randomUUID } from 'node:crypto'
import { recordWorkerHeartbeat } from './jobs/heartbeat.js'
import type { AppJobQueue } from './server.js'
import { createPool } from './db/client.js'
import { runWithDatabaseRequestContext } from './db/request-context.js'
import { loadEnv } from './config/env.js'
import { createJobProcessor } from './jobs/processor.js'
import { runCrmSequenceScheduler } from './modules/crm/scheduler.js'

const env = loadEnv()
const pool = createPool(env.DATABASE_URL)
const routedQueue = createRoutedJobQueue()
const maintenanceQueue: AppJobQueue = routedQueue
const processJob = createJobProcessor({ pool, env, maintenanceQueue })
const selectedQueueClasses = workerQueueClasses(env.YUX_WORKER_QUEUE_CLASS)
const workerInstanceId = randomUUID()
const workerStartedAt = new Date().toISOString()
const queueConcurrency: Record<JobQueueClass, number> = {
  interactive: env.YUX_INTERACTIVE_CONCURRENCY ?? 2,
  ingestion: env.YUX_INGESTION_CONCURRENCY ?? 1,
  external: env.YUX_EXTERNAL_CONCURRENCY ?? 2,
  maintenance: env.YUX_MAINTENANCE_CONCURRENCY ?? 1,
}
const workers = selectedQueueClasses.map(queueClass => createWorker(QUEUE_NAMES[queueClass], processJob, undefined, {
  concurrency: queueConcurrency[queueClass],
  lockDuration: 120_000,
  stalledInterval: 30_000,
}))
if (env.YUX_DRAIN_LEGACY_QUEUE === true) {
  workers.push(createWorker(DEFAULT_QUEUE_NAME, processJob, undefined, { concurrency: 1, lockDuration: 120_000, stalledInterval: 30_000 }))
}
let schedulerLeadership: SchedulerLeadership | null = null
let schedulerActive = false
if (env.YUX_SCHEDULER_ENABLED !== false) {
  schedulerLeadership = await acquireSchedulerLeadership(pool)
  schedulerActive = Boolean(schedulerLeadership)
  if (!schedulerActive) {
    console.log('[worker] scheduler lock held by another process; timers disabled here')
  }
}
const heartbeat = () => runWithDatabaseRequestContext(
  { role: 'yux_operator', organizationIds: [], serviceRole: 'worker' },
  () => recordWorkerHeartbeat(pool, {
    instanceId: workerInstanceId,
    queueClasses: selectedQueueClasses,
    startedAt: workerStartedAt,
    metadata: { schedulerActive, drainsLegacy: env.YUX_DRAIN_LEGACY_QUEUE === true },
  }),
)
await heartbeat()
const heartbeatTimer = setInterval(() => void heartbeat().catch(error => console.error('[worker] heartbeat failed', error)), 30_000)
const schedulerIntervalMs = Number(process.env.CRM_SEQUENCE_SCHEDULER_INTERVAL_MS || 60_000)
const maintenanceIntervalMs = Number(process.env.TRACE_RETENTION_PURGE_INTERVAL_MS || 24 * 60 * 60 * 1_000)
const domainEventDispatchIntervalMs = Number(process.env.DOMAIN_EVENT_DISPATCH_INTERVAL_MS || 5_000)
const actionWaitIntervalMs = Number(process.env.ACTION_ENGINE_WAIT_INTERVAL_MS || 60_000)
const actionMetricsIntervalMs = Number(process.env.ACTION_ENGINE_METRICS_INTERVAL_MS || 5 * 60_000)
const campaignOptimizationIntervalMs = Number(process.env.CAMPAIGN_OPTIMIZATION_INTERVAL_MS || 60 * 60_000)
const missionLearningIntervalMs = Number(process.env.MISSION_LEARNING_INTERVAL_MS || 60 * 60_000)

const scheduler = schedulerActive ? setInterval(() => {
  void runWithDatabaseRequestContext({ role: 'yux_operator', organizationIds: [], serviceRole: 'worker' }, () => runCrmSequenceScheduler(pool, { crmWebhookUrl: env.N8N_CRM_WEBHOOK_URL, crmWebhookSecret: env.N8N_WEBHOOK_SECRET })).catch((error) => {
    console.error('[worker] crm sequence scheduler failed', error)
  })
}, schedulerIntervalMs) : undefined

function scheduleTraceRetentionPurge() {
  const day = new Date().toISOString().slice(0, 10)
  return Promise.all([
    maintenanceQueue.add('maintenance.purgeExpiredTraces', { scheduledFor: day }, { jobId: createBullMqJobId('maintenance-purge-traces', day) }),
    maintenanceQueue.add('action-engine.enforceRetention', { scheduledFor: day }, { jobId: createBullMqJobId('action-engine-retention', day) }),
  ])
}

if (schedulerActive) void scheduleTraceRetentionPurge().catch((error) => console.error('[worker] trace retention scheduling failed', error))
const maintenanceScheduler = schedulerActive ? setInterval(() => {
  void scheduleTraceRetentionPurge().catch((error) => console.error('[worker] trace retention scheduling failed', error))
}, maintenanceIntervalMs) : undefined

function schedulePriorityRecalculation() {
  const window = Math.floor(Date.now()/60_000)
  return maintenanceQueue.add('crm.priorityRecalculate',{window},{jobId:createBullMqJobId('crm-priority-recalculate',window)})
}
const tickPriority = () => void schedulePriorityRecalculation().catch(error=>console.error('[worker] priority scheduling failed',error))
if (schedulerActive) tickPriority()
const priorityScheduler = schedulerActive ? setInterval(tickPriority,60_000) : undefined

const googleTokenRefreshIntervalMs = Number(process.env.GOOGLE_TOKEN_REFRESH_INTERVAL_MS || 30 * 60 * 1_000)

function scheduleGoogleTokenRefresh() {
  // One job per interval window keeps the schedule idempotent across restarts.
  const window = Math.floor(Date.now() / googleTokenRefreshIntervalMs)
  return maintenanceQueue.add('maintenance.refreshGoogleTokens', { window }, { jobId: createBullMqJobId('maintenance-google-token-refresh', window) })
}

if (schedulerActive) void scheduleGoogleTokenRefresh().catch((error) => console.error('[worker] google token refresh scheduling failed', error))
const googleTokenRefreshScheduler = schedulerActive ? setInterval(() => {
  void scheduleGoogleTokenRefresh().catch((error) => console.error('[worker] google token refresh scheduling failed', error))
}, googleTokenRefreshIntervalMs) : undefined

const metaTokenMonitorIntervalMs = Number(process.env.META_TOKEN_MONITOR_INTERVAL_MS || 6 * 60 * 60 * 1_000)

function scheduleMetaTokenMonitor() {
  const window = Math.floor(Date.now() / metaTokenMonitorIntervalMs)
  return maintenanceQueue.add('maintenance.monitorMetaTokens', { window }, { jobId: createBullMqJobId('maintenance-meta-token-monitor', window) })
}

if (schedulerActive) void scheduleMetaTokenMonitor().catch((error) => console.error('[worker] meta token monitor scheduling failed', error))
const metaTokenMonitorScheduler = schedulerActive ? setInterval(() => {
  void scheduleMetaTokenMonitor().catch((error) => console.error('[worker] meta token monitor scheduling failed', error))
}, metaTokenMonitorIntervalMs) : undefined

const socialDispatchIntervalMs = Number(process.env.SOCIAL_DISPATCH_INTERVAL_MS || 60_000)
const socialInsightsIntervalMs = Number(process.env.SOCIAL_INSIGHTS_SYNC_INTERVAL_MS || 6 * 60 * 60 * 1_000)

function scheduleSocialDispatch() {
  const window = Math.floor(Date.now() / socialDispatchIntervalMs)
  return maintenanceQueue.add('social.dispatchScheduled', { window }, { jobId: createBullMqJobId('social-dispatch', window) })
}

function scheduleSocialInsightsSync() {
  const window = Math.floor(Date.now() / socialInsightsIntervalMs)
  return maintenanceQueue.add('social.syncInsights', { window }, { jobId: createBullMqJobId('social-insights-sync', window) })
}

if (schedulerActive) void scheduleSocialDispatch().catch((error) => console.error('[worker] social dispatch scheduling failed', error))
const socialDispatchScheduler = schedulerActive ? setInterval(() => {
  void scheduleSocialDispatch().catch((error) => console.error('[worker] social dispatch scheduling failed', error))
}, socialDispatchIntervalMs) : undefined

if (schedulerActive) void scheduleSocialInsightsSync().catch((error) => console.error('[worker] social insights scheduling failed', error))
const socialInsightsScheduler = schedulerActive ? setInterval(() => {
  void scheduleSocialInsightsSync().catch((error) => console.error('[worker] social insights scheduling failed', error))
}, socialInsightsIntervalMs) : undefined

function scheduleDomainEventDispatch() {
  const window = Math.floor(Date.now() / domainEventDispatchIntervalMs)
  return maintenanceQueue.add('events.dispatchPending', { window, limit: 100 }, { jobId: createBullMqJobId('events-dispatch', window) })
}

if (schedulerActive) void scheduleDomainEventDispatch().catch((error) => console.error('[worker] domain event dispatch scheduling failed', error))
const domainEventDispatchScheduler = schedulerActive ? setInterval(() => {
  void scheduleDomainEventDispatch().catch((error) => console.error('[worker] domain event dispatch scheduling failed', error))
}, domainEventDispatchIntervalMs) : undefined

function scheduleRadarCaptureReconciliation(){
  const window=Math.floor(Date.now()/20_000)
  return maintenanceQueue.add('maintenance.reconcileRadarCaptures',{window},{jobId:createBullMqJobId('radar-capture-reconcile',window)})
}
if(schedulerActive)void scheduleRadarCaptureReconciliation().catch(error=>console.error('[worker] radar reconciliation scheduling failed',error))
const radarCaptureScheduler=schedulerActive?setInterval(()=>{
  void scheduleRadarCaptureReconciliation().catch(error=>console.error('[worker] radar reconciliation scheduling failed',error))
},20_000):undefined

function scheduleActionEngineMaintenance() {
  const waitWindow = Math.floor(Date.now() / actionWaitIntervalMs)
  const metricWindow = Math.floor(Date.now() / actionMetricsIntervalMs)
  const optimizationWindow = Math.floor(Date.now() / campaignOptimizationIntervalMs)
  const learningWindow = Math.floor(Date.now() / missionLearningIntervalMs)
  return Promise.all([
    maintenanceQueue.add('action-engine.expireWaits', { window: waitWindow, limit: 100 }, { jobId: createBullMqJobId('action-engine-expire-waits', waitWindow) }),
    maintenanceQueue.add('action-engine.reconcileRadarOperations', { window: waitWindow }, { jobId: createBullMqJobId('action-engine-radar-waits', waitWindow) }),
    maintenanceQueue.add('action-engine.collectMetrics', { window: metricWindow }, { jobId: createBullMqJobId('action-engine-collect-metrics', metricWindow) }),
    maintenanceQueue.add('action-engine.campaignOptimizationCheckpoint', { window: optimizationWindow }, { jobId: createBullMqJobId('action-engine-campaign-optimization', optimizationWindow) }),
    maintenanceQueue.add('action-engine.generateLearning', { window: learningWindow, limit: 50 }, { jobId: createBullMqJobId('action-engine-generate-learning', learningWindow) }),
    maintenanceQueue.add('action-engine.dispatchDecisionNotifications', { window: waitWindow, limit: 100 }, { jobId: createBullMqJobId('action-engine-decision-dispatch', waitWindow) }),
  ])
}

if (schedulerActive) void scheduleActionEngineMaintenance().catch((error) => console.error('[worker] action engine scheduling failed', error))
const actionEngineScheduler = schedulerActive ? setInterval(() => {
  void scheduleActionEngineMaintenance().catch((error) => console.error('[worker] action engine scheduling failed', error))
}, Math.min(actionWaitIntervalMs, actionMetricsIntervalMs)) : undefined

for (const worker of workers) {
  worker.on('completed', (job) => console.log(`[worker] completed ${job.name}#${job.id ?? 'unknown'}`))
  worker.on('failed', (job, error) => console.error(`[worker] failed ${job?.name ?? 'unknown'}#${job?.id ?? 'unknown'}`, error))
}

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  console.log(`[worker] received ${signal}, shutting down`)
  if (scheduler) clearInterval(scheduler)
  clearInterval(heartbeatTimer)
  if (maintenanceScheduler) clearInterval(maintenanceScheduler)
  if (priorityScheduler) clearInterval(priorityScheduler)
  if (googleTokenRefreshScheduler) clearInterval(googleTokenRefreshScheduler)
  if (metaTokenMonitorScheduler) clearInterval(metaTokenMonitorScheduler)
  if (socialDispatchScheduler) clearInterval(socialDispatchScheduler)
  if (socialInsightsScheduler) clearInterval(socialInsightsScheduler)
  if (domainEventDispatchScheduler) clearInterval(domainEventDispatchScheduler)
  if (radarCaptureScheduler) clearInterval(radarCaptureScheduler)
  if (actionEngineScheduler) clearInterval(actionEngineScheduler)
  await Promise.all(workers.map(worker => worker.close()))
  await schedulerLeadership?.release()
  await maintenanceQueue.close()
  await pool.end()
  process.exit(0)
}

process.on('SIGTERM', () => {
  void shutdown('SIGTERM')
})

process.on('SIGINT', () => {
  void shutdown('SIGINT')
})

function workerQueueClasses(value: string | undefined): JobQueueClass[] {
  const requested = (value || 'all').split(',').map(item => item.trim()).filter(Boolean)
  if (requested.includes('all')) return Object.keys(QUEUE_NAMES) as JobQueueClass[]
  const valid = requested.filter((item): item is JobQueueClass => Object.prototype.hasOwnProperty.call(QUEUE_NAMES, item))
  if (!valid.length || valid.length !== requested.length) throw new Error('YUX_WORKER_QUEUE_CLASS contains an unsupported queue class')
  return [...new Set(valid)]
}
