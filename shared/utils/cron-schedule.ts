export const PARIS_TIMEZONE = 'Europe/Paris'

export type CronCadence = 'frequent' | 'daily' | 'weekly' | 'monthly' | 'manual' | 'custom'

export type CronCategory =
  | 'backup'
  | 'reporting'
  | 'security'
  | 'dependencies'
  | 'keepalive'
  | 'maintenance'
  | 'data'
  | 'sentinel'

export interface CronScheduleSlot {
  hour: number
  minute: number
  label: string
  dayOfWeek?: number
  dayOfMonth?: number
}

export interface CronJobMetadata {
  description: string
  category: CronCategory
  categoryLabel: string
}

export const CRON_CATEGORY_LABELS: Record<CronCategory, string> = {
  backup: 'Sauvegarde & DR',
  reporting: 'Rapports & Veille',
  security: 'Sécurité',
  dependencies: 'Dépendances',
  keepalive: 'Keepalive',
  maintenance: 'Maintenance',
  data: 'Données & Bot',
  sentinel: 'Interne Sentinel',
}

const KNOWN_VPS_CRON_CATALOG: Record<string, { description: string; category: CronCategory }> = {
  daily_vps_report: {
    description:
      'Envoie le bilan quotidien complet du VPS (CPU, RAM, sites, conteneurs, crons, Loki) sur Telegram.',
    category: 'reporting',
  },
  vps_borg_backup: {
    description:
      'Sauvegarde chiffrée BorgBackup vers BorgBase (4 bases PostgreSQL 19, configs, .env et secrets hôte).',
    category: 'backup',
  },
  vps_dr_restore_drill: {
    description:
      'Exercice mensuel automatisé de restauration DR (fichiers critiques + restauration isolée des 4 bases PG 19).',
    category: 'backup',
  },
  vps_security_watch: {
    description:
      'Scan hebdomadaire Gitleaks, Trivy et Semgrep sur les 16 dépôts avec alerte Telegram uniquement sur nouveauté.',
    category: 'security',
  },
  renovate_auto_deps: {
    description:
      'Vague hebdomadaire Renovate self-hosted sur la flotte de dépôts (start, merge CI verte, finalize + bilan Telegram).',
    category: 'dependencies',
  },
  dev_platform_daily_report: {
    description:
      'Bilan quotidien des packages @nlabrazi/*, retards consommateurs et mises à jour en attente sur Telegram.',
    category: 'dependencies',
  },
  dev_platform_watch: {
    description:
      'Veille régulière des nouvelles versions majeures upstream sur dev-platform (alertes dédupliquées).',
    category: 'dependencies',
  },
  dev_skills_watch: {
    description:
      'Veille des Agent Skills externes + livraison Telegram du contexte cloud quand la version dev-skills évolue.',
    category: 'reporting',
  },
  umami_cleanup: {
    description: 'Purge hebdomadaire des événements analytiques Umami de plus de 30 jours.',
    category: 'maintenance',
  },
  send_telegram_digest: {
    description:
      'Collecte des flux RSS SJVTDM, génération de la synthèse Gemini et diffusion sur Telegram.',
    category: 'data',
  },
  clean_bot_data: {
    description: 'Nettoyage quotidien des anciennes données et archives temporaires du bot SJVTDM.',
    category: 'maintenance',
  },
  supabase_keepalive: {
    description:
      'Ping périodique de la base Supabase de Sawt-AI pour éviter la mise en veille du plan gratuit.',
    category: 'keepalive',
  },
  'redis-keepalive': {
    description: "Ping quotidien de l'instance Redis d'Argan d'ici pour maintenir la base active.",
    category: 'keepalive',
  },
  'daily-data-scan': {
    description:
      'Collecte quotidienne des données de jeu et snapshots statistiques pour RiftVision.',
    category: 'data',
  },
  docker_weekly_prune: {
    description: 'Nettoyage hebdomadaire des images Docker inutilisées et du cache BuildKit.',
    category: 'maintenance',
  },
}

const KNOWN_INTERNAL_TASK_CATALOG: Record<string, { description: string; category: CronCategory }> =
  {
    'sync-github': {
      description:
        'Synchronise les commits en attente, statuts CI prod, dérives staging et PRs Renovate via GitHub.',
      category: 'sentinel',
    },
    'sync-cron': {
      description:
        'Récupère en SSH les fichiers cron-status.json / status.sh des projets supervisés pour Sentinel et Prometheus.',
      category: 'sentinel',
    },
    'scan-vps': {
      description:
        'Découvre automatiquement les projets sous /srv/apps/*, leurs révisions Git/GHCR et contrats Sentinel.',
      category: 'sentinel',
    },
    'sync-umami': {
      description:
        'Met à jour les statistiques de trafic 24 h (visiteurs, pages vues, rebond) depuis Umami.',
      category: 'sentinel',
    },
  }

const WEEKDAY_NAMES_FR = [
  'dimanche',
  'lundi',
  'mardi',
  'mercredi',
  'jeudi',
  'vendredi',
  'samedi',
] as const

