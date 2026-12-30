import { type ComponentProps, useState } from "react"
import { fn } from "storybook/test"
import { KeyboardHost } from "@/test/keyboard-host"
import preview from "../../../.storybook/preview"
import { PlanOutline } from "./PlanOutline"
import { changeItem, removeItem } from "./plan-order"
import { withItem } from "./plans-data"
import { createdPlan, emptyPlan, largePlan, longPlan, pickedPlan, samplePlan } from "./plans-sample"

function Stateful({ plan: initial, ...props }: ComponentProps<typeof PlanOutline>) {
    const [plan, setPlan] = useState(initial)
    return (
        <PlanOutline
            {...props}
            plan={plan}
            onAdd={(item) => setPlan((current) => withItem(current, item))}
            onChange={(id, change) => setPlan((current) => changeItem(current, id, change))}
            onRemove={(id) => setPlan((current) => removeItem(current, id))}
        />
    )
}

const meta = preview.meta({
    title: "Blocks/Plans/Plan outline",
    component: PlanOutline,
    args: { workspace: "acme", plan: samplePlan, onAdd: fn(), onChange: fn(), onRemove: fn() },
    parameters: { layout: "fullscreen" },
    render: (args) => (
        <div className="@container/main">
            <KeyboardHost />
            <Stateful {...args} />
        </div>
    ),
})

export const Draft = meta.story({})

export const Created = meta.story({ args: { plan: createdPlan } })

export const PickedEpic = meta.story({ args: { plan: pickedPlan } })

export const Empty = meta.story({ args: { plan: emptyPlan } })

export const LongText = meta.story({ args: { plan: longPlan } })

export const ManyIssues = meta.story({ args: { plan: largePlan } })
