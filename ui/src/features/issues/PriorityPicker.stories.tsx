import { Button } from "@denrei/kit/components/ui/button"
import { useState } from "react"
import { expect, fn, screen, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PRIORITY_LABELS, PriorityIcon } from "./issue-icons"
import { PriorityPicker, type PriorityPickerProps } from "./PriorityPicker"

function Stateful(args: PriorityPickerProps) {
    const [value, setValue] = useState(args.value)
    return (
        <PriorityPicker
            {...args}
            value={value}
            onChange={(next) => {
                args.onChange(next)
                setValue(next)
            }}
        >
            <Button variant="outline">
                <PriorityIcon priority={value} />
                {PRIORITY_LABELS[value]}
            </Button>
        </PriorityPicker>
    )
}

const meta = preview.meta({
    title: "Blocks/Issues/Priority picker",
    tags: ["autodocs"],
    component: PriorityPicker,
    args: { value: 3, onChange: fn(), children: <button type="button">Priority</button> },
    parameters: { layout: "padded" },
    render: (args) => <Stateful {...args} />,
})

export const Default = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: /Medium/ }))
        await userEvent.click(await screen.findByRole("option", { name: /Urgent/ }))
        await expect(args.onChange).toHaveBeenCalledWith(1)
        await waitFor(() =>
            expect(canvas.getByRole("button", { name: /Urgent/ })).toHaveAttribute("aria-expanded", "false"),
        )
    },
})

export const NumberKeys = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: /Medium/ }))
        await waitFor(() => expect(screen.getByRole("option", { selected: true })).toBeVisible())
        await userEvent.keyboard("0")
        await expect(args.onChange).toHaveBeenLastCalledWith(0)
    },
})

export const Open = meta.story({
    args: { open: true, value: 1 },
    parameters: { docs: { story: { inline: false, iframeHeight: "320px" } } },
    play: async () => {
        await expect(await screen.findByRole("option", { name: /Urgent/ })).toHaveAttribute("aria-selected", "true")
    },
})

export const OpenDark = meta.story({ ...Open.input, globals: { theme: "dark" } })
