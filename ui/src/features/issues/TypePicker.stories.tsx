import { Button } from "@denrei/kit/components/ui/button"
import { useState } from "react"
import { expect, fn, screen, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { TYPE_LABELS, TypeIcon } from "./issue-icons"
import { TypePicker, type TypePickerProps } from "./TypePicker"

function Stateful(args: TypePickerProps) {
    const [value, setValue] = useState(args.value)
    return (
        <TypePicker
            {...args}
            value={value}
            onChange={(next) => {
                args.onChange(next)
                setValue(next)
            }}
        >
            <Button variant="outline">
                {value ? <TypeIcon type={value} /> : null}
                {value ? TYPE_LABELS[value] : "Type"}
            </Button>
        </TypePicker>
    )
}

const meta = preview.meta({
    title: "Blocks/Issues/Type picker",
    tags: ["autodocs"],
    component: TypePicker,
    args: { value: "task", onChange: fn(), children: <button type="button">Type</button> },
    parameters: { layout: "padded" },
    render: (args) => <Stateful {...args} />,
})

export const Default = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: /Task/ }))
        await userEvent.click(await screen.findByRole("option", { name: /Bug/ }))
        await expect(args.onChange).toHaveBeenCalledWith("bug")
        await waitFor(() =>
            expect(canvas.getByRole("button", { name: /Bug/ })).toHaveAttribute("aria-expanded", "false"),
        )
    },
})

export const NoTypeYet = meta.story({
    args: { value: undefined },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Type" }))
        await expect(await screen.findByRole("option", { name: /Task/ })).toHaveAttribute("aria-selected", "false")
    },
})

export const Open = meta.story({
    args: { open: true },
    parameters: { docs: { story: { inline: false, iframeHeight: "200px" } } },
    play: async () => {
        await expect(await screen.findByRole("option", { name: /Task/ })).toHaveAttribute("aria-selected", "true")
    },
})

export const OpenDark = meta.story({ ...Open.input, globals: { theme: "dark" } })
