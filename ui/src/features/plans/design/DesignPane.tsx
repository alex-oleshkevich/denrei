import type { PlanPaneProps } from "../plan-pane"

export default function DesignPane({ plan }: PlanPaneProps) {
    return <p className="p-6 text-fg-tertiary text-ui">Design of {plan.title}</p>
}
