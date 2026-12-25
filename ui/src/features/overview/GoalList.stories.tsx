import preview from "../../../.storybook/preview"
import { GoalList } from "./overview-blocks"
import { sampleOverview } from "./overview-sample"

const { goals, projects } = sampleOverview().facts

const meta = preview.meta({
    title: "Blocks/Overview/Goals",
    component: GoalList,
    args: { goals, groupBy: projects },
    decorators: [(Story) => <div className="max-w-56">{Story()}</div>],
})

export const Default = meta.story({})

export const OneProject = meta.story({
    args: { goals: goals.filter(({ project_key }) => project_key === "SHOP"), groupBy: undefined },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
