import { createFileRoute } from "@tanstack/react-router"
import { NewPlanPage } from "@/features/plans"

export const Route = createFileRoute("/$workspace/plans/new")({
    staticData: { title: "New plan" },
    component: NewPlanRoute,
})

function NewPlanRoute() {
    const { workspace } = Route.useParams()
    return <NewPlanPage workspace={workspace} />
}
