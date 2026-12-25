import preview from "../../../.storybook/preview"
import { ShowMore, ShowMoreItems } from "./show-more"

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

export const Items = meta.story({
    render: () => (
        <div className="flex flex-col text-ui">
            <ShowMoreItems items={LONG_TEXT.split("\n")} limit={5}>
                {(shown) => shown.map((line) => <p key={line}>{line}</p>)}
            </ShowMoreItems>
        </div>
    ),
})
