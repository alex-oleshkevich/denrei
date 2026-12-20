import { formatISO } from "date-fns"

const dayFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" })
const shortDayFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" })

const utcMidnight = (day: string) => new Date(`${day}T00:00:00Z`)

/** "2026-12-20" to "Dec 20, 2026": a calendar day, never shifted by the time zone. */
export const formatDay = (day: string) => dayFormat.format(utcMidnight(day))

/** "2026-12-20" to "Dec 20". */
export const formatShortDay = (day: string) => shortDayFormat.format(utcMidnight(day))

/** A date's calendar day in the user's time zone, "2026-12-20". */
export const localDay = (date: Date) => formatISO(date, { representation: "date" })

export const localToday = () => localDay(new Date())
