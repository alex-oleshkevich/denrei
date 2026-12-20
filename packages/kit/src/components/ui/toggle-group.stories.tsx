import preview from "../../../.storybook/preview"
import { ToggleGroup, ToggleGroupItem } from "./toggle-group"

const days = [
    { value: "MO", label: "Mo", name: "Monday" },
    { value: "TU", label: "Tu", name: "Tuesday" },
    { value: "WE", label: "We", name: "Wednesday" },
    { value: "TH", label: "Th", name: "Thursday" },
    { value: "FR", label: "Fr", name: "Friday" },
    { value: "SA", label: "Sa", name: "Saturday" },
    { value: "SU", label: "Su", name: "Sunday" },
]

const meta = preview.meta({
    component: ToggleGroup,
    title: "Primitives/Toggle group",
    tags: ["autodocs"],
    args: { multiple: true, defaultValue: ["MO", "WE"], "aria-label": "Days of the week" },
    render: (args) => (
        <ToggleGroup {...args}>
            {days.map((day) => (
                <ToggleGroupItem key={day.value} value={day.value} aria-label={day.name}>
                    {day.label}
                </ToggleGroupItem>
            ))}
        </ToggleGroup>
    ),
})

export const Default = meta.story({})

export const Outline = meta.story({ args: { variant: "outline" } })

export const Small = meta.story({ args: { variant: "outline", size: "sm" } })

export const Joined = meta.story({ args: { variant: "outline", spacing: 0 } })

export const NonePressed = meta.story({ args: { variant: "outline", defaultValue: [] } })

export const SingleChoice = meta.story({ args: { variant: "outline", multiple: false, defaultValue: ["FR"] } })

export const Disabled = meta.story({ args: { variant: "outline", disabled: true } })

export const Dark = meta.story({ args: { variant: "outline", size: "sm" }, globals: { theme: "dark" } })
