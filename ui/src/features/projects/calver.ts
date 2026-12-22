const MS_PER_WEEK = 604_800_000
const DATE_TOKENS = /YYYY|YY|MM|DD|WW/g

const twoDigits = (value: number) => String(value).padStart(2, "0")

// The Thursday of an ISO week lies in the year the week belongs to.
function isoThursday(day: Date) {
    const thursday = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()))
    thursday.setUTCDate(thursday.getUTCDate() + 4 - (thursday.getUTCDay() || 7))
    return thursday
}

function isoWeek(day: Date) {
    const thursday = isoThursday(day)
    return Math.floor((thursday.getTime() - Date.UTC(thursday.getUTCFullYear(), 0, 1)) / MS_PER_WEEK) + 1
}

/** The server's CalVer suggestion for a release dated today (UTC); undefined while the format is incomplete. */
export function nextCalverVersion(format: string, today: Date, versions: readonly string[]) {
    const [head, tail, ...more] = format.split("PATCH")
    if (head === undefined || tail === undefined || more.length > 0 || !format.match(DATE_TOKENS)) return undefined

    const yearOf = format.includes("WW") && !format.includes("MM") ? isoThursday(today) : today
    const year = String(yearOf.getUTCFullYear())
    const values: Record<string, string> = {
        YYYY: year,
        YY: year.slice(-2),
        MM: twoDigits(today.getUTCMonth() + 1),
        DD: twoDigits(today.getUTCDate()),
        WW: twoDigits(isoWeek(today)),
    }
    const dated = (part: string) => part.replace(DATE_TOKENS, (token) => values[token] ?? token)
    const prefix = dated(head)
    const suffix = dated(tail)
    const patches = versions
        .filter((version) => version.startsWith(prefix) && version.endsWith(suffix))
        .map((version) => Number(version.slice(prefix.length, version.length - suffix.length)))
        .filter(Number.isInteger)
    return `${prefix}${Math.max(0, ...patches) + 1}${suffix}`
}
