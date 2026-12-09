import { createFileRoute } from "@tanstack/react-router"
import { PageScreen } from "@/features/pages"

export const Route = createFileRoute("/$workspace/pages/$page_ref")({
    component: PageRoute,
})

function PageRoute() {
    const { workspace, page_ref } = Route.useParams()
    return <PageScreen workspace={workspace} pageRef={page_ref} />
}
