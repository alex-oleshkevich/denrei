import { addDays, format, startOfDay } from "date-fns"
import { useState } from "react"
import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { Button } from "../../ui/button"
import { DatePicker, type DatePickerProps } from "./DatePicker"

const iso = (date: Date) => format(date, "yyyy-MM-dd")
const today = startOfDay(new Date())

function Stateful(args: DatePickerProps) {
    const [value, setValue] = useState(args.value)
    return (
        <DatePicker
            {...args}
            value={value}
            onChange={(next) => {
                args.onChange(next)
                setValue(next)
            }}
        >
            <Button variant="outline">{value ?? "Start date"}</Button>
        </DatePicker>
    )
}

const meta = preview.meta({
    title: "Components/Date picker",
    tags: ["autodocs"],
    component: DatePicker,
    args: { value: undefined, onChange: fn(), clearLabel: "Remove start date", children: <button type="button" /> },
    parameters: { layout: "padded" },
    render: (args) => <Stateful {...args} />,
})

export const OpenWithoutDate = meta.story({})

export const OpenWithDate = meta.story({
    args: { value: iso(addDays(today, 1)) },
})

export const TypedTextParses = meta.story({})

export const TypedTextDoesNotParse = meta.story({})

export const PickQuickRow = meta.story({})

export const ClearDate = meta.story({
    args: { value: iso(today) },
})

export const PickCalendarDay = meta.story({})

export const Dark = meta.story({ ...OpenWithDate.input, globals: { theme: "dark" } })

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
})

/** Below 768 px the picker opens as a bottom sheet and the field waits for a tap. */
export const OpenMobile = meta.story({
    args: { open: true, value: iso(addDays(today, 1)) },
    parameters: { layout: "fullscreen" },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})
