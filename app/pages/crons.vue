<script setup lang="ts">
import type {
  CronHubJobDto,
  CronManualRunResponse,
  CronsHubResponse,
  JobExecutionDto,
} from '#shared/types/api'
import { CRON_CATEGORY_LABELS, type CronCategory } from '#shared/utils/cron-schedule'

useHead({ title: 'Crons & Automatisations | Sentinel' })

const ALL_VALUE = '__all__'

const route = useRoute()
const toast = useToast()

const { data, pending, refresh } = await useFetch<CronsHubResponse>('/api/crons')

const search = ref('')
const selectedProject = ref(
  typeof route.query.project === 'string' && route.query.project.trim()
    ? route.query.project.trim()
    : ALL_VALUE,
)
const selectedStatus = ref<'all' | 'alert' | 'ok'>('all')
const selectedCategory = ref<CronCategory | typeof ALL_VALUE>(ALL_VALUE)

const syncingAll = ref(false)
const runningVpsJobId = ref<number | null>(null)
const runningInternalTask = ref<string | null>(null)

const inspectDrawerOpen = ref(false)
const inspectedJob = ref<CronHubJobDto | null>(null)
const inspectedExecution = ref<JobExecutionDto | null>(null)
const manualRunOutput = ref<CronManualRunResponse | null>(null)

const confirmRunOpen = ref(false)
const pendingRunJob = ref<CronHubJobDto | null>(null)

watch(
  () => route.query.project,
  (nextProject) => {
    if (typeof nextProject === 'string' && nextProject.trim()) {
      selectedProject.value = nextProject.trim()
    }
  },
)

const allJobs = computed(() => data.value?.jobs ?? [])

const availableCategories = computed(() => {
  const seen = new Set<CronCategory>()
  for (const job of allJobs.value) {
    seen.add(job.category)
  }
  return Array.from(seen)
    .map((value) => ({ value, label: CRON_CATEGORY_LABELS[value] }))
    .sort((a, b) => a.label.localeCompare(b.label, 'fr'))
})

const filteredJobs = computed(() => {
  const q = search.value.trim().toLowerCase()
  return allJobs.value.filter((job) => {
    if (selectedProject.value !== ALL_VALUE && job.projectSlug !== selectedProject.value) {
      return false
    }
    if (selectedStatus.value === 'alert' && job.displayStatus === 'ok') {
      return false
    }
    if (selectedStatus.value === 'ok' && job.displayStatus !== 'ok') {
      return false
    }
    if (selectedCategory.value !== ALL_VALUE && job.category !== selectedCategory.value) {
      return false
    }
    if (!q) {
      return true
    }
    return (
      job.name.toLowerCase().includes(q) ||
      job.resolvedDescription.toLowerCase().includes(q) ||
      job.projectName.toLowerCase().includes(q) ||
      job.projectSlug.toLowerCase().includes(q) ||
      job.command.toLowerCase().includes(q)
    )
  })
})

function openInspect(job: CronHubJobDto, execution?: JobExecutionDto) {
  inspectedJob.value = job
  inspectedExecution.value = execution ?? job.executions[0] ?? null
  manualRunOutput.value = null
  inspectDrawerOpen.value = true
}

function requestManualRun(job: CronHubJobDto) {
  pendingRunJob.value = job
  confirmRunOpen.value = true
}

async function confirmManualRun() {
  const job = pendingRunJob.value
  if (!job) {
    return
  }
  if (!job.canManualRun) {
    confirmRunOpen.value = false
    return
  }

  confirmRunOpen.value = false
  runningVpsJobId.value = job.id
  try {
    const res = await $fetch<CronManualRunResponse>(`/api/crons/${job.id}/run`, {
      method: 'POST',
    })
    await refresh()
    const refreshedJob = allJobs.value.find((item) => item.id === job.id) ?? job
    inspectedJob.value = refreshedJob
    inspectedExecution.value = refreshedJob.executions[0] ?? null
    manualRunOutput.value = res
    inspectDrawerOpen.value = true

    toast.add({
      title: res.success ? `${job.name} exécuté` : `Échec de ${job.name}`,
      description: `Code ${res.exitCode} · ${formatDuration(res.durationSeconds)}${res.synced ? ' · statut synchronisé' : ''}`,
      color: res.success ? 'success' : 'error',
    })
  } catch (error) {
    toast.add({
      title: `Impossible de lancer ${job.name}`,
      description: error instanceof Error ? error.message : 'Erreur SSH ou contrat run-cron.sh.',
      color: 'error',
    })
  } finally {
    runningVpsJobId.value = null
  }
}

