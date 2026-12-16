import { describe, expect, it } from 'vitest'
import { computeNextCronRunAt } from '#server/services/cron-metrics'
import {
  classifyCronCadence,
  describeCronSchedule,
  getParisScheduleSlots,
  resolveCronMetadata,
} from '#shared/utils/cron-schedule'

describe('cron schedule helpers & Europe/Paris formatting', () => {
  const winterRef = new Date('2026-12-16T12:00:00Z') // CET (UTC+1)
  const summerRef = new Date('2026-07-15T12:00:00Z') // CEST (UTC+2)

  it('classifies cron cadences accurately', () => {
    expect(classifyCronCadence('*/5 * * * *')).toBe('frequent')
    expect(classifyCronCadence('0 */4 * * *')).toBe('frequent')
    expect(classifyCronCadence('0 7 * * *')).toBe('daily')
    expect(classifyCronCadence('0 3 * * 1')).toBe('weekly')
    expect(classifyCronCadence('0 3 1 * *')).toBe('monthly')
    expect(classifyCronCadence('manual')).toBe('manual')
  })

  it('converts daily UTC schedules to Europe/Paris time across CET and CEST', () => {
    expect(describeCronSchedule('0 7 * * *', winterRef)).toBe('Tous les jours à 08h00')
    expect(describeCronSchedule('0 7 * * *', summerRef)).toBe('Tous les jours à 09h00')
    expect(describeCronSchedule('30 2 * * *', winterRef)).toBe('Tous les jours à 03h30')
  })

  it('handles weekday rollover across midnight UTC -> Paris', () => {
    // 23:30 UTC on Sunday (0) becomes 00:30 Paris on Monday (1) in winter
    const slots = getParisScheduleSlots('30 23 * * 0', winterRef)
    expect(slots).toHaveLength(1)
    expect(slots[0]).toMatchObject({ hour: 0, minute: 30, dayOfWeek: 1 })
    expect(describeCronSchedule('30 23 * * 0', winterRef)).toBe('Chaque lundi à 00h30')
  })

  it('formats frequent, weekly, monthly and manual schedules cleanly', () => {
    expect(describeCronSchedule('*/5 * * * *', winterRef)).toBe('Toutes les 5 min')
    expect(describeCronSchedule('15 */6 * * *', winterRef)).toBe('Toutes les 6 h (à :15)')
    expect(describeCronSchedule('0 3 * * 1', winterRef)).toBe('Chaque lundi à 04h00')
    expect(describeCronSchedule('0 3 1 * *', winterRef)).toBe('Le 1er du mois à 04h00')
    expect(describeCronSchedule('manual', winterRef)).toBe('Déclenchement manuel')
  })

  it('prefers stored description over catalog fallback and classifies unknown jobs gracefully', () => {
    const fromCatalog = resolveCronMetadata('vps_borg_backup')
    expect(fromCatalog.category).toBe('backup')
    expect(fromCatalog.description).toContain('BorgBackup')

    const custom = resolveCronMetadata('vps_borg_backup', {
      storedDescription: 'Sauvegarde personnalisée',
    })
    expect(custom.description).toBe('Sauvegarde personnalisée')
    expect(custom.category).toBe('backup')

    const inferred = resolveCronMetadata('nightly_db_backup')
    expect(inferred.category).toBe('backup')
    expect(inferred.description).toContain('Tâche planifiée')

    const internal = resolveCronMetadata('sync-github', { isInternal: true })
    expect(internal.category).toBe('sentinel')
    expect(internal.description).toContain('GitHub')
  })

  it('computes the next scheduled UTC execution timestamp via cron-parser', () => {
    const next = computeNextCronRunAt('0 7 * * *', new Date('2026-12-16T06:00:00Z'))
    expect(next?.toISOString()).toBe('2026-12-16T07:00:00.000Z')

    expect(computeNextCronRunAt('manual', winterRef)).toBeNull()
    expect(computeNextCronRunAt('invalid cron', winterRef)).toBeNull()
  })
})
