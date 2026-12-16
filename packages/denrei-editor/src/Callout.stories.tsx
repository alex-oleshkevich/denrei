import { fn } from "storybook/test"
import preview from "../.storybook/preview"
import { Callout } from "./Callout"

const meta = preview.meta({
    title: "Components/Callout",
    tags: ["autodocs"],
    component: Callout,
    args: { kind: "note", children: "Retries are capped at three attempts." },
    decorators: [
        (Story) => (
            <div className="max-w-xl">
                <Story />
            </div>
        ),
    ],
})

export const Note = meta.story({})

export const Tip = meta.story({ args: { kind: "tip" } })

export const Warning = meta.story({ args: { kind: "warning" } })

export const Caution = meta.story({ args: { kind: "caution" } })

export const LongContent = meta.story({
    args: { children: "A long explanation that wraps onto several lines. ".repeat(12) },
})

export const ChangesKind = meta.story({
    args: { onKindChange: fn() },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
