import type { PlanPaneProps } from "../plan-pane"

export default function BoardPane({ plan }: PlanPaneProps) {
    return <p className="p-6 text-fg-tertiary text-ui">Board of {plan.title}</p>
}
