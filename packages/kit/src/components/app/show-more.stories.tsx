import preview from "../../../.storybook/preview"
import { ShowMore } from "./show-more"

const LONG_TEXT = Array.from({ length: 40 }, (_, line) => `Line ${line + 1} of a long prompt.`).join("\n")

const meta = preview.meta({
    title: "Components/Show more",
    tags: ["autodocs"],
    component: ShowMore,
    args: { className: "whitespace-pre-wrap break-words text-ui" },
})

export const Short = meta.story({
    args: { children: "A short prompt." },
})

export const Collapsed = meta.story({
    args: { children: LONG_TEXT },
})

export const Expanded = meta.story({
    args: { children: LONG_TEXT },
})

export const ThreeLines = meta.story({
    args: { children: LONG_TEXT, lines: 3 },
})
