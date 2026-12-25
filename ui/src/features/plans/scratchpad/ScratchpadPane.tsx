import type { PlanPaneProps } from "../plan-pane"

export default function ScratchpadPane({ plan }: PlanPaneProps) {
    return <p className="p-6 text-fg-tertiary text-ui">Scratchpad of {plan.title}</p>
}