const WEEKDAY_SHORT_FR = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'] as const

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function formatHourMinute(hour: number, minute: number): string {
  return `${pad2(hour)}h${pad2(minute)}`
}

function getParisOffsetMinutes(referenceDate: Date): number {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: PARIS_TIMEZONE,
    timeZoneName: 'shortOffset',
  })
  const parts = formatter.formatToParts(referenceDate)
  const tzPart = parts.find((part) => part.type === 'timeZoneName')?.value ?? 'GMT+1'
  const match = tzPart.match(/GMT([+-])(\d{1,2})(?::?(\d{2}))?/i)
  if (!match) {
    return 60
  }
  const sign = match[1] === '-' ? -1 : 1
  const hours = Number.parseInt(match[2] ?? '1', 10)
  const minutes = Number.parseInt(match[3] ?? '0', 10)
  return sign * (hours * 60 + minutes)
}

function convertUtcSlotToParis(
  utcHour: number,
  utcMinute: number,
  offsetMinutes: number,
): { hour: number; minute: number; dayDelta: number } {
  const totalMinutes = utcHour * 60 + utcMinute + offsetMinutes
  const dayDelta = Math.floor(totalMinutes / 1440)
  const normalized = ((totalMinutes % 1440) + 1440) % 1440
  return {
    hour: Math.floor(normalized / 60),
    minute: normalized % 60,
    dayDelta,
  }
}

function parseIntList(field: string, min: number, max: number): number[] | null {
  const rawParts = field.split(',')
  const values: number[] = []
  for (const part of rawParts) {
    if (!/^\d+$/.test(part)) {
      return null
    }
    const num = Number.parseInt(part, 10)
    if (num < min || num > max) {
      return null
    }
    values.push(num)
  }
  return values.length > 0 ? values : null
}

function normalizeDow(dow: number): number {
  return dow === 7 ? 0 : dow
}

export function classifyCronCadence(schedule: string | null | undefined): CronCadence {
  const trimmed = (schedule ?? '').trim()
  if (!trimmed || trimmed === 'unknown') {
    return 'custom'
  }
  if (trimmed.toLowerCase() === 'manual') {
    return 'manual'
  }
  const fields = trimmed.split(/\s+/)
  if (fields.length !== 5) {
    return 'custom'
  }
  const [minField = '', hourField = '', domField = '', monthField = '', dowField = ''] = fields
  if (monthField !== '*') {
    return 'custom'
  }
  if (minField.startsWith('*/') || hourField === '*' || hourField.startsWith('*/')) {
    return 'frequent'
  }
  if (domField !== '*' && dowField === '*') {
    return 'monthly'
  }
  if (dowField !== '*' && domField === '*') {
    return 'weekly'
  }
  if (domField === '*' && dowField === '*') {
    return 'daily'
  }
  return 'custom'
}

export function getParisScheduleSlots(
  schedule: string | null | undefined,
  referenceDate = new Date(),
): CronScheduleSlot[] {
  const trimmed = (schedule ?? '').trim()
  const fields = trimmed.split(/\s+/)
  if (fields.length !== 5) {
    return []
  }

  const [minField = '', hourField = '', domField = '', monthField = '', dowField = ''] = fields
  if (monthField !== '*') {
    return []
  }

  const minutes = parseIntList(minField, 0, 59)
  const hours = parseIntList(hourField, 0, 23)
  if (!minutes || !hours) {
    return []
  }

  const offsetMinutes = getParisOffsetMinutes(referenceDate)
  const dows = dowField === '*' ? null : (parseIntList(dowField, 0, 7)?.map(normalizeDow) ?? null)
  const doms = domField === '*' ? null : parseIntList(domField, 1, 31)

  if (dowField !== '*' && !dows) {
    return []
  }
  if (domField !== '*' && !doms) {
    return []
  }

  const slots: CronScheduleSlot[] = []
  for (const h of hours) {
    for (const m of minutes) {
      const converted = convertUtcSlotToParis(h, m, offsetMinutes)
      if (dows) {
        for (const dow of dows) {
          const parisDow = (dow + converted.dayDelta + 7) % 7
          slots.push({
            hour: converted.hour,
            minute: converted.minute,
            dayOfWeek: parisDow,
            label: `${WEEKDAY_SHORT_FR[parisDow]} ${formatHourMinute(converted.hour, converted.minute)}`,
          })
        }
      } else if (doms) {
        for (const dom of doms) {
          const parisDom = Math.max(1, Math.min(31, dom + converted.dayDelta))
          slots.push({
            hour: converted.hour,
            minute: converted.minute,
            dayOfMonth: parisDom,
            label: `Le ${parisDom === 1 ? '1er' : parisDom} à ${formatHourMinute(converted.hour, converted.minute)}`,
          })
        }
      } else {
        slots.push({
          hour: converted.hour,
          minute: converted.minute,
          label: formatHourMinute(converted.hour, converted.minute),
        })
      }
    }
  }

  return slots.sort((a, b) => {
    const dayA = a.dayOfMonth ?? a.dayOfWeek ?? -1
    const dayB = b.dayOfMonth ?? b.dayOfWeek ?? -1
    if (dayA !== dayB) {
      return dayA - dayB
    }
    return a.hour * 60 + a.minute - (b.hour * 60 + b.minute)
  })
}