async function handleSyncAllCrons() {
  syncingAll.value = true
  try {
    const res = await $fetch<{ syncedCount: number; failedSlugs: string[] }>('/api/ops/sync-cron', {
      method: 'POST',
    })
    await refresh()
    toast.add({
      title: 'Crons VPS synchronisés',
      description: `${res.syncedCount} projet(s) synchronisé(s).`,
      color: res.failedSlugs.length > 0 ? 'warning' : 'success',
    })
  } catch (error) {
    toast.add({
      title: 'Échec de synchro crons',
      description: error instanceof Error ? error.message : 'Erreur SSH.',
      color: 'error',
    })
  } finally {
    syncingAll.value = false
  }
}

async function handleTriggerInternalTask(taskName: string) {
  runningInternalTask.value = taskName
  try {
    const res = await $fetch<{ triggered: boolean; task: { lastError: string | null } | null }>(
      `/api/ops/scheduler/${encodeURIComponent(taskName)}/run`,
      { method: 'POST' },
    )
    await refresh()
    const hasErr = Boolean(res.task?.lastError)
    toast.add({
      title: hasErr ? `Erreur sur ${taskName}` : `${taskName} terminé`,
      description: res.task?.lastError ?? 'Exécution interne terminée avec succès.',
      color: hasErr ? 'error' : 'success',
    })
  } catch (error) {
    toast.add({
      title: `Échec sur ${taskName}`,
      description: error instanceof Error ? error.message : 'Erreur serveur.',
      color: 'error',
    })
  } finally {
    runningInternalTask.value = null
  }
}

async function copyCurrentLog() {
  const text = manualRunOutput.value?.output ?? inspectedExecution.value?.log ?? ''
  if (!text || !import.meta.client || !navigator.clipboard) {
    return
  }
  await navigator.clipboard.writeText(text)
  toast.add({ title: 'Log copié', color: 'neutral' })
}
</script>

