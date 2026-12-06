import { Button } from "@denrei/kit/components/ui/button"
import { useState } from "react"
import { expect, fn, screen, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { StatusIcon } from "./issue-icons"
import { StatusPicker, type StatusPickerProps, type StatusPickerStatus } from "./StatusPicker"

const statuses: StatusPickerStatus[] = [
    { id: "s1", name: "Backlog", category: "backlog" },
    { id: "s2", name: "Todo", category: "unstarted" },
    { id: "s3", name: "In Progress", category: "started" },
    { id: "s4", name: "Done", category: "completed" },
    { id: "s5", name: "Canceled", category: "canceled" },
    { id: "s6", name: "Duplicate", category: "duplicate" },
]

function Stateful(args: StatusPickerProps) {
    const [value, setValue] = useState(args.value)
    const current = statuses.find((status) => status.id === value)
    return (
        <StatusPicker
            {...args}
            value={value}
            onChange={(next) => {
                args.onChange(next)
                setValue(next)
            }}
        >
            <Button variant="outline">
                <StatusIcon status={current} />
                {current?.name}
            </Button>
        </StatusPicker>
    )
}

const meta = preview.meta({
    title: "Blocks/Issues/Status picker",
    tags: ["autodocs"],
    component: StatusPicker,
    args: { value: "s2", statuses, onChange: fn(), children: <button type="button">Status</button> },
    parameters: { layout: "padded" },
    render: (args) => <Stateful {...args} />,
})

export const Default = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: /Todo/ }))
        await waitFor(() => expect(screen.getByRole("option", { selected: true })).toBeVisible())
        await userEvent.keyboard("4")
        await expect(args.onChange).toHaveBeenCalledWith("s4")
        await waitFor(() =>
            expect(canvas.getByRole("button", { name: /Done/ })).toHaveAttribute("aria-expanded", "false"),
        )
    },
})

export const Open = meta.story({
    args: { open: true },
    parameters: { docs: { story: { inline: false, iframeHeight: "360px" } } },
    play: async () => {
        await expect(await screen.findByRole("option", { name: /Todo/ })).toHaveAttribute("aria-selected", "true")
    },
})

export const OpenDark = meta.story({ ...Open.input, globals: { theme: "dark" } })