export function describeCronSchedule(
  schedule: string | null | undefined,
  referenceDate = new Date(),
): string {
  const trimmed = (schedule ?? '').trim()
  if (!trimmed || trimmed === 'unknown') {
    return 'Horaire non renseigné'
  }
  if (trimmed.toLowerCase() === 'manual') {
    return 'Déclenchement manuel'
  }

  const fields = trimmed.split(/\s+/)
  if (fields.length !== 5) {
    return `${trimmed} (UTC)`
  }

  const [minField = '', hourField = '', domField = '', monthField = '', dowField = ''] = fields

  const stepMinMatch = minField.match(/^\*\/(\d+)$/)
  if (
    stepMinMatch &&
    hourField === '*' &&
    domField === '*' &&
    monthField === '*' &&
    dowField === '*'
  ) {
    return `Toutes les ${stepMinMatch[1]} min`
  }

  const stepHourMatch = hourField.match(/^\*\/(\d+)$/)
  if (
    /^\d+$/.test(minField) &&
    stepHourMatch &&
    domField === '*' &&
    monthField === '*' &&
    dowField === '*'
  ) {
    const min = Number.parseInt(minField, 10)
    return min === 0
      ? `Toutes les ${stepHourMatch[1]} h`
      : `Toutes les ${stepHourMatch[1]} h (à :${pad2(min)})`
  }

  if (
    /^\d+$/.test(minField) &&
    hourField === '*' &&
    domField === '*' &&
    monthField === '*' &&
    dowField === '*'
  ) {
    return `Toutes les heures (à :${pad2(Number.parseInt(minField, 10))})`
  }

  const slots = getParisScheduleSlots(trimmed, referenceDate)
  if (slots.length === 0) {
    return `${trimmed} (UTC)`
  }

  const cadence = classifyCronCadence(trimmed)
  if (cadence === 'daily') {
    const times = Array.from(new Set(slots.map((slot) => formatHourMinute(slot.hour, slot.minute))))
    return `Tous les jours à ${times.join(', ')}`
  }

  if (cadence === 'weekly') {
    const byDay = new Map<number, string[]>()
    for (const slot of slots) {
      const dow = slot.dayOfWeek ?? 0
      const list = byDay.get(dow) ?? []
      const label = formatHourMinute(slot.hour, slot.minute)
      if (!list.includes(label)) {
        list.push(label)
      }
      byDay.set(dow, list)
    }
    const segments = Array.from(byDay.entries()).map(
      ([dow, times]) => `Chaque ${WEEKDAY_NAMES_FR[dow]} à ${times.join(', ')}`,
    )
    return segments.join(' · ')
  }

  if (cadence === 'monthly') {
    const byDom = new Map<number, string[]>()
    for (const slot of slots) {
      const dom = slot.dayOfMonth ?? 1
      const list = byDom.get(dom) ?? []
      const label = formatHourMinute(slot.hour, slot.minute)
      if (!list.includes(label)) {
        list.push(label)
      }
      byDom.set(dom, list)
    }
    const segments = Array.from(byDom.entries()).map(
      ([dom, times]) => `Le ${dom === 1 ? '1er' : dom} du mois à ${times.join(', ')}`,
    )
    return segments.join(' · ')
  }

  return `${trimmed} (UTC)`
}

export function resolveCronMetadata(
  jobName: string,
  options: {
    storedDescription?: string | null
    command?: string | null
    isInternal?: boolean
  } = {},
): CronJobMetadata {
  const normalized = jobName.trim().toLowerCase()
  const catalog = options.isInternal ? KNOWN_INTERNAL_TASK_CATALOG : KNOWN_VPS_CRON_CATALOG
  const match = catalog[normalized] ?? KNOWN_VPS_CRON_CATALOG[normalized]

  const category: CronCategory =
    match?.category ??
    (options.isInternal
      ? 'sentinel'
      : normalized.includes('backup') || normalized.includes('restore') || normalized.includes('dr')
        ? 'backup'
        : normalized.includes('security') || normalized.includes('scan')
          ? 'security'
          : normalized.includes('renovate') || normalized.includes('platform')
            ? 'dependencies'
            : normalized.includes('keepalive')
              ? 'keepalive'
              : normalized.includes('clean') || normalized.includes('prune')
                ? 'maintenance'
                : normalized.includes('report') || normalized.includes('watch')
                  ? 'reporting'
                  : 'data')

  const explicit = (options.storedDescription ?? '').trim()
  const fallbackDescription =
    match?.description ??
    (options.command && options.command !== 'unknown'
      ? `Exécute ${options.command}.`
      : `Tâche planifiée ${jobName}.`)

  return {
    description: explicit || fallbackDescription,
    category,
    categoryLabel: CRON_CATEGORY_LABELS[category],
  }
}
