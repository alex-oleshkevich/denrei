import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PlanEpicSection } from "./PlanEpicSection"
import type { PlanEpic, PlanView } from "./plans-data"
import { createdPlan, longPlan, samplePlan } from "./plans-sample"

const firstEpic = ({ epics }: PlanView) => epics[0] as PlanEpic

const meta = preview.meta({
    title: "Blocks/Plans/Plan epic",
    component: PlanEpicSection,
    args: {
        workspace: "acme",
        epic: firstEpic(samplePlan),
        onChange: fn(),
        getCommands: () => ({ isFirst: true, isLast: false, move: fn(), remove: fn() }),
    },
    decorators: [
        (Story) => (
            <div className="doc-column">
                <Story />
            </div>
        ),
    ],
})

export const Draft = meta.story({})

export const Created = meta.story({ args: { epic: firstEpic(createdPlan) } })

export const LongTitle = meta.story({ args: { epic: firstEpic(longPlan) } })
