import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { INTERACTION_BUDGET_MS, p95ToFrameReady, typeInto } from "../../test/perf"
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
    play: async ({ canvas }) => {
        const email = await canvas.findByLabelText<HTMLInputElement>("Email")
        const p95 = await p95ToFrameReady({ run: () => typeInto(email, "a") })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
