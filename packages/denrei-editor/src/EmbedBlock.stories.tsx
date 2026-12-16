import { fn } from "storybook/test"
import preview from "../.storybook/preview"
import { EmbedBlock } from "./EmbedBlock"

const meta = preview.meta({
    title: "Components/Embed block",
    tags: ["autodocs"],
    component: EmbedBlock,
    args: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", onRemove: fn() },
    decorators: [
        (Story) => (
            <div className="max-w-xl">
                <Story />
            </div>
        ),
    ],
})

export const YouTube = meta.story({})

export const YouTubeDark = meta.story({ ...YouTube.input, name: "YouTube dark", globals: { theme: "dark" } })

export const Vimeo = meta.story({
    args: { url: "https://vimeo.com/76979871" },
})

export const Loom = meta.story({
    args: { url: "https://www.loom.com/share/0123456789abcdef0123456789abcdef" },
})

export const Figma = meta.story({
    args: { url: "https://www.figma.com/design/AbCdEfGhIjKlMn/Checkout-flow?node-id=1-2" },
})

export const LongUrl = meta.story({
    name: "Long URL",
    args: { url: `https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=${"PL".repeat(80)}` },
})

export const KeepAsLinkPrompt = meta.story({
    name: "Keep as link prompt",
    args: { isFresh: true, onKeepLink: fn() },
})

export const Controls = meta.story({})

export const Unsupported = meta.story({
    args: { url: "javascript:alert(1)" },
})
