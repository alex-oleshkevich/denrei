const MS_PER_MINUTE = 60_000
const MINUTES_PER_HOUR = 60
const HOURS_PER_DAY = 24
const DAYS_PER_WEEK = 7
const DAYS_BEFORE_DATE = 35
const COMPACT_DAYS_BEFORE_DATE = 28

const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" })

export const formatDate = (iso: string) => shortDate.format(new Date(iso))

const dayFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" })

/** "2026-12-20" to "Dec 20, 2026": a calendar day, never shifted by the time zone. */
export const formatDay = (day: string) => dayFormat.format(new Date(`${day}T00:00:00Z`))

/** Today's calendar day in the user's time zone, "2026-12-20". */
export const localToday = () => new Date().toLocaleDateString("en-CA")

function elapsed(iso: string) {
    const minutes = Math.floor(Math.max(0, Date.now() - Date.parse(iso)) / MS_PER_MINUTE)
    const hours = Math.floor(minutes / MINUTES_PER_HOUR)
    return { minutes, hours, days: Math.floor(hours / HOURS_PER_DAY) }
}

/** "just now", "5m ago", "3h ago", "2d ago", "1w ago", then "on Dec 5". */
export function ago(iso: string): string {
    const { minutes, hours, days } = elapsed(iso)
    if (minutes < 1) return "just now"
    if (minutes < MINUTES_PER_HOUR) return `${minutes}m ago`
    if (hours < HOURS_PER_DAY) return `${hours}h ago`
    if (days < DAYS_PER_WEEK) return `${days}d ago`
    if (days < DAYS_BEFORE_DATE) return `${Math.floor(days / DAYS_PER_WEEK)}w ago`
    return `on ${formatDate(iso)}`
}

export function compactAgo(iso: string): string {
    const { minutes, hours, days } = elapsed(iso)
    if (minutes < 1) return "now"
    if (minutes < MINUTES_PER_HOUR) return `${minutes}m`
    if (hours < HOURS_PER_DAY) return `${hours}h`
    if (days < COMPACT_DAYS_BEFORE_DATE) return `${days}d`
    return formatDate(iso)
}

const SECONDS_PER_MINUTE = 60
const MS_PER_SECOND = 1000

/** "45s", "1m 3s", "2h 5m". */
export function duration(ms: number): string {
    const totalSeconds = Math.max(0, Math.floor(ms / MS_PER_SECOND))
    const hours = Math.floor(totalSeconds / (SECONDS_PER_MINUTE * MINUTES_PER_HOUR))
    const minutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE) % MINUTES_PER_HOUR
    const seconds = totalSeconds % SECONDS_PER_MINUTE
    if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`
    if (minutes > 0) return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`
    return `${seconds}s`
}
