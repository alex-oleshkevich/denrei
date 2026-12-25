import preview from "../../../.storybook/preview"
import { sampleOverview } from "./overview-sample"
import { ChartBlock } from "./work-blocks"

const [beforeRelease, week] = sampleOverview().facts.charts
if (!beforeRelease || !week) throw new Error("The sample has no charts")

const meta = preview.meta({
    title: "Blocks/Overview/Chart",
    component: ChartBlock,
    args: { heading: "This week", chart: beforeRelease },
    decorators: [(Story) => <div className="max-w-xl">{Story()}</div>],
})

export const Default = meta.story({})

export const QuietWeek = meta.story({ args: { chart: week } })

export const Dark = meta.story({ globals: { theme: "dark" } })
