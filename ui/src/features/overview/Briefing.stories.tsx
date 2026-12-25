import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Briefing } from "./overview-blocks"
import { ALL_PROJECTS, sampleOverview } from "./overview-sample"

const { briefing } = sampleOverview()

const meta = preview.meta({
    title: "Blocks/Overview/Briefing",
    component: Briefing,
    args: {
        briefing,
        headline: briefing?.headlines[ALL_PROJECTS] ?? "",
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

export const NoBriefing = meta.story({ args: { briefing: undefined } })

export const Dark = meta.story({ globals: { theme: "dark" } })
