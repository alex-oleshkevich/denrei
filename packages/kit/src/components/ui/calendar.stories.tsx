import preview from "../../../.storybook/preview"
import { labelDayButton } from "../../lib/day-label"
import { Calendar } from "./calendar"

const december = new Date(2026, 11, 1)

const meta = preview.meta({
    title: "Primitives/Calendar",
    tags: ["autodocs"],
    component: Calendar,
    args: { mode: "single", weekStartsOn: 1, labels: { labelDayButton }, defaultMonth: december },
})

export const NoSelection = meta.story({})

export const SelectedDay = meta.story({
    args: { selected: new Date(2026, 11, 15) },
})

export const TodayMarked = meta.story({
    args: { defaultMonth: undefined },
})

export const Dark = meta.story({ ...SelectedDay.input, globals: { theme: "dark" } })
