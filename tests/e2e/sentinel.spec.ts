import { expect, test } from '@playwright/test'

test.describe('Sentinel v2 core user journeys', () => {
  test('renders dedicated Authentik login screen with SSO button', async ({ page }) => {
    await page.goto('/login')

    await expect(page.getByRole('heading', { name: 'Sentinel' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Connexion' })).toBeVisible()
    const ssoLink = page.getByRole('link', { name: 'Se connecter avec Authentik' })
    await expect(ssoLink).toBeVisible()
    await expect(ssoLink).toHaveAttribute('href', /\/auth\/login\?returnTo=/)
  })

  test('renders Cockpit dashboard with KPIs, filters and VPS scan action', async ({ page }) => {
    await page.goto('/')

    await expect(page.getByRole('heading', { name: 'Cockpit VPS' })).toBeVisible()
    const scanVpsButton = page.getByRole('button', { name: 'Scanner le VPS' })
    await expect(scanVpsButton).toBeVisible()
    await expect(scanVpsButton).toHaveCSS('cursor', 'pointer')
    await expect(page.getByRole('button', { name: 'Sync GitHub' })).toBeVisible()
    await expect(page.getByPlaceholder(/Rechercher un projet/i)).toBeVisible()

    // Clickable KPI filters & Renovate drawer
    const attentionFilter = page.getByRole('button', { name: /À traiter/ })
    await expect(attentionFilter).toBeVisible()
    await expect(attentionFilter).toHaveCSS('cursor', 'pointer')
    await expect(page.getByRole('button', { name: /À déployer/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /Alertes Crons/ })).toBeVisible()
    await page.getByRole('button', { name: /PRs ouvertes/ }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')

    // Kind filter buttons & view switcher
    await page.getByRole('button', { name: 'Apps', exact: true }).click()
    await page.getByRole('button', { name: 'Crons', exact: true }).click()
    await page.getByRole('button', { name: 'Tous', exact: true }).click()
    await page.getByRole('button', { name: 'Vue grille' }).click()
    await page.getByRole('button', { name: 'Vue liste' }).click()
  })

  test('navigates between Cockpit, Deployments Hub, Crons Hub and Ops Control Center', async ({
    page,
  }) => {
    const pageErrors: string[] = []
    page.on('pageerror', (err) => pageErrors.push(err.message))

    await page.goto('/')

    await page.getByRole('link', { name: 'Déploiements' }).click()
    await expect(page).toHaveURL(/\/deploys/)
    await expect(page.getByRole('heading', { name: 'Hub Déploiements' })).toBeVisible()
    await expect(page.getByText('Taux de succès')).toBeVisible()
    const projectFilter = page.getByRole('combobox', { name: 'Filtrer par projet' })
    await expect(projectFilter).toBeVisible()
    await expect(projectFilter).toHaveCSS('cursor', 'pointer')

    await page.getByRole('link', { name: 'Crons', exact: true }).click()
    await expect(page).toHaveURL(/\/crons/)
    await expect(page.getByRole('heading', { name: 'Crons & Automatisations' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Crons supervisés VPS' })).toBeVisible()
    await expect(
      page.getByRole('heading', { name: /Automatisations internes Sentinel/ }),
    ).toBeVisible()
    const syncCronsButton = page.getByRole('button', { name: 'Sync Crons' })
    await expect(syncCronsButton).toBeVisible()
    await expect(syncCronsButton).toHaveCSS('cursor', 'pointer')

    await page.getByRole('link', { name: 'Ops Center' }).click()
    await expect(page).toHaveURL(/\/settings/)
    await expect(page.getByRole('heading', { name: 'Ops Control Center' })).toBeVisible()
    await expect(page.getByText('PostgreSQL OK')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Capturer les aperçus' })).toBeVisible()
    await expect(page.getByRole('heading', { name: "Variables d'environnement" })).toBeVisible()

    expect(pageErrors).toEqual([])
  })

  test('protects Prometheus /metrics with Bearer token and returns 0.0.4 text format', async ({
    request,
  }) => {
    const unauthorized = await request.get('/metrics')
    expect(unauthorized.status()).toBe(401)
    expect(unauthorized.headers()['www-authenticate']).toContain('Bearer')

    const token = process.env.PROMETHEUS_METRICS_TOKEN || 'e2e-metrics-token'
    const authorized = await request.get('/metrics', {
      headers: { Authorization: `Bearer ${token}` },
    })
    expect(authorized.status()).toBe(200)
    expect(authorized.headers()['content-type']).toContain('text/plain')
    const body = await authorized.text()
    expect(body).toContain('# TYPE sentinel_cron_job_healthy gauge')
    expect(body).toContain('# TYPE sentinel_cron_project_healthy gauge')
  })

  test('exposes typed JSON for /api/auth/me, /api/projects and /api/crons', async ({ request }) => {
    const meRes = await request.get('/api/auth/me')
    expect(meRes.status()).toBe(200)
    const me = (await meRes.json()) as { user: { username: string }; authMode: string }
    expect(me.user.username).toBe('admin')

    const projectsRes = await request.get('/api/projects')
    expect(projectsRes.status()).toBe(200)
    const payload = (await projectsRes.json()) as {
      projects: unknown[]
      openPullRequests: unknown[]
      kpis: { totalProjects: number }
    }
    expect(Array.isArray(payload.projects)).toBe(true)
    expect(Array.isArray(payload.openPullRequests)).toBe(true)
    expect(typeof payload.kpis.totalProjects).toBe('number')

    const cronsRes = await request.get('/api/crons')
    expect(cronsRes.status()).toBe(200)
    const cronsPayload = (await cronsRes.json()) as {
      jobs: unknown[]
      internalTasks: unknown[]
      kpis: { totalVpsJobs: number; totalInternalTasks: number }
    }
    expect(Array.isArray(cronsPayload.jobs)).toBe(true)
    expect(Array.isArray(cronsPayload.internalTasks)).toBe(true)
    expect(typeof cronsPayload.kpis.totalVpsJobs).toBe('number')
    expect(typeof cronsPayload.kpis.totalInternalTasks).toBe('number')
  })
})
