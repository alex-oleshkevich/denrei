import { useState } from "react"
import { expect, fn, screen } from "storybook/test"
import preview from "../../../.storybook/preview"
import { DisplayOptions, type DisplayOptionsProps } from "./DisplayOptions"

function Stateful({ search, onChange }: DisplayOptionsProps) {
    const [current, setCurrent] = useState(search)
    return (
        <DisplayOptions
            search={current}
            onChange={(next) => {
                onChange(next)
                setCurrent(next)
            }}
        />
    )
}

const meta = preview.meta({
    title: "Blocks/Issues/Display options",
    tags: ["autodocs"],
    component: DisplayOptions,
    args: { search: {}, onChange: fn() },
    render: (args) => <Stateful {...args} />,
    decorators: [
        (Story) => (
            <div className="flex h-[360px] justify-end">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Display options" }))
    },
})

export const Customized = meta.story({
    args: { search: { groupBy: "priority", orderBy: "created", completed: false, hide: ["updated"] } },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Display options" }))
    },
})

export const ChangingOptions = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Display options" }))
        await userEvent.click(await screen.findByRole("button", { name: /^Grouping:/ }))
        await userEvent.click(await screen.findByRole("option", { name: "Priority" }))
        await expect(args.onChange).toHaveBeenLastCalledWith({ groupBy: "priority" })
    },
})

export const HasNoLayoutRow = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Display options" }))
        await expect(await screen.findByRole("button", { name: "Grouping: Status" })).toBeInTheDocument()
        await expect(screen.queryByRole("button", { name: /^Layout:/ })).not.toBeInTheDocument()
    },
})
