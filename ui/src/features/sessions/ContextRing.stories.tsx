import preview from "../../../.storybook/preview"
import { ContextRing } from "./ContextRing"

const meta = preview.meta({
    title: "Blocks/Sessions/ContextRing",
    component: ContextRing,
    tags: ["autodocs"],
    args: { context: { used_tokens: 31, window_tokens: 100 } },
})

export const Normal = meta.story({})

export const Warning = meta.story({
    args: { context: { used_tokens: 84, window_tokens: 100 } },
})

export const Full = meta.story({
    args: { context: { used_tokens: 97, window_tokens: 100 } },
})
