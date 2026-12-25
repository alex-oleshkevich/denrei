import { createFileRoute } from "@tanstack/react-router"
import { NewSessionPage } from "@/features/sessions"

export const Route = createFileRoute("/$workspace/sessions/new")({
    staticData: { title: "New session", scrollsInside: true, hidesBottomNav: true },
    validateSearch: (search: Record<string, unknown>): { project?: string } => ({
        project: typeof search.project === "string" ? search.project : undefined,
    }),
    component: NewSessionRoute,
})

function NewSessionRoute() {
    const { workspace } = Route.useParams()
    const { project } = Route.useSearch()
    return <NewSessionPage workspace={workspace} projectKey={project} />
}
