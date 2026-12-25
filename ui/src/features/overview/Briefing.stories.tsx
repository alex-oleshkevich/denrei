import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import type { TextBlock } from "./arrange-blocks"
import { Briefing } from "./overview-blocks"
import { sampleOverview } from "./overview-sample"

const { page } = sampleOverview()
const texts = page.blocks.filter((block): block is TextBlock => block.type === "text")

const meta = preview.meta({
    title: "Blocks/Overview/Briefing",
    component: Briefing,
    args: {
        headline: page.title,
        writtenAt: page.written_at,
        texts,
        isWriting: false,
        onWrite: fn(),
        renderLink: (_project_key: string, text: string) => (
            <button key={text} type="button" className="underline">
                {text}
            </button>
        ),
    },
})

export const Default = meta.story({})

export const Writing = meta.story({ args: { isWriting: true } })

export const NoBriefing = meta.story({ args: { headline: "", texts: [] } })

export const Dark = meta.story({ globals: { theme: "dark" } })
