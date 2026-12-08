import { format } from "date-fns"
import type { Labels } from "react-day-picker"

export const labelDayButton: Labels["labelDayButton"] = (date, modifiers) =>
    `${format(date, "d MMMM yyyy, EEEE")}${modifiers.today ? ", today" : ""}${modifiers.selected ? ", selected" : ""}`
