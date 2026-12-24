import { createFileRoute } from "@tanstack/react-router"
import { SessionPage, useSession } from "@/features/sessions"
import { DocumentTitle } from "@/lib/document-title"

export const Route = createFileRoute("/$workspace/sessions/$session_id")({
    staticData: { scrollsInside: true, hidesBottomNav: true },
    component: SessionRoute,
})

function SessionRoute() {
    const { workspace, session_id } = Route.useParams()
    return (
        <>
            <SessionTitle workspace={workspace} sessionId={session_id} />
            <SessionPage workspace={workspace} sessionId={session_id} />
        </>
    )
}

type SessionTitleProps = { workspace: string; sessionId: string }

function SessionTitle({ workspace, sessionId }: SessionTitleProps) {
    const { session } = useSession(workspace, sessionId)
    return <DocumentTitle parts={[session?.title, "Sessions"]} />
}
