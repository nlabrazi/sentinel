<script setup lang="ts">
import type { CronHubJobDto, JobExecutionDto } from '#shared/types/api'

const props = defineProps<{
  job: CronHubJobDto
  running?: boolean
}>()

const emit = defineEmits<{
  inspect: [job: CronHubJobDto, execution?: JobExecutionDto]
  run: [job: CronHubJobDto]
}>()

const statusMeta = computed(() => {
  switch (props.job.displayStatus) {
    case 'ok':
      return { label: 'OK', color: 'success' as const, accent: 'border-l-transparent' }
    case 'failed':
      return { label: 'Échec', color: 'error' as const, accent: 'border-l-error' }
    case 'overdue':
      return { label: 'En retard', color: 'warning' as const, accent: 'border-l-warning' }
    case 'never_run':
      return { label: 'Jamais lancé', color: 'warning' as const, accent: 'border-l-warning' }
    default:
      return { label: 'Inconnu', color: 'neutral' as const, accent: 'border-l-transparent' }
  }
})

const recentExecutions = computed(() => props.job.executions.slice(0, 8))
const isBusy = computed(() => Boolean(props.running || props.job.runningManual))

function dotColorClass(status: JobExecutionDto['status']): string {
  if (status === 'success') {
    return 'bg-success hover:ring-2 hover:ring-success/40'
  }
  if (status === 'failed') {
    return 'bg-error hover:ring-2 hover:ring-error/40'
  }
  return 'bg-muted/60 hover:ring-2 hover:ring-default'
}
</script>

<template>
  <article
    class="border-l-2 px-4 py-3.5 transition-colors hover:bg-elevated/35 sm:px-5"
    :class="statusMeta.accent"
  >
    <div
      class="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,0.9fr)_auto] lg:items-center lg:gap-5"
    >
      <!-- 1. Identity, human description & project -->
      <div class="min-w-0 space-y-1">
        <div class="flex flex-wrap items-center gap-2">
          <h3 class="truncate font-mono text-sm font-semibold text-default">
            {{ job.name }}
          </h3>

          <UBadge :color="statusMeta.color" variant="subtle" size="xs">
            {{ statusMeta.label }}
          </UBadge>

          <UBadge color="neutral" variant="soft" size="xs">
            {{ job.categoryLabel }}
          </UBadge>

          <NuxtLink
            :to="`/projects/${job.projectSlug}`"
            class="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-muted transition-colors hover:bg-elevated hover:text-primary"
          >
            <UIcon name="i-lucide-folder" class="size-3" aria-hidden="true" />
            <span>{{ job.projectName }}</span>
          </NuxtLink>

          <UBadge v-if="job.projectSyncStale" color="warning" variant="outline" size="xs">
            Sync périmée
          </UBadge>
        </div>

        <p class="text-sm leading-snug text-muted">
          {{ job.resolvedDescription }}
        </p>

        <p class="truncate font-mono text-[11px] text-muted/80">
          {{ job.command }}
        </p>
      </div>

      <!-- 2. Schedule (Paris + UTC), next run & recent history strip -->
      <div class="space-y-1.5 text-xs">
        <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span class="inline-flex items-center gap-1 font-medium text-default">
            <UIcon name="i-lucide-clock" class="size-3.5 text-primary" aria-hidden="true" />
            {{ job.scheduleLabel }}
          </span>
          <code class="rounded bg-elevated px-1.5 py-0.5 text-[11px] text-muted">
            {{ job.schedule }} UTC
          </code>
        </div>

        <div class="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-muted">
          <span v-if="job.nextRunAt">
            Prochain :
            <strong class="font-medium text-default">
              {{ formatFutureRelativeTime(job.nextRunAt) }}
            </strong>
            ({{ formatParisDateTime(job.nextRunAt) }})
          </span>
          <span>
            Dernier : {{ formatRelativeTime(job.lastExecutionAt) }}
            <template v-if="job.lastDuration !== null">
              · {{ formatDuration(job.lastDuration) }}
            </template>
          </span>
        </div>

        <div v-if="recentExecutions.length > 0" class="flex items-center gap-1.5 pt-0.5">
          <span class="text-[11px] text-muted">Historique :</span>
          <div class="flex items-center gap-1">
            <button
              v-for="exec in recentExecutions"
              :key="exec.id"
              type="button"
              class="flex size-6 items-center justify-center rounded-md transition-colors hover:bg-elevated"
              :aria-label="`Voir le log de ${job.name} (${exec.status}, ${formatParisDateTime(exec.executedAt)})`"
              @click="emit('inspect', job, exec)"
            >
              <span
                class="size-2.5 rounded-full transition-shadow"
                :class="dotColorClass(exec.status)"
                aria-hidden="true"
              />
            </button>
          </div>
        </div>
      </div>

      <!-- 3. Actions -->
      <div class="flex flex-wrap items-center gap-2 lg:justify-end">
        <UButton
          size="xs"
          color="neutral"
          variant="soft"
          icon="i-lucide-file-text"
          :aria-label="`Logs de ${job.name}`"
          @click="emit('inspect', job)"
        >
          Logs
        </UButton>

        <UButton
          size="xs"
          :color="job.canManualRun ? 'primary' : 'neutral'"
          :variant="job.canManualRun ? 'soft' : 'outline'"
          icon="i-lucide-play"
          :loading="isBusy"
          :aria-label="`Lancer ${job.name}`"
          @click="emit('run', job)"
        >
          Lancer
        </UButton>
      </div>
    </div>
  </article>
</template>
