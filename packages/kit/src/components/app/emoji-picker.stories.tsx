import { type ComponentProps, useState } from "react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { EmojiPicker } from "./emoji-picker"

const onChange = fn()

const meta = preview.meta({
    title: "Components/Emoji picker",
    tags: ["autodocs"],
    component: EmojiPicker,
    args: {
        value: "📦",
        onChange,
        label: "Choose an icon",
        removeLabel: "Remove icon",
        searchLabel: "Search emoji",
        emptyLabel: "No emoji found",
    },
    render: function Render(args) {
        const [value, setValue] = useState(args.value)
        return (
            <EmojiPicker
                {...args}
                value={value}
                onChange={(emoji) => {
                    args.onChange(emoji)
                    setValue(emoji)
                }}
            />
        )
    },
})

export const Closed = meta.story({ args: { value: null } })

export const WithValue = meta.story()

export const Loading = meta.story({
    args: { value: null },
})

export const Loaded = meta.story({
    args: { value: null },
})

export const Searching = meta.story({
    args: { value: null },
})

export const NoMatch = meta.story({
    args: { value: null },
})

export const RemovesIcon = meta.story({})

export const KeyboardPick = meta.story({
    args: { value: null },
})

export const EscapeCloses = meta.story({})

export const NoNetworkRequest = meta.story({
    args: { value: null },
})

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
})

export const PerfSearchKeystroke = meta.story({
    tags: ["perf", "!dev"],
})

const revealing = {
    render: (args: ComponentProps<typeof EmojiPicker>) => (
        <div data-testid="header" className="group/reveal flex flex-col gap-2">
            <EmojiPicker {...args} />
            <p className="text-doc-title">Page title</p>
        </div>
    ),
}

export const QuietUntilHovered = meta.story({
    ...revealing,
    args: { value: null, revealOnHover: true },
})

export const RevealedOnHover = meta.story({
    ...revealing,
    args: { value: null, revealOnHover: true },
    parameters: { pseudo: { hover: "[data-testid=header]" } },
})

export const QuietUntilFocused = meta.story({
    ...revealing,
    args: { value: null, revealOnHover: true },
})

export const QuietKeepsIcon = meta.story({
    ...revealing,
    args: { value: "📦", revealOnHover: true },
})
