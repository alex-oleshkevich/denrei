const dayFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium" })

/** "2026-12-20" to "Dec 20, 2026", read as a calendar day in any time zone. */
export const formatDay = (day: string) => dayFormat.format(new Date(`${day}T00:00:00`))
