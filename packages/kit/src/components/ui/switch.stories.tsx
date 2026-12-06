import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Switch } from "./switch"

const meta = preview.meta({
    component: Switch,
    title: "Primitives/Switch",
    tags: ["autodocs"],
    render: (args) => (
        // biome-ignore lint/a11y/noLabelWithoutControl: Base UI Switch renders the control inside the label
        <label className="flex items-center gap-2 text-ui">
            <Switch {...args} />
            Create more
        </label>
    ),
})

export const Default = meta.story({
    play: async ({ canvas, userEvent }) => {
        const toggle = canvas.getByRole("switch", { name: "Create more" })
        await expect(toggle).not.toBeChecked()
        await userEvent.click(toggle)
        await expect(toggle).toBeChecked()
    },
})

export const Small = meta.story({ args: { size: "sm", defaultChecked: true } })

export const Disabled = meta.story({ args: { disabled: true } })
