import { createHmac } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import type { SentinelDb } from '#server/db'
import type { ProjectRow } from '#server/db/schema'
import {
  type SshExecutor,
  shellEscape,
  verifyKnownHostKey,
  wrapBashCommand,
} from '#server/services/ssh'
import {
  buildProjectRevisionProbeCommand,
  buildVpsDiscoveryCommand,
  discoverVpsProjects,
  humanizeSlug,
  parseDiscoveryOutput,
  parseProjectRevisionOutput,
  resolveUpdatedCommitsBehind,
  resolveUpdatedCronMonitoringEnabled,
} from '#server/services/vps-discovery'

function buildFakeSshKeyBuffer(type = 'ssh-ed25519', payload = 'sentinel-test-key'): Buffer {
  const typeBuf = Buffer.from(type, 'utf8')
  const lenBuf = Buffer.alloc(4)
  lenBuf.writeUInt32BE(typeBuf.length, 0)
  return Buffer.concat([lenBuf, typeBuf, Buffer.from(payload, 'utf8')])
}

describe('ssh helpers & known_hosts verification', () => {
  it('safely escapes POSIX shell arguments', () => {
    expect(shellEscape("/srv/apps/it's-here")).toBe("'/srv/apps/it'\\''s-here'")
    expect(wrapBashCommand('echo ok')).toBe("bash -lc 'echo ok'")
  })

  it('verifies plain and hashed OpenSSH known_hosts entries', () => {
    const keyBuf = buildFakeSshKeyBuffer()
    const keyB64 = keyBuf.toString('base64')
    const wrongKeyBuf = buildFakeSshKeyBuffer('ssh-ed25519', 'different-key')

    const plainKnownHosts = `vps.nabster.dev ssh-ed25519 ${keyB64}\n`
    expect(
      verifyKnownHostKey({
        host: 'vps.nabster.dev',
        keyBuffer: keyBuf,
        mode: 'always',
        knownHostsContent: plainKnownHosts,
      }),
    ).toBe(true)

    expect(
      verifyKnownHostKey({
        host: 'vps.nabster.dev',
        keyBuffer: wrongKeyBuf,
        mode: 'always',
        knownHostsContent: plainKnownHosts,
      }),
    ).toBe(false)

    // Hashed OpenSSH known_hosts format |1|<salt>|<hmac-sha1>
    const salt = Buffer.from('1234567890abcdef1234', 'utf8')
    const hash = createHmac('sha1', salt).update('203.0.113.10').digest('base64')
    const hashedKnownHosts = `|1|${salt.toString('base64')}|${hash} ssh-ed25519 ${keyB64}\n`
    expect(
      verifyKnownHostKey({
        host: '203.0.113.10',
        keyBuffer: keyBuf,
        mode: 'always',
        knownHostsContent: hashedKnownHosts,
      }),
    ).toBe(true)

    // accept_new records unknown host, rejects changed host
    const onAcceptNew = vi.fn()
    expect(
      verifyKnownHostKey({
        host: 'new.nabster.dev',
        keyBuffer: keyBuf,
        mode: 'accept_new',
        knownHostsContent: plainKnownHosts,
        onAcceptNew,
      }),
    ).toBe(true)
    expect(onAcceptNew).toHaveBeenCalledWith(`new.nabster.dev ssh-ed25519 ${keyB64}\n`)

    expect(
      verifyKnownHostKey({
        host: 'vps.nabster.dev',
        keyBuffer: wrongKeyBuf,
        mode: 'accept_new',
        knownHostsContent: plainKnownHosts,
      }),
    ).toBe(false)

    // never bypasses check
    expect(
      verifyKnownHostKey({
        host: 'unknown.host',
        keyBuffer: wrongKeyBuf,
        mode: 'never',
        knownHostsContent: null,
      }),
    ).toBe(true)
  })
})

