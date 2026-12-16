import { Button } from "@denrei/kit/components/ui/button"
import { useState } from "react"
import { fn } from "storybook/test"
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

export const Default = meta.story({})

export const NoTypeYet = meta.story({
    args: { value: undefined },
})

export const Open = meta.story({
    args: { open: true },
    parameters: { docs: { story: { inline: false, iframeHeight: "200px" } } },
})

export const OpenDark = meta.story({ ...Open.input, globals: { theme: "dark" } })
