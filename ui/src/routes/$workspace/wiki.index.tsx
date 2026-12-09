import { createFileRoute } from "@tanstack/react-router"
import { HomeIndex } from "@/features/pages"

export const Route = createFileRoute("/$workspace/wiki/")({
    component: WikiIndexRoute,
})

function WikiIndexRoute() {
    const { workspace } = Route.useParams()
    return <HomeIndex workspace={workspace} />
}