describe('vps discovery parser', () => {
  it('humanizes project slugs and builds safe discovery command', () => {
    expect(humanizeSlug('lazarus-exchange')).toBe('Lazarus Exchange')
    expect(humanizeSlug('sawt_ai')).toBe('Sawt Ai')
    const cmd = buildVpsDiscoveryCommand('/srv/apps')
    expect(cmd).toMatch(/^bash -lc '/)
    expect(cmd).toContain('/srv/apps')
    expect(cmd).toContain('safe.directory="*"')
    expect(cmd).toContain('$dir/repo/.git')
    expect(cmd).toContain('org.opencontainers.image.revision')
    expect(cmd).toContain('org.opencontainers.image.source')
    expect(cmd).toContain('ghcr.io/*')
    expect(cmd).toContain('run-cron.sh')
  })

  it('parses optional 10th field for executable run-cron.sh while preserving backwards compatibility', () => {
    const stdout = [
      'monitoring\t/srv/apps/monitoring\t\t\t\t0\t1\t0\t\t1',
      'umami\t/srv/apps/umami\t\t\t\t0\t1\t0\t',
    ].join('\n')
    const { projects, warnings } = parseDiscoveryOutput(stdout, '/srv/apps')

    expect(warnings).toEqual([])
    expect(projects).toHaveLength(2)
    expect(projects[0]).toMatchObject({ slug: 'monitoring', hasRunCronScript: true })
    expect(projects[1]).toMatchObject({ slug: 'umami', hasRunCronScript: false })
  })

  it('parses GHCR-only container discoveries populated from OCI image labels without local git checkout', () => {
    const stdout =
      'games-lab\t/srv/apps/games-lab\thttps://github.com/nlabrazi/games-lab\t\t9124d1cf7b2a8497803ad1817795188021dae1fe\t1\t1\t0\t'
    const { projects, warnings } = parseDiscoveryOutput(stdout, '/srv/apps')

    expect(warnings).toEqual([])
    expect(projects).toHaveLength(1)
    expect(projects[0]).toMatchObject({
      slug: 'games-lab',
      repoUrl: 'https://github.com/nlabrazi/games-lab',
      productionBranch: 'master',
      lastCommitDeployed: '9124d1cf7b2a8497803ad1817795188021dae1fe',
      hasDeployScript: true,
      hasStatusScript: true,
    })
  })

  it('parses git metadata, SSH remotes, scripts, maintenance flag and sentinel.json', () => {
    const manifest = Buffer.from(
      JSON.stringify({
        name: 'Portfolio 3D',
        kind: 'app',
        production_url: 'https://nabster.dev',
        grafana_app_value: 'https://nabster.dev',
        cron_monitoring: true,
      }),
    ).toString('base64')

    const stdout = [
      `portfolio\t/srv/apps/portfolio\tgit@github-portfolio:nlabrazi/portfolio-3d.git\tmaster\t1234567890abcdef1234567890abcdef12345678\t1\t1\t0\t${manifest}`,
      'sjvtdm\t/srv/apps/sjvtdm\thttps://github.com/nlabrazi/sjvtdm.git\tmain\tabcdef1234567\t0\t1\t1\t',
      'umami\t/srv/apps/umami\t\t\t\t0\t1\t0\t',
      'evil\t/etc/passwd\t\t\t\t0\t0\t0\t',
      'broken-manifest\t/srv/apps/broken-manifest\t\t\t\t1\t0\t0\tnot-valid-base64!!!',
    ].join('\n')

    const { projects, warnings } = parseDiscoveryOutput(stdout, '/srv/apps')

    expect(projects).toHaveLength(4)
    expect(warnings).toHaveLength(2)

    expect(projects[0]).toMatchObject({
      slug: 'portfolio',
      name: 'Portfolio 3D',
      kind: 'app',
      vpsPath: '/srv/apps/portfolio',
      repoUrl: 'https://github.com/nlabrazi/portfolio-3d.git',
      productionBranch: 'master',
      productionUrl: 'https://nabster.dev',
      grafanaAppValue: 'https://nabster.dev',
      hasDeployScript: true,
      hasStatusScript: true,
      cronMonitoringEnabled: true,
      maintenanceMode: false,
      lastCommitDeployed: '1234567890abcdef1234567890abcdef12345678',
    })

    expect(projects[1]).toMatchObject({
      slug: 'sjvtdm',
      name: 'Sjvtdm',
      kind: 'cron',
      productionBranch: 'main',
      hasDeployScript: false,
      hasStatusScript: true,
      cronMonitoringEnabled: true,
      maintenanceMode: true,
    })

    expect(projects[2]).toMatchObject({
      slug: 'umami',
      kind: 'service',
      repoUrl: null,
      hasStatusScript: true,
    })

    expect(projects[3]).toMatchObject({
      slug: 'broken-manifest',
      name: 'Broken Manifest',
      kind: 'app',
      hasDeployScript: true,
    })
  })

  it('builds safe single-project revision probe command and parses SHA output', () => {
    const cmd = buildProjectRevisionProbeCommand('sawt-ai', '/srv/apps/sawt-ai', '/srv/apps')
    expect(cmd).toContain('/srv/apps/sawt-ai')
    expect(cmd).toContain('org.opencontainers.image.revision')
    expect(cmd).toContain('ghcr.io/*')

    expect(() =>
      buildProjectRevisionProbeCommand('sawt-ai;id', '/srv/apps/sawt-ai', '/srv/apps'),
    ).toThrow(/Unsafe project slug/)
    expect(() => buildProjectRevisionProbeCommand('sawt-ai', '/etc/passwd', '/srv/apps')).toThrow(
      /Unsafe VPS path/,
    )

    expect(parseProjectRevisionOutput('c4f6167e57fd7a2e55d10092dbdfc7783ecedafa\n')).toBe(
      'c4f6167e57fd7a2e55d10092dbdfc7783ecedafa',
    )
    expect(parseProjectRevisionOutput('==> deployed\n')).toBeNull()
    expect(parseProjectRevisionOutput('')).toBeNull()
  })

  it('preserves manual cronMonitoringEnabled opt-out on existing projects during VPS re-scans', async () => {
    expect(
      resolveUpdatedCronMonitoringEnabled(
        { hasStatusScript: true, cronMonitoringEnabled: false },
        { hasStatusScript: true, manifest: null },
      ),
    ).toBe(false)

    expect(
      resolveUpdatedCronMonitoringEnabled(
        { hasStatusScript: false, cronMonitoringEnabled: false },
        { hasStatusScript: true, manifest: null },
      ),
    ).toBe(true)

    expect(
      resolveUpdatedCronMonitoringEnabled(
        { hasStatusScript: true, cronMonitoringEnabled: true },
        { hasStatusScript: false, manifest: null },
      ),
    ).toBe(true)

    expect(
      resolveUpdatedCronMonitoringEnabled(
        { hasStatusScript: true, cronMonitoringEnabled: true },
        { hasStatusScript: true, manifest: { cron_monitoring: false } },
      ),
    ).toBe(false)

    expect(
      resolveUpdatedCronMonitoringEnabled(
        { hasStatusScript: false, cronMonitoringEnabled: false },
        { hasStatusScript: false, manifest: { cron_monitoring: true } },
      ),
    ).toBe(true)

    const now = new Date()
    const existingRow: ProjectRow = {
      id: 10,
      slug: 'sentinel',
      name: 'Sentinel',
      kind: 'app',
      vpsPath: '/srv/apps/sentinel',
      repoUrl: 'https://github.com/nlabrazi/sentinel.git',
      productionBranch: 'master',
      stagingBranch: 'staging',
      productionUrl: 'https://sentinel.nabster.dev',
      grafanaAppValue: null,
      umamiWebsiteId: null,
      hasDeployScript: true,
      hasStatusScript: true,
      hasRunCronScript: false,
      cronMonitoringEnabled: false,
      maintenanceMode: false,
      lastCommitDeployed: '1111111',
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
      cronSyncedAt: null,
      createdAt: now,
      updatedAt: now,
    }

    const updates: Array<Record<string, unknown>> = []
    const fakeDb = {
      select: vi.fn(() => ({
        from: vi.fn(async () => [existingRow]),
      })),
      update: vi.fn(() => ({
        set: vi.fn((values: Record<string, unknown>) => {
          updates.push(values)
          return {
            where: vi.fn(async () => []),
          }
        }),
      })),
    } as unknown as SentinelDb

    const fakeSsh: SshExecutor = {
      execute: vi.fn(async () => ({
        exitCode: 0,
        stdout:
          'sentinel\t/srv/apps/sentinel\thttps://github.com/nlabrazi/sentinel.git\tmaster\t1111111\t1\t1\t0\t\n',
        stderr: '',
      })),
    }

    const summary = await discoverVpsProjects(fakeDb, fakeSsh, '/srv/apps')
    expect(summary.updatedSlugs).toEqual(['sentinel'])
    expect(updates).toHaveLength(1)
    expect(updates[0]).toMatchObject({
      hasStatusScript: true,
      cronMonitoringEnabled: false,
    })
  })

  it('resets commitsBehind to 0 during VPS scan when deployed revision matches latestCommitAvailable', async () => {
    expect(
      resolveUpdatedCommitsBehind(
        {
          lastCommitDeployed: '1111111',
          latestCommitAvailable: '2222222abcdef1234567890abcdef1234567890a',
          commitsBehind: 3,
        },
        '2222222abcdef1234567890abcdef1234567890a',
      ),
    ).toBe(0)

    expect(
      resolveUpdatedCommitsBehind(
        {
          lastCommitDeployed: '1111111',
          latestCommitAvailable: '2222222abcdef1234567890abcdef1234567890a',
          commitsBehind: 3,
        },
        '2222222',
      ),
    ).toBe(0)

    expect(
      resolveUpdatedCommitsBehind(
        {
          lastCommitDeployed: '1111111',
          latestCommitAvailable: '2222222abcdef1234567890abcdef1234567890a',
          commitsBehind: 3,
        },
        '3333333',
      ),
    ).toBe(3)

    expect(
      resolveUpdatedCommitsBehind(
        {
          lastCommitDeployed: '1111111',
          latestCommitAvailable: null,
          commitsBehind: 2,
        },
        '2222222',
      ),
    ).toBe(2)

    const now = new Date()
    const existingRows: ProjectRow[] = [
      {
        id: 20,
        slug: 'argandici',
        name: 'Argandici',
        kind: 'app',
        vpsPath: '/srv/apps/argandici',
        repoUrl: 'https://github.com/nlabrazi/argandici.git',
        productionBranch: 'master',
        stagingBranch: 'staging',
        productionUrl: 'https://argandici.com',
        grafanaAppValue: null,
        umamiWebsiteId: null,
        hasDeployScript: true,
        hasStatusScript: true,
        hasRunCronScript: false,
        cronMonitoringEnabled: true,
        maintenanceMode: false,
        lastCommitDeployed: '1111111',
        latestCommitAvailable: '2222222abcdef1234567890abcdef1234567890a',
        commitsBehind: 4,
        productionCiStatus: 'success',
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
        githubSyncedAt: now,
        cronSyncedAt: null,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 21,
        slug: 'sawt-ai',
        name: 'Sawt Ai',
        kind: 'app',
        vpsPath: '/srv/apps/sawt-ai',
        repoUrl: 'https://github.com/nlabrazi/sawt-ai.git',
        productionBranch: 'master',
        stagingBranch: 'staging',
        productionUrl: 'https://sawt-ai.nabster.dev',
        grafanaAppValue: null,
        umamiWebsiteId: null,
        hasDeployScript: true,
        hasStatusScript: true,
        hasRunCronScript: false,
        cronMonitoringEnabled: true,
        maintenanceMode: false,
        lastCommitDeployed: 'aaaaaaa',
        latestCommitAvailable: 'bbbbbbb',
        commitsBehind: 2,
        productionCiStatus: 'success',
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
        githubSyncedAt: now,
        cronSyncedAt: null,
        createdAt: now,
        updatedAt: now,
      },
    ]

    const updates: Array<Record<string, unknown>> = []
    const fakeDb = {
      select: vi.fn(() => ({
        from: vi.fn(async () => existingRows),
      })),
      update: vi.fn(() => ({
        set: vi.fn((values: Record<string, unknown>) => {
          updates.push(values)
          return {
            where: vi.fn(async () => []),
          }
        }),
      })),
    } as unknown as SentinelDb

    const fakeSsh: SshExecutor = {
      execute: vi.fn(async () => ({
        exitCode: 0,
        stdout: [
          'argandici\t/srv/apps/argandici\thttps://github.com/nlabrazi/argandici.git\tmaster\t2222222abcdef1234567890abcdef1234567890a\t1\t1\t0\t',
          'sawt-ai\t/srv/apps/sawt-ai\thttps://github.com/nlabrazi/sawt-ai.git\tmaster\tccccccc\t1\t1\t0\t',
        ].join('\n'),
        stderr: '',
      })),
    }

    const summary = await discoverVpsProjects(fakeDb, fakeSsh, '/srv/apps')
    expect(summary.updatedSlugs).toEqual(['argandici', 'sawt-ai'])
    expect(updates).toHaveLength(2)
    expect(updates[0]).toMatchObject({
      lastCommitDeployed: '2222222abcdef1234567890abcdef1234567890a',
      commitsBehind: 0,
    })
    expect(updates[1]).toMatchObject({
      lastCommitDeployed: 'ccccccc',
      commitsBehind: 2,
    })
  })
})
