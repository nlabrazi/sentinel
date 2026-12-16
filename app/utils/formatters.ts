export function shortSha(sha: string | null | undefined): string {
  if (!sha) {
    return '—'
  }
  return sha.slice(0, 7)
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) {
    return '—'
  }
  if (seconds < 60) {
    return `${seconds}s`
  }
  const mins = Math.floor(seconds / 60)
  const secs = seconds % 60
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`
}

export function formatRelativeTime(isoDate: string | null | undefined, now = new Date()): string {
  if (!isoDate) {
    return 'Jamais'
  }
  const parsed = new Date(isoDate)
  if (Number.isNaN(parsed.getTime())) {
    return 'Inconnu'
  }
  const diffSeconds = Math.floor((now.getTime() - parsed.getTime()) / 1000)
  if (diffSeconds < 60) {
    return "à l'instant"
  }
  const diffMinutes = Math.floor(diffSeconds / 60)
  if (diffMinutes < 60) {
    return `il y a ${diffMinutes} min`
  }
  const diffHours = Math.floor(diffMinutes / 60)
  if (diffHours < 24) {
    return `il y a ${diffHours} h`
  }
  const diffDays = Math.floor(diffHours / 24)
  return `il y a ${diffDays} j`
}

export function formatFutureRelativeTime(
  isoDate: string | null | undefined,
  now = new Date(),
): string {
  if (!isoDate) {
    return '—'
  }
  const parsed = new Date(isoDate)
  if (Number.isNaN(parsed.getTime())) {
    return '—'
  }
  const diffSeconds = Math.floor((parsed.getTime() - now.getTime()) / 1000)
  if (diffSeconds <= 60) {
    return 'imminent'
  }
  const diffMinutes = Math.floor(diffSeconds / 60)
  if (diffMinutes < 60) {
    return `dans ${diffMinutes} min`
  }
  const diffHours = Math.floor(diffMinutes / 60)
  if (diffHours < 24) {
    const remMins = diffMinutes % 60
    return remMins > 0 && diffHours < 6 ? `dans ${diffHours} h ${remMins}` : `dans ${diffHours} h`
  }
  const diffDays = Math.floor(diffHours / 24)
  return `dans ${diffDays} j`
}

export function formatParisDateTime(isoDate: string | null | undefined): string {
  if (!isoDate) {
    return '—'
  }
  const parsed = new Date(isoDate)
  if (Number.isNaN(parsed.getTime())) {
    return '—'
  }
  const formatter = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
  return formatter.format(parsed).replace(':', 'h')
}
