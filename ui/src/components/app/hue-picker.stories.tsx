import { useState } from "react"
import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { HuePicker } from "./hue-picker"
import type { Hue } from "./initial-mark"

const meta = preview.meta({
    component: HuePicker,
    title: "Components/Hue picker",
    tags: ["autodocs"],
    args: { value: "indigo", onChange: () => {} },
    render: function Render(args) {
        const [value, setValue] = useState<Hue>(args.value)
        return <HuePicker {...args} value={value} onChange={setValue} />
    },
})

export const Default = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("radio", { name: "teal" }))
        await expect(canvas.getByRole("radio", { name: "teal" })).toBeChecked()
    },
})
