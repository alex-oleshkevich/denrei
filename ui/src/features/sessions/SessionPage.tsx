import { SplitView } from "@denrei/kit/components/app/responsive"
import { ErrorState, NotFoundState } from "@denrei/kit/components/app/route-states"
import { Link } from "@tanstack/react-router"
import { ArrowLeft } from "lucide-react"
import { type ReactElement, useState } from "react"
import { DetailLoading } from "@/layouts/DetailLoading"
import { ShellHeader } from "@/layouts/PanelLayout"
import { useDocumentTitle } from "@/lib/document-title"
import { SessionAside, SessionAsideSummary } from "./SessionAside"
import { SessionConversation } from "./SessionConversation"
import { SessionHeader, sessionsCrumb } from "./SessionHeader"
import { canReleaseQueue, useAgentChoices, useSession } from "./sessions-data"

type PageLink = { label: string; render: ReactElement }

export type SessionArea = { crumb: PageLink; backLabel: string; newSession: PageLink; hasAside: boolean }

export type SessionPageProps = { workspace: string; sessionId: string; area?: SessionArea }

const sessionsArea = (workspace: string): SessionArea => ({
    crumb: sessionsCrumb(workspace),
    backLabel: "Back to sessions",
    newSession: { label: "New session", render: <Link to="/$workspace/sessions/new" params={{ workspace }} /> },
    hasAside: true,
})

export function SessionPage({ workspace, sessionId, area = sessionsArea(workspace) }: SessionPageProps) {
    const sessionState = useSession(workspace, sessionId)
    const { session, isLoading, notFound, error, retry, onStop, onRelease } = sessionState
    const { agents } = useAgentChoices(workspace, sessionId)
    const [now] = useState(Date.now)

    useDocumentTitle([session?.title, area.crumb.label])

    if (session) {
        const chat = (
            <SessionConversation
                workspace={workspace}
                session={session}
                agents={agents}
                actions={sessionState}
                newSession={area.newSession}
            />
        )

        return (
            <div className="flex min-h-0 flex-1 flex-col">
                <SessionHeader
                    session={session}
                    onStop={onStop}
                    canRelease={canReleaseQueue(session)}
                    onRelease={onRelease}
                    crumb={area.crumb}
                />
                {area.hasAside ? (
                    <SplitView
                        asideLabel="Details"
                        storageKey="session-aside"
                        fillHeight
                        asideFirstWhenStacked
                        asideSummary={<SessionAsideSummary session={session} />}
                        aside={<SessionAside session={session} workspace={workspace} now={now} />}
                        main={chat}
                    />
                ) : (
                    chat
                )}
            </div>
        )
    }

    if (isLoading) return <DetailLoading label="Loading session" parents={[area.crumb]} />

    if (notFound)
        return (
            <>
                <ShellHeader crumbs={[area.crumb]} />
                <NotFoundState
                    line="Session not found"
                    home={area.crumb.render}
                    homeLabel={area.backLabel}
                    homeIcon={<ArrowLeft />}
                />
            </>
        )

    return (
        <>
            <ShellHeader crumbs={[area.crumb]} />
            <ErrorState
                message={error}
                onReload={retry}
                home={area.crumb.render}
                homeLabel={area.backLabel}
                homeIcon={<ArrowLeft />}
            />
        </>
    )
}
