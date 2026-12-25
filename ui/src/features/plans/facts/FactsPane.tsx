import type { PlanPaneProps } from "../plan-pane"

export default function FactsPane({ plan }: PlanPaneProps) {
    return <p className="p-6 text-fg-tertiary text-ui">Facts of {plan.title}</p>
}
