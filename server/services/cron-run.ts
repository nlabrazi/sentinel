import type { SentinelDb } from '#server/db'
import type { CronJobRow, ProjectRow } from '#server/db/schema'
import { MAX_CRON_LOG_BYTES, syncProjectCronStatus } from '#server/services/cron-sync'
import { truncateLog } from '#server/services/deploy'
import {
  defaultSshExecutor,
  type SshExecutor,
  shellEscape,
  wrapBashCommand,
} from '#server/services/ssh'
import { getEnv } from '#server/utils/env'
import { isSafeVpsPath } from '#shared/schemas/project'
import type { CronManualRunResponse } from '#shared/types/api'

const SAFE_CRON_JOB_NAME_PATTERN = /^[A-Za-z0-9._-]+$/
const SAFE_UNIX_USER_PATTERN = /^[a-z_][a-z0-9_-]*$/
export const CRON_MANUAL_RUN_TIMEOUT_SECONDS = 180

const activeCronJobIds = new Set<number>()

export class CronJobAlreadyRunningError extends Error {
  constructor(jobName: string) {
    super(`La tâche '${jobName}' est déjà en cours d'exécution manuelle.`)
    this.name = 'CronJobAlreadyRunningError'
  }
}

export function isCronJobManualRunning(cronJobId: number): boolean {
  return activeCronJobIds.has(cronJobId)
}

export function isSafeCronJobName(jobName: string): boolean {
  const trimmed = jobName.trim()
  return trimmed.length > 0 && trimmed.length <= 128 && SAFE_CRON_JOB_NAME_PATTERN.test(trimmed)
}

export function buildManualCronRunCommand(
  vpsPath: string,
  jobName: string,
  appsRoot = getEnv().vps.appsRoot,
  deployAsUser = getEnv().vps.deployAsUser,
): string {
  if (!isSafeVpsPath(vpsPath, appsRoot)) {
    throw new Error(`Unsafe VPS path rejected: ${vpsPath}`)
  }
  const cleanName = jobName.trim()
  if (!isSafeCronJobName(cleanName)) {
    throw new Error(`Unsafe cron job name rejected: ${jobName}`)
  }

  const targetUser = (deployAsUser ?? '').trim()
  let invocation: string
  if (targetUser) {
    if (!SAFE_UNIX_USER_PATTERN.test(targetUser)) {
      throw new Error(`Invalid SSH_DEPLOY_AS_USER value: ${targetUser}`)
    }
    const scriptPath = `${vpsPath}/run-cron.sh`
    invocation = `sudo -n -H -u ${shellEscape(targetUser)} ${shellEscape(scriptPath)} ${shellEscape(cleanName)}`
  } else {
    invocation = `./run-cron.sh ${shellEscape(cleanName)}`
  }

  return wrapBashCommand(`cd ${shellEscape(vpsPath)} && ${invocation}`)
}

export async function runVpsCronJob(params: {
  db: SentinelDb
  project: ProjectRow
  job: CronJobRow
  ssh?: SshExecutor
  appsRoot?: string
  deployAsUser?: string
  timeoutSeconds?: number
}): Promise<CronManualRunResponse> {
  const { db, project, job } = params
  const ssh = params.ssh ?? defaultSshExecutor

  if (!project.hasRunCronScript) {
    throw new Error(
      `Exécution manuelle indisponible pour ${project.slug} : contrat exécutable ${project.vpsPath}/run-cron.sh absent sur le VPS.`,
    )
  }

  if (activeCronJobIds.has(job.id)) {
    throw new CronJobAlreadyRunningError(job.name)
  }

  activeCronJobIds.add(job.id)
  const startedAt = Date.now()

  try {
    const command = buildManualCronRunCommand(
      project.vpsPath,
      job.name,
      params.appsRoot,
      params.deployAsUser,
    )
    const result = await ssh.execute(command, {
      timeoutSeconds: params.timeoutSeconds ?? CRON_MANUAL_RUN_TIMEOUT_SECONDS,
    })

    const durationSeconds = Math.max(0, Math.round((Date.now() - startedAt) / 1000))
    const combinedOutput = truncateLog(
      [result.stdout.trimEnd(), result.stderr.trimEnd()].filter(Boolean).join('\n'),
      MAX_CRON_LOG_BYTES,
    )

    let synced = false
    try {
      const syncResult = await syncProjectCronStatus(db, project, ssh)
      synced = syncResult.synced
    } catch {
      synced = false
    }

    return {
      success: result.exitCode === 0,
      jobId: job.id,
      jobName: job.name,
      projectSlug: project.slug,
      exitCode: result.exitCode,
      durationSeconds,
      output: combinedOutput,
      synced,
    }
  } finally {
    activeCronJobIds.delete(job.id)
  }
}
