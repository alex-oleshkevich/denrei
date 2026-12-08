import { addDays, format, startOfDay } from "date-fns"
import { useState } from "react"
import { expect, fn, screen, waitFor } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { INTERACTION_BUDGET_MS, p95ToFrameReady, press } from "../../../test/perf"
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

const findInput = () => screen.findByPlaceholderText(/next friday/)

export const OpenWithoutDate = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button"))
        await findInput()
        await expect(screen.queryByRole("option", { name: /Remove start date/ })).toBeNull()
        await waitFor(() => expect(screen.getByRole("option", { name: /^Today/ })).toBeVisible())
    },
})

export const OpenWithDate = meta.story({
    args: { value: iso(addDays(today, 1)) },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button"))
        await findInput()
        await expect(screen.getByRole("option", { name: /^Tomorrow/ })).toHaveAttribute("data-checked", "true")
        await waitFor(() => expect(screen.getByRole("option", { name: /Remove start date/ })).toBeVisible())
    },
})

export const TypedTextParses = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button"))
        const input = await findInput()
        await userEvent.type(input, "next friday")
        await waitFor(() => expect(screen.getAllByRole("option")[0]).toHaveTextContent(/^Friday, /))
        await userEvent.keyboard("{Enter}")
        await expect(args.onChange).toHaveBeenCalledWith(expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/))
    },
})

export const TypedTextDoesNotParse = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button"))
        const input = await findInput()
        await userEvent.type(input, "blorp")
        await expect(await screen.findByText("Can’t read “blorp” as a date")).toBeVisible()
        await expect(screen.queryAllByRole("option")).toHaveLength(0)
        await userEvent.keyboard("{Enter}")
        await expect(args.onChange).not.toHaveBeenCalled()
    },
})

export const PickQuickRow = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button"))
        await findInput()
        await userEvent.click(screen.getByRole("option", { name: /^Tomorrow/ }))
        await expect(args.onChange).toHaveBeenCalledWith(iso(addDays(today, 1)))
        await waitFor(() => expect(screen.queryByPlaceholderText(/next friday/)).toBeNull())
    },
})

export const ClearDate = meta.story({
    args: { value: iso(today) },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button"))
        await findInput()
        await userEvent.click(screen.getByRole("option", { name: /Remove start date/ }))
        await expect(args.onChange).toHaveBeenCalledWith(undefined)
        await waitFor(() => expect(screen.queryByPlaceholderText(/next friday/)).toBeNull())
    },
})

export const PickCalendarDay = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button"))
        await findInput()
        await userEvent.click(screen.getByRole("button", { name: /^\d{1,2} \w+ \d{4}, \w+, today/ }))
        await expect(args.onChange).toHaveBeenCalledWith(iso(today))
    },
})

export const Dark = meta.story({ ...OpenWithDate.input, globals: { theme: "dark" } })

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button")
        const p95 = await p95ToFrameReady({
            prepare: async () => {
                if (!screen.queryByPlaceholderText(/next friday/)) return
                press(trigger)
                await waitFor(() => expect(screen.queryByPlaceholderText(/next friday/)).toBeNull())
            },
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
