import { createFileRoute } from "@tanstack/react-router"
import { PlanPage } from "@/features/plans"

export const Route = createFileRoute("/$workspace/plans/$plan_id")({
    staticData: { title: "Plan" },
    component: PlanRoute,
})

function PlanRoute() {
    const { workspace, plan_id } = Route.useParams()
    return <PlanPage workspace={workspace} planId={plan_id} />
}
