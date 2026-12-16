import preview from "../../../.storybook/preview"
import { TextField } from "./auth-fields"

const meta = preview.meta({
    component: TextField,
    title: "Components/Auth fields",
    tags: ["autodocs"],
    args: { label: "Email" },
    decorators: [
        (Story) => (
            <div className="max-w-sm">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({
    args: { type: "email", placeholder: "you@studio.io", hint: "We email you a link." },
})

export const WithPrefix = meta.story({ args: { label: "Workspace URL", prefix: "denrei.app/", defaultValue: "acme" } })

export const WithError = meta.story({ args: { label: "Display name", error: "Name is required" } })

export const Disabled = meta.story({ args: { label: "Disabled", defaultValue: "locked", disabled: true } })

export const PerfTyping = meta.story({
    tags: ["perf", "!dev"],
})