<template>
  <div class="space-y-6">
    <!-- Page Header -->
    <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <div class="flex flex-wrap items-center gap-2.5">
          <h1 id="main-content" tabindex="-1" class="text-2xl font-bold tracking-tight">
            Crons &amp; Automatisations
          </h1>
          <UBadge
            v-if="(data?.kpis.alertVpsJobs ?? 0) === 0 && (data?.kpis.totalVpsJobs ?? 0) > 0"
            color="success"
            variant="subtle"
            size="sm"
          >
            {{ data?.kpis.healthyVpsJobs }}/{{ data?.kpis.totalVpsJobs }} au vert
          </UBadge>
          <UBadge v-else-if="(data?.kpis.alertVpsJobs ?? 0) > 0" color="error" variant="subtle" size="sm">
            {{ data?.kpis.alertVpsJobs }} alerte(s)
          </UBadge>
        </div>
        <p class="mt-0.5 text-sm text-muted">
          Vue consolidée de toutes tes tâches planifiées VPS, horaires Paris, logs et pollers
          Sentinel.
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <UButton
          v-if="data?.grafanaAlertingUrl"
          :to="data.grafanaAlertingUrl"
          target="_blank"
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-lucide-bell"
          trailing-icon="i-lucide-external-link"
        >
          Alertes Grafana
        </UButton>
        <UButton
          color="primary"
          variant="soft"
          size="sm"
          icon="i-lucide-refresh-cw"
          :loading="syncingAll"
          @click="handleSyncAllCrons"
        >
          Sync Crons
        </UButton>
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-lucide-rotate-cw"
          aria-label="Actualiser la page Crons"
          @click="refresh()"
        />
      </div>
    </div>

    <!-- KPI Strip -->
    <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <button
        type="button"
        class="flex items-center justify-between rounded-xl border px-4 py-3 text-left transition-colors"
        :class="
          selectedStatus === 'all'
            ? 'border-primary/60 bg-primary/8'
            : 'border-default bg-default hover:border-primary/35'
        "
        :aria-pressed="selectedStatus === 'all'"
        @click="selectedStatus = 'all'"
      >
        <div>
          <span class="block text-xs text-muted">Tâches VPS</span>
          <span class="mt-0.5 block text-xl font-bold tabular-nums">
            {{ data?.kpis.totalVpsJobs ?? 0 }}
          </span>
        </div>
        <UIcon name="i-lucide-clock" class="size-5 text-primary" aria-hidden="true" />
      </button>

      <button
        type="button"
        class="flex items-center justify-between rounded-xl border px-4 py-3 text-left transition-colors"
        :class="
          selectedStatus === 'ok'
            ? 'border-success/60 bg-success/10'
            : 'border-default bg-default hover:border-success/35'
        "
        :aria-pressed="selectedStatus === 'ok'"
        @click="selectedStatus = selectedStatus === 'ok' ? 'all' : 'ok'"
      >
        <div>
          <span class="block text-xs text-muted">Saines / Fiabilité</span>
          <span class="mt-0.5 flex items-baseline gap-1.5 text-xl font-bold tabular-nums text-success">
            <span>{{ data?.kpis.healthyVpsJobs ?? 0 }}/{{ data?.kpis.totalVpsJobs ?? 0 }}</span>
            <span v-if="data?.kpis.overallSuccessRate !== null && data?.kpis.overallSuccessRate !== undefined" class="text-xs font-medium text-muted">
              ({{ data.kpis.overallSuccessRate }}%)
            </span>
          </span>
        </div>
        <UIcon name="i-lucide-check-circle-2" class="size-5 text-success" aria-hidden="true" />
      </button>

      <button
        type="button"
        class="flex items-center justify-between rounded-xl border px-4 py-3 text-left transition-colors"
        :class="
          selectedStatus === 'alert'
            ? 'border-error/70 bg-error/10'
            : 'border-default bg-default hover:border-error/40'
        "
        :aria-pressed="selectedStatus === 'alert'"
        @click="selectedStatus = selectedStatus === 'alert' ? 'all' : 'alert'"
      >
        <div>
          <span class="block text-xs text-muted">En alerte</span>
          <span
            class="mt-0.5 block text-xl font-bold tabular-nums"
            :class="(data?.kpis.alertVpsJobs ?? 0) > 0 ? 'text-error' : 'text-success'"
          >
            {{ data?.kpis.alertVpsJobs ?? 0 }}
          </span>
        </div>
        <UIcon
          name="i-lucide-alert-triangle"
          class="size-5"
          :class="(data?.kpis.alertVpsJobs ?? 0) > 0 ? 'text-error' : 'text-muted'"
          aria-hidden="true"
        />
      </button>

      <div class="flex items-center justify-between rounded-xl border border-default bg-default px-4 py-3">
        <div class="min-w-0">
          <span class="block text-xs text-muted">Prochaine exécution</span>
          <template v-if="data?.kpis.nextScheduledJob">
            <span class="mt-0.5 block truncate font-mono text-sm font-bold text-default">
              {{ data.kpis.nextScheduledJob.name }}
            </span>
            <span class="block text-xs text-primary">
              {{ formatFutureRelativeTime(data.kpis.nextScheduledJob.nextRunAt) }}
              · {{ formatParisDateTime(data.kpis.nextScheduledJob.nextRunAt) }}
            </span>
          </template>
          <span v-else class="mt-0.5 block text-sm text-muted">Aucune planifiée</span>
        </div>
        <UIcon name="i-lucide-calendar-clock" class="size-5 shrink-0 text-primary" aria-hidden="true" />
      </div>
    </div>

    <!-- Schedule Timeline (Europe/Paris) -->
    <CronsCronTimeline v-if="allJobs.length > 0" :jobs="allJobs" @inspect="openInspect" />

    <!-- VPS Crons Catalogue -->
    <section aria-labelledby="vps-crons-heading" class="space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="vps-crons-heading" class="text-base font-semibold tracking-tight">
            Crons supervisés VPS
          </h2>
          <p class="text-xs text-muted">
            Tâches remontées depuis les fichiers <code>cron-status.json</code> / <code>status.sh</code>
            de tes projets.
          </p>
        </div>
        <UBadge color="neutral" variant="subtle" size="xs">
          {{ filteredJobs.length }} / {{ allJobs.length }} affiché(s)
        </UBadge>
      </div>

      <div class="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
        <div class="flex flex-1 flex-wrap items-center gap-2">
          <UInput
            v-model="search"
            icon="i-lucide-search"
            placeholder="Rechercher un cron, rôle ou projet…"
            aria-label="Rechercher une tâche cron"
            class="w-full sm:max-w-xs"
          />

          <USelect
            v-model="selectedProject"
            :items="[
              { label: 'Tous les projets', value: ALL_VALUE },
              ...(data?.projects ?? []).map((p) => ({
                label: `${p.name} (${p.cronJobsCount})`,
                value: p.slug,
              })),
            ]"
            class="w-48"
            aria-label="Filtrer par projet"
          />

          <USelect
            v-if="availableCategories.length > 1"
            v-model="selectedCategory"
            :items="[{ label: 'Toutes catégories', value: ALL_VALUE }, ...availableCategories]"
            class="w-44"
            aria-label="Filtrer par catégorie"
          />

          <UButton
            v-if="
              selectedProject !== ALL_VALUE ||
              selectedCategory !== ALL_VALUE ||
              selectedStatus !== 'all' ||
              search.trim()
            "
            size="xs"
            color="neutral"
            variant="ghost"
            icon="i-lucide-x"
            @click="
              selectedProject = ALL_VALUE;
              selectedCategory = ALL_VALUE;
              selectedStatus = 'all';
              search = '';
            "
          >
            Réinitialiser
          </UButton>
        </div>

        <div class="flex items-center gap-1">
          <UButton
            v-for="tab in [
              { value: 'all', label: 'Tous' },
              { value: 'alert', label: 'En alerte' },
              { value: 'ok', label: 'OK' },
            ] as const"
            :key="tab.value"
            size="xs"
            :color="selectedStatus === tab.value ? 'primary' : 'neutral'"
            :variant="selectedStatus === tab.value ? 'solid' : 'soft'"
            @click="selectedStatus = tab.value"
          >
            {{ tab.label }}
          </UButton>
        </div>
      </div>

      <div v-if="pending" class="space-y-2.5">
        <UCard v-for="i in 3" :key="i" class="h-20 animate-pulse" />
      </div>

      <div
        v-else-if="filteredJobs.length > 0"
        class="divide-y divide-default overflow-hidden rounded-xl border border-default bg-default"
      >
        <CronsCronJobRow
          v-for="job in filteredJobs"
          :key="job.id"
          :job="job"
          :running="runningVpsJobId === job.id"
          @inspect="openInspect"
          @run="requestManualRun"
        />
      </div>

      <UCard v-else class="py-10 text-center">
        <UIcon name="i-lucide-clock" class="mx-auto size-9 text-muted" aria-hidden="true" />
        <h2 class="mt-3 text-base font-semibold">
          {{
            allJobs.length === 0
              ? 'Aucune tâche cron synchronisée'
              : 'Aucune tâche ne correspond à ces filtres'
          }}
        </h2>
        <p class="mx-auto mt-1 max-w-md text-sm text-muted">
          {{
            allJobs.length === 0
              ? 'Clique sur « Sync Crons » pour récupérer les tâches supervisées depuis le VPS.'
              : 'Essaie de réinitialiser les filtres pour afficher tout le catalogue.'
          }}
        </p>
      </UCard>
    </section>

    <!-- Sentinel Internal Tasks (croner) -->
    <div id="internal-scheduler">
      <CronsInternalSchedulerSection
        :tasks="data?.internalTasks ?? []"
        :running-task-name="runningInternalTask"
        @trigger="handleTriggerInternalTask"
      />
    </div>

    <!-- Log & History Inspector Slideover -->
    <USlideover
      v-model:open="inspectDrawerOpen"
      :title="inspectedJob ? `Logs — ${inspectedJob.name}` : 'Logs cron'"
      :description="
        inspectedJob
          ? `${inspectedJob.projectName} · ${inspectedJob.scheduleLabel}`
          : undefined
      "
    >
      <template #body>
        <div v-if="inspectedJob" class="space-y-4">
          <div class="rounded-lg border border-default bg-elevated/35 p-3 text-xs space-y-1">
            <p class="text-sm text-default">{{ inspectedJob.resolvedDescription }}</p>
            <p class="font-mono text-muted">
              {{ inspectedJob.schedule }} UTC · {{ inspectedJob.command }}
            </p>
          </div>

          <UAlert
            v-if="manualRunOutput"
            :color="manualRunOutput.success ? 'success' : 'error'"
            :icon="manualRunOutput.success ? 'i-lucide-check-circle-2' : 'i-lucide-alert-circle'"
            :title="
              manualRunOutput.success
                ? `Exécution manuelle réussie (${formatDuration(manualRunOutput.durationSeconds)})`
                : `Exécution manuelle en échec (code ${manualRunOutput.exitCode})`
            "
            description="Sortie capturée en direct depuis run-cron.sh sur le VPS."
          />

          <div v-if="inspectedJob.executions.length > 0 && !manualRunOutput" class="space-y-2">
            <p class="text-xs font-medium text-muted">
              Dernières exécutions ({{ inspectedJob.executions.length }})
            </p>
            <div class="flex flex-wrap gap-1.5">
              <UButton
                v-for="exec in inspectedJob.executions"
                :key="exec.id"
                size="xs"
                :color="
                  exec.status === 'success'
                    ? 'success'
                    : exec.status === 'failed'
                      ? 'error'
                      : 'neutral'
                "
                :variant="inspectedExecution?.id === exec.id ? 'solid' : 'soft'"
                @click="inspectedExecution = exec"
              >
                {{ formatParisDateTime(exec.executedAt) }} ({{ formatDuration(exec.duration) }})
              </UButton>
            </div>
          </div>

          <div class="space-y-2">
            <div class="flex items-center justify-between">
              <span class="text-xs font-medium text-muted">
                {{
                  manualRunOutput
                    ? 'Sortie du lancement manuel'
                    : inspectedExecution
                      ? `Log du ${formatParisDateTime(inspectedExecution.executedAt)}`
                      : 'Aucun historique de log'
                }}
              </span>
              <UButton
                v-if="manualRunOutput?.output || inspectedExecution?.log"
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-copy"
                @click="copyCurrentLog"
              >
                Copier
              </UButton>
            </div>

            <pre
              class="max-h-[28rem] overflow-auto rounded-lg bg-zinc-950 p-3 font-mono text-xs leading-relaxed text-zinc-100"
              style="color-scheme: dark"
            >{{ manualRunOutput?.output || inspectedExecution?.log || '(Aucun log disponible)' }}</pre>
          </div>
        </div>
      </template>
    </USlideover>

    <!-- Manual Run Confirmation Modal -->
    <UModal
      v-model:open="confirmRunOpen"
      :title="
        pendingRunJob?.canManualRun
          ? `Lancer « ${pendingRunJob.name} » maintenant ?`
          : `Exécution manuelle non activée (${pendingRunJob?.projectName ?? ''})`
      "
      :description="pendingRunJob?.resolvedDescription"
    >
      <template #body>
        <div v-if="pendingRunJob?.canManualRun" class="space-y-3 text-sm">
          <p class="text-muted">
            Sentinel va exécuter le contrat sécurisé
            <code class="rounded bg-elevated px-1 py-0.5 text-xs">
              /srv/apps/{{ pendingRunJob.projectSlug }}/run-cron.sh {{ pendingRunJob.name }}
            </code>
            en SSH sur le VPS puis resynchroniser automatiquement son statut.
          </p>
        </div>
        <div v-else-if="pendingRunJob" class="space-y-3 text-sm text-muted">
          <p>
            Pour éviter toute exécution arbitraire en SSH, Sentinel exige un script exécutable
            dédié sur le VPS :
          </p>
          <pre
            class="overflow-auto rounded-lg bg-zinc-950 p-3 font-mono text-xs text-zinc-100"
            style="color-scheme: dark"
          >/srv/apps/{{ pendingRunJob.projectSlug }}/run-cron.sh {{ pendingRunJob.name }}</pre>
          <p class="text-xs">
            Une fois ce script déployé sur le VPS (+ Scan VPS), le bouton « Lancer » sera actif pour
            toutes les tâches de <strong>{{ pendingRunJob.projectName }}</strong>.
          </p>
        </div>
      </template>

      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" @click="confirmRunOpen = false">
            Fermer
          </UButton>
          <UButton
            v-if="pendingRunJob?.canManualRun"
            color="primary"
            icon="i-lucide-play"
            :loading="runningVpsJobId === pendingRunJob.id"
            @click="confirmManualRun"
          >
            Confirmer et lancer
          </UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>
