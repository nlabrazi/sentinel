<script setup lang="ts">
import type { CronHubJobDto } from '#shared/types/api'
import { getParisScheduleSlots } from '#shared/utils/cron-schedule'

const props = defineProps<{
  jobs: CronHubJobDto[]
}>()

const emit = defineEmits<{
  inspect: [job: CronHubJobDto]
}>()

interface TimelineEntry {
  key: string
  timeLabel: string
  sortKey: number
  job: CronHubJobDto
}

const dailyEntries = computed<TimelineEntry[]>(() => {
  const entries: TimelineEntry[] = []
  const now = new Date()
  for (const job of props.jobs) {
    if (job.cadence !== 'daily') {
      continue
    }
    const slots = getParisScheduleSlots(job.schedule, now)
    for (const slot of slots) {
      entries.push({
        key: `${job.id}-${slot.hour}-${slot.minute}`,
        timeLabel: slot.label,
        sortKey: slot.hour * 60 + slot.minute,
        job,
      })
    }
  }
  return entries.sort((a, b) => a.sortKey - b.sortKey || a.job.name.localeCompare(b.job.name, 'fr'))
})

const periodicEntries = computed<TimelineEntry[]>(() => {
  const entries: TimelineEntry[] = []
  const now = new Date()
  for (const job of props.jobs) {
    if (job.cadence !== 'weekly' && job.cadence !== 'monthly') {
      continue
    }
    const slots = getParisScheduleSlots(job.schedule, now)
    if (slots.length === 0) {
      entries.push({
        key: `${job.id}-periodic`,
        timeLabel: job.scheduleLabel,
        sortKey: 99999,
        job,
      })
      continue
    }
    const first = slots[0]
    if (!first) {
      continue
    }
    const sortKey =
      job.cadence === 'weekly'
        ? (first.dayOfWeek ?? 0) * 1440 + first.hour * 60 + first.minute
        : 20000 + (first.dayOfMonth ?? 1) * 1440 + first.hour * 60 + first.minute
    const label =
      slots.length > 1 && job.cadence === 'weekly'
        ? `${first.label} (+${slots.length - 1})`
        : first.label
    entries.push({
      key: `${job.id}-periodic`,
      timeLabel: label,
      sortKey,
      job,
    })
  }
  return entries.sort((a, b) => a.sortKey - b.sortKey || a.job.name.localeCompare(b.job.name, 'fr'))
})

function dotClass(status: CronHubJobDto['displayStatus']): string {
  if (status === 'ok') {
    return 'bg-success'
  }
  if (status === 'failed') {
    return 'bg-error'
  }
  if (status === 'overdue' || status === 'never_run') {
    return 'bg-warning'
  }
  return 'bg-muted'
}
</script>

<template>
  <UCard v-if="dailyEntries.length > 0 || periodicEntries.length > 0">
    <template #header>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <UIcon name="i-lucide-calendar-clock" class="size-4 text-primary" aria-hidden="true" />
          <h2 class="text-sm font-semibold">Planning horaire (Europe/Paris)</h2>
        </div>
        <span class="text-xs text-muted">
          {{ dailyEntries.length }} passage(s)/jour · {{ periodicEntries.length }} hebdo/mensuel
        </span>
      </div>
    </template>

    <div class="space-y-4">
      <div v-if="dailyEntries.length > 0">
        <p class="mb-2 text-xs font-medium uppercase tracking-wider text-muted">
          Quotidien (00h → 23h59)
        </p>
        <ol class="flex flex-wrap gap-2">
          <li v-for="entry in dailyEntries" :key="entry.key">
            <button
              type="button"
              class="inline-flex min-h-8 items-center gap-2 rounded-lg border border-default bg-elevated/35 px-2.5 py-1.5 text-left text-xs transition-colors hover:border-primary/50 hover:bg-elevated"
              :aria-label="`Inspecter ${entry.job.name} (${entry.timeLabel}, ${entry.job.projectName})`"
              @click="emit('inspect', entry.job)"
            >
              <span
                class="size-2 shrink-0 rounded-full"
                :class="dotClass(entry.job.displayStatus)"
                aria-hidden="true"
              />
              <span class="font-mono font-semibold tabular-nums text-primary">
                {{ entry.timeLabel }}
              </span>
              <span class="font-medium text-default">{{ entry.job.name }}</span>
              <span class="text-muted">· {{ entry.job.projectName }}</span>
            </button>
          </li>
        </ol>
      </div>

      <div v-if="periodicEntries.length > 0" class="border-t border-default pt-3">
        <p class="mb-2 text-xs font-medium uppercase tracking-wider text-muted">
          Hebdomadaire &amp; mensuel
        </p>
        <ul class="flex flex-wrap gap-2">
          <li v-for="entry in periodicEntries" :key="entry.key">
            <button
              type="button"
              class="inline-flex min-h-8 items-center gap-2 rounded-lg border border-default bg-default px-2.5 py-1.5 text-left text-xs transition-colors hover:border-primary/50 hover:bg-elevated/50"
              :aria-label="`Inspecter ${entry.job.name} (${entry.timeLabel}, ${entry.job.projectName})`"
              @click="emit('inspect', entry.job)"
            >
              <span
                class="size-2 shrink-0 rounded-full"
                :class="dotClass(entry.job.displayStatus)"
                aria-hidden="true"
              />
              <span class="font-mono font-semibold tabular-nums text-secondary">
                {{ entry.timeLabel }}
              </span>
              <span class="font-medium text-default">{{ entry.job.name }}</span>
              <span class="text-muted">· {{ entry.job.projectName }}</span>
            </button>
          </li>
        </ul>
      </div>
    </div>
  </UCard>
</template>
