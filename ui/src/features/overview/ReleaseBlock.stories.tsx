import preview from "../../../.storybook/preview"
import { sampleOverview } from "./overview-sample"
import { ReleaseBlock } from "./work-blocks"

const { releases, goals } = sampleOverview("release").facts
const [release] = releases
if (!release) throw new Error("The sample has no release")
const releaseGoals = goals.filter(({ goal_id }) => release.goal_ids.includes(goal_id))

const meta = preview.meta({
    title: "Blocks/Overview/Release",
    component: ReleaseBlock,
    args: { heading: "Going out today", release, goals: releaseGoals },
    decorators: [(Story) => <div className="max-w-md">{Story()}</div>],
})

export const Default = meta.story({})

export const NotReady = meta.story({
    args: {
        release: { ...release, state: "Ships January 8" },
        goals: releaseGoals.map((goal, index) =>
            index === 0 ? { ...goal, progress: 0.6, state: "Waiting for you" } : goal,
        ),
    },
})

export const LongText = meta.story({
    args: {
        release: {
            ...release,
            name: "Shop 3.2 with guest checkout, faster search and the new order screen for every country",
        },
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
