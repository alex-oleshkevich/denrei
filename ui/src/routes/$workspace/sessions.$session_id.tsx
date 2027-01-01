import { createFileRoute } from "@tanstack/react-router"
import { SessionPage } from "@/features/sessions/SessionPage"

export const Route = createFileRoute("/$workspace/sessions/$session_id")({
    staticData: { scrollsInside: true, hidesBottomNav: true },
    validateSearch: (search: Record<string, unknown>): { entry?: string } => ({
        entry: typeof search.entry === "string" ? search.entry : undefined,
    }),
    component: SessionRoute,
})

function SessionRoute() {
    const { workspace, session_id } = Route.useParams()
    const { entry } = Route.useSearch()
    return <SessionPage workspace={workspace} sessionId={session_id} entryId={entry} />
}
