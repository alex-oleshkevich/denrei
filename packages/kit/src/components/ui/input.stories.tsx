import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Input } from "./input"

const meta = preview.meta({
    component: Input,
    title: "Primitives/Input",
    tags: ["autodocs"],
    args: { "aria-label": "Issue title", placeholder: "Issue title", onChange: fn() },
})

export const Default = meta.story({})

export const Filled = meta.story({ args: { defaultValue: "Crash when saving a draft offline" } })

export const Invalid = meta.story({ args: { "aria-invalid": true, defaultValue: "x" } })

export const States = meta.story({
    parameters: { pseudo: { hover: "#state-hover", focusVisible: "#state-focus", active: "#state-active" } },
    render: (args) => (
        <div className="flex flex-wrap items-center gap-2">
            <Input {...args} id="state-hover" aria-label="Hover" placeholder="Hover" />
            <Input {...args} id="state-focus" aria-label="Focus visible" placeholder="Focus visible" />
            <Input {...args} id="state-active" aria-label="Active" placeholder="Active" />
        </div>
    ),
})

export const Disabled = meta.story({
    args: { disabled: true, defaultValue: "Read only" },
})
