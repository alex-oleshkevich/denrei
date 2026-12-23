import { Link } from "@tanstack/react-router"
import { SessionPage } from "@/features/sessions"

export type AssistantChatPageProps = { workspace: string; sessionId: string }

export function AssistantChatPage({ workspace, sessionId }: AssistantChatPageProps) {
    return (
        <SessionPage
            workspace={workspace}
            sessionId={sessionId}
            area={{
                crumb: { label: "Assistant", render: <Link to="/$workspace/assistant" params={{ workspace }} /> },
                backLabel: "Back to Assistant",
                newSession: { label: "New chat", render: <Link to="/$workspace/assistant" params={{ workspace }} /> },
                hasAside: false,
            }}
        />
    )
}
