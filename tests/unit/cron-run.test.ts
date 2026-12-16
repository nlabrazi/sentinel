import { describe, expect, it, vi } from 'vitest'
import type { SentinelDb } from '#server/db'
import type { CronJobRow, ProjectRow } from '#server/db/schema'
import {
  buildManualCronRunCommand,
  CronJobAlreadyRunningError,
  isCronJobManualRunning,
  isSafeCronJobName,
  runVpsCronJob,
} from '#server/services/cron-run'
import type { SshExecutor } from '#server/services/ssh'

function makeProject(overrides: Partial<ProjectRow> = {}): ProjectRow {
  const now = new Date('2026-12-16T10:00:00Z')
  return {
    id: 5,
    slug: 'monitoring',
    name: 'Monitoring',
    kind: 'service',
    vpsPath: '/srv/apps/monitoring',
    repoUrl: null,
    productionBranch: 'master',
    stagingBranch: null,
    productionUrl: null,
    grafanaAppValue: null,
    umamiWebsiteId: null,
    hasDeployScript: false,
    hasStatusScript: true,
    hasRunCronScript: true,
    cronMonitoringEnabled: true,
    maintenanceMode: false,
    lastCommitDeployed: null,
    latestCommitAvailable: null,
    commitsBehind: 0,
    productionCiStatus: 'unknown',
    productionCiUrl: null,
    stagingCommitsAhead: 0,
    stagingCommitsBehind: 0,
    umamiVisitors24h: 0,
    umamiPageviews24h: 0,
    umamiBounceRate: 0,
    umamiSyncError: null,
    umamiSyncedAt: null,
    screenshotUpdatedAt: null,
    vpsSyncedAt: now,
    githubSyncedAt: null,
    cronSyncedAt: now,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

function makeJob(overrides: Partial<CronJobRow> = {}): CronJobRow {
  const now = new Date('2026-12-16T10:00:00Z')
  return {
    id: 99,
    projectId: 5,
    name: 'daily_vps_report',
    description: null,
    schedule: '0 7 * * *',
    command: 'daily-report.sh',
    lastStatus: 'success',
    lastExecutionAt: now,
    lastDuration: 12,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

describe('manual VPS cron runner safety & execution', () => {
  it('validates safe cron job names and rejects shell injection payloads', () => {
    expect(isSafeCronJobName('daily_vps_report')).toBe(true)
    expect(isSafeCronJobName('daily-data-scan')).toBe(true)
    expect(isSafeCronJobName('job.v1')).toBe(true)

    expect(isSafeCronJobName('')).toBe(false)
    expect(isSafeCronJobName('daily; rm -rf /')).toBe(false)
    expect(isSafeCronJobName('../evil')).toBe(false)
    expect(isSafeCronJobName('job$(id)')).toBe(false)
    expect(isSafeCronJobName('job name')).toBe(false)
  })

  it('builds safe run-cron.sh commands with optional sudo target user', () => {
    const directCmd = buildManualCronRunCommand(
      '/srv/apps/monitoring',
      'daily_vps_report',
      '/srv/apps',
      '',
    )
    expect(directCmd).toContain('/srv/apps/monitoring')
    expect(directCmd).toContain('./run-cron.sh')
    expect(directCmd).toContain('daily_vps_report')

    const sudoCmd = buildManualCronRunCommand(
      '/srv/apps/monitoring',
      'daily_vps_report',
      '/srv/apps',
      'zref',
    )
    expect(sudoCmd).toContain('sudo -n -H -u')
    expect(sudoCmd).toContain('zref')
    expect(sudoCmd).toContain('/srv/apps/monitoring/run-cron.sh')
    expect(sudoCmd).toContain('daily_vps_report')

    expect(() =>
      buildManualCronRunCommand('/etc/passwd', 'daily_vps_report', '/srv/apps', 'zref'),
    ).toThrow(/Unsafe VPS path/)

    expect(() =>
      buildManualCronRunCommand('/srv/apps/monitoring', 'a;id', '/srv/apps', 'zref'),
    ).toThrow(/Unsafe cron job name/)

    expect(() =>
      buildManualCronRunCommand('/srv/apps/monitoring', 'daily_vps_report', '/srv/apps', 'root;id'),
    ).toThrow(/Invalid SSH_DEPLOY_AS_USER/)
  })

  it('refuses manual execution when project does not expose executable run-cron.sh', async () => {
    const ssh: SshExecutor = { execute: vi.fn() }
    const db = {} as unknown as SentinelDb

    await expect(
      runVpsCronJob({
        db,
        project: makeProject({ hasRunCronScript: false }),
        job: makeJob(),
        ssh,
        appsRoot: '/srv/apps',
        deployAsUser: 'zref',
      }),
    ).rejects.toThrow(/run-cron\.sh/)

    expect(ssh.execute).not.toHaveBeenCalled()
  })

  it('prevents concurrent manual runs for the same cron job and releases the lock afterwards', async () => {
    let releaseFirst!: () => void
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })

    const ssh: SshExecutor = {
      execute: vi.fn(async (cmd: string) => {
        if (cmd.includes('run-cron.sh')) {
          await firstGate
          return { exitCode: 0, stdout: 'Report sent OK\n', stderr: '' }
        }
        // Post-run syncProjectCronStatus call -> simulate empty/non-JSON safely caught
        return { exitCode: 1, stdout: '', stderr: 'no status' }
      }),
    }
    const db = {} as unknown as SentinelDb
    const project = makeProject()
    const job = makeJob({ id: 777 })

    const firstPromise = runVpsCronJob({
      db,
      project,
      job,
      ssh,
      appsRoot: '/srv/apps',
      deployAsUser: 'zref',
    })

    expect(isCronJobManualRunning(777)).toBe(true)

    await expect(
      runVpsCronJob({
        db,
        project,
        job,
        ssh,
        appsRoot: '/srv/apps',
        deployAsUser: 'zref',
      }),
    ).rejects.toBeInstanceOf(CronJobAlreadyRunningError)

    releaseFirst()
    const res = await firstPromise
    expect(res.success).toBe(true)
    expect(res.exitCode).toBe(0)
    expect(res.output).toBe('Report sent OK')
    expect(res.synced).toBe(false)
    expect(isCronJobManualRunning(777)).toBe(false)
  })
})
