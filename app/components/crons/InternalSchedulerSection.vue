<script setup lang="ts">
import type { InternalSchedulerTaskDto } from '#shared/types/api'

defineProps<{
  tasks: InternalSchedulerTaskDto[]
  runningTaskName?: string | null
}>()

const emit = defineEmits<{
  trigger: [taskName: string]
}>()

function formatMs(ms: number | null): string {
  if (ms === null || ms === undefined) {
    return '—'
  }
  if (ms < 1000) {
    return `${ms} ms`
  }
  return formatDuration(Math.round(ms / 1000))
}
</script>

<template>
  <section class="space-y-3">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h2 class="text-base font-semibold tracking-tight">
          Automatisations internes Sentinel (croner)
        </h2>
        <p class="text-xs text-muted">
          Tâches exécutées en arrière-plan par le serveur Sentinel pour rafraîchir le Cockpit et
          Prometheus.
        </p>
      </div>
      <UBadge color="neutral" variant="subtle" size="xs">
        {{ tasks.length }} tâche(s)
      </UBadge>
    </div>

    <div v-if="tasks.length === 0" class="rounded-xl border border-default p-4 text-sm text-muted">
      Scheduler interne inactif dans cet environnement.
    </div>

    <div v-else class="grid grid-cols-1 gap-3 md:grid-cols-2">
      <UCard v-for="task in tasks" :key="task.name">
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0 space-y-1">
            <div class="flex flex-wrap items-center gap-2">
              <h3 class="font-mono text-sm font-semibold">{{ task.name }}</h3>
              <UBadge
                :color="task.lastError ? 'error' : task.running ? 'info' : 'success'"
                variant="subtle"
                size="xs"
              >
                {{ task.running ? 'En cours' : task.lastError ? 'Erreur' : 'Prêt' }}
              </UBadge>
            </div>
            <p class="text-xs leading-relaxed text-muted">
              {{ task.description }}
            </p>
          </div>

          <UButton
            size="xs"
            color="neutral"
            variant="soft"
            icon="i-lucide-play"
            :loading="task.running || runningTaskName === task.name"
            :aria-label="`Lancer ${task.name}`"
            @click="emit('trigger', task.name)"
          >
            Lancer
          </UButton>
        </div>

        <dl class="mt-3 grid grid-cols-2 gap-2 border-t border-default pt-3 text-xs sm:grid-cols-4">
          <div>
            <dt class="text-muted">Fréquence</dt>
            <dd class="font-medium text-default">{{ task.scheduleLabel }}</dd>
          </div>
          <div>
            <dt class="text-muted">Prochain</dt>
            <dd class="font-medium text-default">{{ formatFutureRelativeTime(task.nextRunAt) }}</dd>
          </div>
          <div>
            <dt class="text-muted">Dernier run</dt>
            <dd class="text-default">
              {{ formatRelativeTime(task.lastRunAt) }}
            </dd>
          </div>
          <div>
            <dt class="text-muted">Durée / Runs</dt>
            <dd class="font-mono text-default">
              {{ formatMs(task.lastDurationMs) }} · #{{ task.runCount }}
            </dd>
          </div>
        </dl>

        <p v-if="task.lastError" class="mt-2 text-xs text-error">
          {{ task.lastError }}
        </p>
      </UCard>
    </div>
  </section>
</template>
