# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Add dedicated Crons & Automations Hub (`/crons`) with global KPIs, `Europe/Paris` schedule timeline, human French descriptions (stored `description` + built-in fallback catalog), clickable execution history/logs drawer, and internal `croner` scheduler overview
- Support safe manual execution for internal `croner` tasks (`POST /api/ops/scheduler/:name/run`) and VPS cron jobs (`POST /api/crons/:id/run`) via an explicit `/srv/apps/<slug>/run-cron.sh <job_name>` contract with concurrency locking and automatic post-run status sync
- Detect executable `run-cron.sh` scripts during VPS discovery (`projects.has_run_cron_script`) and persist optional `description` from `cron-status.json` (`cron_jobs.description`, migration `0003`)
- Add compact `DashboardServiceRow` component for infrastructure services and cron projects without empty screenshot placeholders, with direct links to `/crons?project=<slug>`

### Changed

- Segment Cockpit (`/`) into **Action requise**, **Applications Web**, and a collapsible **Services & Infrastructure** section (state persisted in `localStorage`) so web apps and background services are no longer mixed together
- Simplify the `Tâches planifiées (croner)` card in `/settings` into a status summary linking to `/crons#internal-scheduler`
- Enrich project `CronPanel` with human descriptions, `Europe/Paris` schedule labels, next run timestamps, Hub Crons shortcut, and manual run trigger

### Fixed

- Reset `commitsBehind` to `0` immediately during VPS discovery when the deployed revision matches `latestCommitAvailable`

## [v0.4.0] - 2026-11-26

### Added

- Add cron monitoring enabled resolution logic

## [v0.3.0] - 2026-11-26

### Added

- Adopt @nlabrazi/nuxt-layer for Umami analytics and public /api/health

### Fixed

- Verify deployed VPS revision after deploy and surface production CI status

## [v0.2.0] - 2026-11-23

### Added

- Redesign Cockpit and project view with Netlify-inspired calm layout, priority sorting, and tabs
- Support detached self-deployment with startup reconciliation and UI reconnection

## [v0.1.1] - 2026-11-22

### Fixed

- Redirect legacy /users/sign_in route and exclude it from returnTo

## [v0.1.0] - 2026-11-22

### Added

- Read OCI image revision and source labels during VPS discovery
- Support SSH_DEPLOY_AS_USER sudo delegation and git safe.directory
- Add Sentinel favicon, app icons, manifest and robots.txt
- Display project screenshots on cockpit cards, detail page and ops center
- Add ApiFlash screenshot capture service and storage
- Add Authentik login page, fix OIDC scopes and support legacy callback route
- Auto-enrich productionUrl and grafanaAppValue from github repo homepage
- Build settings and ops control center page
- Add authenticated grafana embed builder and sso shortcuts
- Add umami v2 client and project analytics panel
- Port whitelisted quick terminal service and ui
- Add zero-reload maintenance toggle via ssh flag
- Add cron supervision panel on project detail page
- Implement cron status sync, overdue detection and prometheus metrics
- Add live deployment console and global deployments hub
- Implement deployment service with pg lock and sse log streaming
- Add branch drift badges and global renovate pr queue
- Add croner background scheduler plugin with heartbeats
- Implement github sync with branch drift and renovate detection
- Build cockpit layout and discovered projects dashboard
- Expose projects api, vps scan trigger and metadata editing
- Add hardened ssh2 client and vps discovery service
- Setup drizzle orm with postgresql schema and migrations
- Add authentik oidc login with admin group guard

### Changed

- Clean stale untracked directories in Jenkins workspace before install
- Publish Sentinel v2 image to GHCR via dockerBuildAndPush
- Remove unused docker-compose.prod.yml.example
- Add vue-tsc for non-interactive nuxt typecheck
- Setup initial project structure and configuration files
- Add sentinel manifest and production compose template for vps cutover
- Add multi-stage dockerfile, docker-compose and jenkins pipeline
- Add playwright end-to-end suite for core user journeys

### Fixed

- Scope OCI label discovery to ghcr.io images to ignore third-party base labels
- Use /login/generic_oauth for direct Grafana SSO entry link
- Normalize www prefix when matching websites by domain
- Fix deploys select empty value, handle pg pool errors and bundle lucide icons
- Handle manual probe schedules without raising unknown alerts
- Detect git repos under /repo subdir with safe.directory and ssh aliases
