import { useState } from "react"
import { fn } from "storybook/test"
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
            <div className="flex h-[420px] justify-end">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const Customized = meta.story({
    args: { search: { groupBy: "priority", orderBy: "created", completed: false, hide: ["updated"] } },
})

export const GroupedByAppWithReleaseHidden = meta.story({
    args: { search: { groupBy: "app", hide: ["release"] } },
})

export const ChangingOptions = meta.story({})

export const HasNoLayoutRow = meta.story({})
