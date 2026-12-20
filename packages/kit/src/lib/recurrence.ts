import { format, parseISO } from "date-fns"
import { enUS } from "date-fns/locale"

export type Weekday = "MO" | "TU" | "WE" | "TH" | "FR" | "SA" | "SU"

export type Recurrence = {
    unit: "hour" | "day" | "week" | "month"
    interval: number
    minute: number
    hour: number
    weekdays: Weekday[]
    monthly: { kind: "day"; day: number } | { kind: "nth"; nth: 1 | 2 | 3 | 4 | -1; weekday: Weekday }
    end: { kind: "never" } | { kind: "count"; count: number } | { kind: "until"; date: string }
}

export const weekdayNames: { value: Weekday; short: string; name: string }[] = [
    { value: "MO", short: "Mon", name: "Monday" },
    { value: "TU", short: "Tue", name: "Tuesday" },
    { value: "WE", short: "Wed", name: "Wednesday" },
    { value: "TH", short: "Thu", name: "Thursday" },
    { value: "FR", short: "Fri", name: "Friday" },
    { value: "SA", short: "Sat", name: "Saturday" },
    { value: "SU", short: "Sun", name: "Sunday" },
]

export const ordinalNames: { value: 1 | 2 | 3 | 4 | -1; label: string }[] = [
    { value: 1, label: "first" },
    { value: 2, label: "second" },
    { value: 3, label: "third" },
    { value: 4, label: "fourth" },
    { value: -1, label: "last" },
]

const FREQUENCIES = { hour: "HOURLY", day: "DAILY", week: "WEEKLY", month: "MONTHLY" } as const

const WORK_WEEK = "MO,TU,WE,TH,FR"

export const defaultRecurrence: Recurrence = {
    unit: "day",
    interval: 1,
    minute: 0,
    hour: 9,
    weekdays: ["MO"],
    monthly: { kind: "day", day: 1 },
    end: { kind: "never" },
}

export const recurrencePresets: { label: string; recurrence: Recurrence }[] = [
    { label: "Every hour", recurrence: { ...defaultRecurrence, unit: "hour" } },
    { label: "Every day at 9:00", recurrence: defaultRecurrence },
    {
        label: "Every weekday at 9:00",
        recurrence: { ...defaultRecurrence, unit: "week", weekdays: ["MO", "TU", "WE", "TH", "FR"] },
    },
    { label: "Every week on Monday at 9:00", recurrence: { ...defaultRecurrence, unit: "week" } },
    { label: "Every month on the 1st at 9:00", recurrence: { ...defaultRecurrence, unit: "month" } },
]

export function toRRule(recurrence: Recurrence): string {
    const { unit, interval, monthly, end } = recurrence
    const parts = [`FREQ=${FREQUENCIES[unit]}`]
    if (interval !== 1) parts.push(`INTERVAL=${interval}`)
    if (unit === "week") parts.push(`BYDAY=${recurrence.weekdays.join(",")}`)
    if (unit === "month" && monthly.kind === "nth") parts.push(`BYDAY=${monthly.weekday}`, `BYSETPOS=${monthly.nth}`)
    if (unit === "month" && monthly.kind === "day") parts.push(`BYMONTHDAY=${monthly.day}`)
    if (unit !== "hour") parts.push(`BYHOUR=${recurrence.hour}`)
    parts.push(`BYMINUTE=${recurrence.minute}`)
    if (end.kind === "count") parts.push(`COUNT=${end.count}`)
    if (end.kind === "until") parts.push(`UNTIL=${end.date.replaceAll("-", "")}`)
    return parts.join(";")
}

// Total over the server's subset (docs/plans/loops.md, Rules); a part outside it falls back to the default.
export function fromRRule(rule: string): Recurrence {
    const parts = new Map(rule.split(";").map((part) => part.split("=") as [string, string]))
    const number = (key: string, fallback: number) => Number(parts.get(key) ?? fallback)
    const frequency = parts.get("FREQ")
    const unit = (Object.keys(FREQUENCIES) as Recurrence["unit"][]).find((key) => FREQUENCIES[key] === frequency)
    const byDay = parts.get("BYDAY")?.split(",") as Weekday[] | undefined
    const nthWeekday = byDay?.[0]
    const until = parts.get("UNTIL")
    const count = parts.get("COUNT")
    return {
        unit: unit ?? defaultRecurrence.unit,
        interval: number("INTERVAL", 1),
        minute: number("BYMINUTE", defaultRecurrence.minute),
        hour: number("BYHOUR", defaultRecurrence.hour),
        weekdays: unit === "week" && byDay ? byDay : defaultRecurrence.weekdays,
        monthly:
            unit === "month" && nthWeekday
                ? { kind: "nth", nth: number("BYSETPOS", 1) as 1 | 2 | 3 | 4 | -1, weekday: nthWeekday }
                : { kind: "day", day: number("BYMONTHDAY", 1) },
        end: until
            ? { kind: "until", date: `${until.slice(0, 4)}-${until.slice(4, 6)}-${until.slice(6, 8)}` }
            : count
              ? { kind: "count", count: Number(count) }
              : { kind: "never" },
    }
}

const dayName = (weekday: Weekday) => weekdayNames.find((day) => day.value === weekday)?.name ?? weekday
const shortName = (weekday: Weekday) => weekdayNames.find((day) => day.value === weekday)?.short ?? weekday

const listFormat = new Intl.ListFormat("en-GB")

function every(interval: number, unit: string): string {
    return interval === 1 ? `Every ${unit}` : `Every ${interval} ${unit}s`
}

export function describeRecurrence(recurrence: Recurrence): string {
    const { unit, interval, minute, hour, monthly, end } = recurrence
    const minutes = String(minute).padStart(2, "0")
    const at = `at ${hour}:${minutes}`
    let text: string
    if (unit === "hour" && interval === 1 && minute === 0) text = "Every hour"
    else if (unit === "hour") text = `${every(interval, "hour")} at :${minutes}`
    else if (unit === "day") text = `${every(interval, "day")} ${at}`
    else if (unit === "week" && interval === 1 && recurrence.weekdays.join(",") === WORK_WEEK)
        text = `Every weekday ${at}`
    else if (unit === "week") {
        const days = recurrence.weekdays
        const names = days.map(days.length === 1 ? dayName : shortName)
        text = days.length
            ? `${every(interval, "week")} on ${listFormat.format(names)} ${at}`
            : `${every(interval, "week")} ${at}`
    } else if (monthly.kind === "day")
        text = `${every(interval, "month")} on the ${enUS.localize.ordinalNumber(monthly.day)} ${at}`
    else {
        const nth = ordinalNames.find((option) => option.value === monthly.nth)?.label
        text = `${every(interval, "month")} on the ${nth} ${dayName(monthly.weekday)} ${at}`
    }
    if (end.kind === "count") return `${text}, ${end.count === 1 ? "once" : `${end.count} times`}`
    if (end.kind === "until") return `${text}, until ${format(parseISO(end.date), "d MMM yyyy")}`
    return text
}

export const todayIn = (timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date())

export function formatRunTime(run: Date, timeZone: string, withYear = false): string {
    return new Intl.DateTimeFormat("en-GB", {
        timeZone,
        weekday: "short",
        day: "numeric",
        month: "short",
        year: withYear ? "numeric" : undefined,
        hour: "numeric",
        minute: "2-digit",
        hourCycle: "h23",
    }).format(run)
}
