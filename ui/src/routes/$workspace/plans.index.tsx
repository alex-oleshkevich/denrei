import { createFileRoute } from "@tanstack/react-router"
import { PlansPage } from "@/features/plans"

export const Route = createFileRoute("/$workspace/plans/")({
    staticData: { title: "Plans", scrollsInside: true, createCommand: "new-plan" },
    component: PlansRoute,
})

function PlansRoute() {
    const { workspace } = Route.useParams()
    return <PlansPage workspace={workspace} />
}
