import { eq } from 'drizzle-orm'
import { getDb } from '#server/db'
import { cronJobs, projects } from '#server/db/schema'
import { CronJobAlreadyRunningError, runVpsCronJob } from '#server/services/cron-run'
import type { CronManualRunResponse } from '#shared/types/api'

export default defineEventHandler(async (event): Promise<CronManualRunResponse> => {
  const rawId = getRouterParam(event, 'id')
  const jobId = rawId ? Number.parseInt(rawId, 10) : Number.NaN
  if (!Number.isInteger(jobId) || jobId <= 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request',
      message: 'Identifiant de tâche cron invalide.',
    })
  }

  const db = getDb()
  const rows = await db
    .select({
      job: cronJobs,
      project: projects,
    })
    .from(cronJobs)
    .innerJoin(projects, eq(cronJobs.projectId, projects.id))
    .where(eq(cronJobs.id, jobId))
    .limit(1)

  const match = rows[0]
  if (!match) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Not Found',
      message: `Tâche cron #${jobId} introuvable.`,
    })
  }

  if (!match.project.hasRunCronScript) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request',
      message: `Exécution manuelle non configurée pour ${match.project.slug} : ajoutez ${match.project.vpsPath}/run-cron.sh sur le VPS puis lancez un Scan VPS.`,
    })
  }

  try {
    return await runVpsCronJob({
      db,
      project: match.project,
      job: match.job,
    })
  } catch (error) {
    if (error instanceof CronJobAlreadyRunningError) {
      throw createError({
        statusCode: 409,
        statusMessage: 'Conflict',
        message: error.message,
      })
    }
    throw createError({
      statusCode: 500,
      statusMessage: 'Internal Server Error',
      message: error instanceof Error ? error.message : 'Erreur SSH lors du lancement du cron.',
    })
  }
})
