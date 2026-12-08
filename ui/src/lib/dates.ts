const MS_PER_MINUTE = 60_000
const MINUTES_PER_HOUR = 60
const HOURS_PER_DAY = 24
const DAYS_PER_WEEK = 7
const DAYS_BEFORE_DATE = 35

const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" })

export const formatDate = (iso: string) => shortDate.format(new Date(iso))

/** "just now", "5m ago", "3h ago", "2d ago", "1w ago", then "on Dec 5". */
export function ago(iso: string): string {
    const minutes = Math.floor(Math.max(0, Date.now() - Date.parse(iso)) / MS_PER_MINUTE)
    if (minutes < 1) return "just now"
    if (minutes < MINUTES_PER_HOUR) return `${minutes}m ago`
    const hours = Math.floor(minutes / MINUTES_PER_HOUR)
    if (hours < HOURS_PER_DAY) return `${hours}h ago`
    const days = Math.floor(hours / HOURS_PER_DAY)
    if (days < DAYS_PER_WEEK) return `${days}d ago`
    if (days < DAYS_BEFORE_DATE) return `${Math.floor(days / DAYS_PER_WEEK)}w ago`
    return `on ${formatDate(iso)}`
}
