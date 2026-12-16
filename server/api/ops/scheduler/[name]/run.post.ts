import { type ScheduledTaskStatus, sentinelScheduler } from '#server/services/scheduler'

const ALLOWED_TASK_NAME_PATTERN = /^[a-z0-9-]+$/

export default defineEventHandler(
  async (event): Promise<{ triggered: boolean; task: ScheduledTaskStatus | null }> => {
    const name = (getRouterParam(event, 'name') ?? '').trim()
    if (!name || !ALLOWED_TASK_NAME_PATTERN.test(name)) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Bad Request',
        message: 'Nom de tâche interne invalide.',
      })
    }

    const triggered = await sentinelScheduler.triggerNow(name)
    if (!triggered) {
      throw createError({
        statusCode: 404,
        statusMessage: 'Not Found',
        message: `Tâche interne '${name}' introuvable ou scheduler inactif.`,
      })
    }

    const task = sentinelScheduler.getStatuses().find((item) => item.name === name) ?? null
    return { triggered: true, task }
  },
)
