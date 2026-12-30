import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PlanColumnsHeader, PlanRow } from "./PlanRow"
import { createdPlan, longPlan, samplePlan } from "./plans-sample"

const meta = preview.meta({
    title: "Blocks/Plans/Plan row",
    component: PlanRow,
    tags: ["autodocs"],
    args: {
        plan: samplePlan,
        workspace: "acme",
        focused: false,
        isRenaming: false,
        onRename: fn(),
        onRenameEnd: fn(),
        getCommands: ({ plan_id, title }) => ({ plan_id, title, rename: fn(), remove: fn() }),
    },
    decorators: [
        (Story) => (
            <div className="@container/panel">
                <PlanColumnsHeader />
                <Story />
            </div>
        ),
    ],
})

export const Draft = meta.story({})

export const Created = meta.story({ args: { plan: createdPlan } })

export const Renaming = meta.story({ args: { isRenaming: true } })

export const LongTitle = meta.story({ args: { plan: longPlan } })
