import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { DateField } from "./date-field"

const meta = preview.meta({
    title: "Components/Date field",
    tags: ["autodocs"],
    component: DateField,
    args: { label: "Due date", value: "2026-12-20", onChange: fn(), clearLabel: "Reset to today" },
})

export const Default = meta.story({})

export const NoDate = meta.story({ args: { value: undefined, clearLabel: "Remove due date" } })

export const WithHint = meta.story({ args: { hint: "Defaults to today." } })

export const ErrorState = meta.story({
    name: "Error",
    args: { error: "The date can be at most one day after today." },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
