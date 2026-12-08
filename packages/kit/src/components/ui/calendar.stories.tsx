import { expect } from "storybook/test"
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

export const NoSelection = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: /^15 December 2026, Tuesday$/ })).toBeVisible()
    },
})

export const SelectedDay = meta.story({
    args: { selected: new Date(2026, 11, 15) },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: /15.*selected/ })).toBeVisible()
    },
})

export const TodayMarked = meta.story({
    args: { defaultMonth: undefined },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: /today/i })).toBeVisible()
    },
})

export const Dark = meta.story({ ...SelectedDay.input, globals: { theme: "dark" } })
