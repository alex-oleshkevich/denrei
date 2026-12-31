import { useState } from "react"
import preview from "../../../.storybook/preview"
import { HuePicker } from "./hue-picker"
import type { Hue } from "./initial-mark"

const meta = preview.meta({
    component: HuePicker,
    title: "Components/Hue picker",
    tags: ["autodocs"],
    args: { value: "indigo", onChange: () => {} },
    render: function Render(args) {
        const [value, setValue] = useState<Hue | undefined>(args.value)
        return <HuePicker {...args} value={value} onChange={setValue} />
    },
})

export const Default = meta.story({})

export const NothingPicked = meta.story({ args: { value: undefined } })
