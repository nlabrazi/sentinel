import { asc, desc, inArray } from 'drizzle-orm'
import { getDb } from '#server/db'
import { cronJobs, jobExecutions, projects } from '#server/db/schema'
import { evaluateCronJobStatus, isProjectCronSyncStale } from '#server/services/cron-metrics'
import { isCronJobManualRunning } from '#server/services/cron-run'
import { sentinelScheduler } from '#server/services/scheduler'
import { getEnv } from '#server/utils/env'
import { serializeCronJob } from '#server/utils/project-serializer'
import type { CronHubJobDto, CronsHubResponse, InternalSchedulerTaskDto } from '#shared/types/api'
import { describeCronSchedule, resolveCronMetadata } from '#shared/utils/cron-schedule'

const STATUS_SEVERITY_ORDER: Record<CronHubJobDto['displayStatus'], number> = {
  failed: 0,
  overdue: 1,
  never_run: 2,
  unknown: 3,
  ok: 4,
}

export default defineEventHandler(async (): Promise<CronsHubResponse> => {
  const db = getDb()
  const now = new Date()

  const [projectRows, cronJobRows] = await Promise.all([
    db.select().from(projects).orderBy(asc(projects.name)),
    db.select().from(cronJobs).orderBy(asc(cronJobs.name)),
  ])

  const projectById = new Map(projectRows.map((row) => [row.id, row]))
  const cronJobIds = cronJobRows.map((job) => job.id)

  const executionRows =
    cronJobIds.length > 0
      ? await db
          .select()
          .from(jobExecutions)
          .where(inArray(jobExecutions.cronJobId, cronJobIds))
          .orderBy(desc(jobExecutions.executedAt))
          .limit(300)
      : []

  const executionsByJob = new Map<number, typeof executionRows>()
  for (const execution of executionRows) {
    const list = executionsByJob.get(execution.cronJobId) ?? []
    if (list.length < 10) {
      list.push(execution)
      executionsByJob.set(execution.cronJobId, list)
    }
  }

  const jobs: CronHubJobDto[] = []
  const countByProject = new Map<number, number>()

  for (const row of cronJobRows) {
    const owner = projectById.get(row.projectId)
    if (!owner) {
      continue
    }
    countByProject.set(owner.id, (countByProject.get(owner.id) ?? 0) + 1)

    const displayStatus = evaluateCronJobStatus(row, { at: now })
    const serialized = serializeCronJob(row, executionsByJob.get(row.id) ?? [], displayStatus, now)
    jobs.push({
      ...serialized,
      projectSlug: owner.slug,
      projectName: owner.name,
      projectKind: owner.kind,
      projectCronSyncedAt: owner.cronSyncedAt?.toISOString() ?? null,
      projectSyncStale: isProjectCronSyncStale(owner, { at: now }),
      canManualRun: Boolean(owner.hasRunCronScript),
      runningManual: isCronJobManualRunning(row.id),
    })
  }

  jobs.sort((a, b) => {
    const severityDiff =
      STATUS_SEVERITY_ORDER[a.displayStatus] - STATUS_SEVERITY_ORDER[b.displayStatus]
    if (severityDiff !== 0) {
      return severityDiff
    }
    if (a.nextRunAt && b.nextRunAt) {
      const nextDiff = new Date(a.nextRunAt).getTime() - new Date(b.nextRunAt).getTime()
      if (nextDiff !== 0) {
        return nextDiff
      }
    } else if (a.nextRunAt) {
      return -1
    } else if (b.nextRunAt) {
      return 1
    }
    return a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' })
  })

  const internalTasks: InternalSchedulerTaskDto[] = sentinelScheduler.getStatuses().map((task) => {
    const meta = resolveCronMetadata(task.name, { isInternal: true })
    return {
      ...task,
      description: meta.description,
      scheduleLabel: describeCronSchedule(task.schedule, now),
    }
  })

  const relevantProjects = projectRows
    .filter((row) => row.cronMonitoringEnabled || (countByProject.get(row.id) ?? 0) > 0)
    .map((row) => ({
      slug: row.slug,
      name: row.name,
      kind: row.kind,
      cronJobsCount: countByProject.get(row.id) ?? 0,
      cronSyncedAt: row.cronSyncedAt?.toISOString() ?? null,
      hasRunCronScript: Boolean(row.hasRunCronScript),
    }))

  const failedVpsJobs = jobs.filter((job) => job.displayStatus === 'failed').length
  const overdueVpsJobs = jobs.filter((job) => job.displayStatus === 'overdue').length
  const healthyVpsJobs = jobs.filter((job) => job.displayStatus === 'ok').length
  const alertVpsJobs = jobs.length - healthyVpsJobs

  const finishedExecutions = executionRows.filter(
    (exec) => exec.status === 'success' || exec.status === 'failed',
  )
  const successExecutions = finishedExecutions.filter((exec) => exec.status === 'success').length
  const overallSuccessRate =
    finishedExecutions.length > 0
      ? Math.round((successExecutions / finishedExecutions.length) * 100)
      : null

  type NextCandidate = NonNullable<CronsHubResponse['kpis']['nextScheduledJob']>
  const upcomingCandidates: NextCandidate[] = []

  for (const job of jobs) {
    if (job.nextRunAt) {
      upcomingCandidates.push({
        name: job.name,
        projectName: job.projectName,
        projectSlug: job.projectSlug,
        nextRunAt: job.nextRunAt,
        kind: 'vps',
      })
    }
  }
  for (const task of internalTasks) {
    if (task.nextRunAt) {
      upcomingCandidates.push({
        name: task.name,
        projectName: 'Sentinel',
        projectSlug: null,
        nextRunAt: task.nextRunAt,
        kind: 'internal',
      })
    }
  }

  upcomingCandidates.sort(
    (a, b) => new Date(a.nextRunAt).getTime() - new Date(b.nextRunAt).getTime(),
  )

  const grafanaBase = getEnv().grafana.baseUrl
  const grafanaAlertingUrl = grafanaBase ? `${grafanaBase.replace(/\/$/, '')}/alerting/list` : null

  return {
    jobs,
    internalTasks,
    projects: relevantProjects,
    kpis: {
      totalVpsJobs: jobs.length,
      healthyVpsJobs,
      alertVpsJobs,
      failedVpsJobs,
      overdueVpsJobs,
      totalInternalTasks: internalTasks.length,
      healthyInternalTasks: internalTasks.filter((task) => !task.lastError).length,
      overallSuccessRate,
      nextScheduledJob: upcomingCandidates[0] ?? null,
    },
    grafanaAlertingUrl,
  }
})
