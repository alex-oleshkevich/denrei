import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PlanEpicSection } from "./PlanEpicSection"
import type { PlanEpic, PlanView } from "./plans-data"
import { createdPlan, longPlan, pickedPlan, samplePlan } from "./plans-sample"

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

export const Picked = meta.story({
    args: {
        epic: firstEpic(pickedPlan),
        getCommands: () => ({ isFirst: true, isLast: false, move: fn(), pickEpic: fn(), dropEpic: fn(), remove: fn() }),
    },
})

export const PickedLongTitle = meta.story({
    args: {
        epic: {
            ...firstEpic(pickedPlan),
            title: "Onboarding redesign with a very long title that has to wrap on a phone and beside the menu button",
        },
    },
})

export const Created = meta.story({ args: { epic: firstEpic(createdPlan), isReadOnly: true } })

export const LongTitle = meta.story({ args: { epic: firstEpic(longPlan) } })
