import { CollapsibleLabel } from "@denrei/kit/components/app/responsive"
import { Button } from "@denrei/kit/components/ui/button"
import { LoaderCircle, Square } from "lucide-react"
import { memo, useState } from "react"
import { ShellHeader } from "@/layouts/PanelLayout"
import { sessionsPath } from "./session-paths"
import type { SessionStatus, SessionSummary } from "./sessions-data"

const STOPPABLE: readonly SessionStatus[] = ["running", "asking"]

export type SessionHeaderProps = {
    workspace: string
    session: SessionSummary
    onStop: () => Promise<void>
}

export const sessionsCrumb = (workspace: string) => ({
    label: "Sessions",
    // biome-ignore lint/a11y/useAnchorContent: the breadcrumb renders the label inside the link
    render: <a href={sessionsPath(workspace)} />,
})

export const SessionHeader = memo(function SessionHeader({ workspace, session, onStop }: SessionHeaderProps) {
    const [stoppedFrom, setStoppedFrom] = useState<SessionStatus | null>(null)
    const isStopping = stoppedFrom === session.status

    const stop = () => {
        setStoppedFrom(session.status)
        onStop().catch(() => setStoppedFrom(null))
    }

    return (
        <ShellHeader
            crumbs={[sessionsCrumb(workspace), { label: session.title }]}
            actions={
                STOPPABLE.includes(session.status) && (
                    <Button variant="ghost" disabled={isStopping} onClick={stop} className="disabled:opacity-100">
                        {isStopping ? <LoaderCircle className="motion-safe:animate-spin" /> : <Square />}
                        <CollapsibleLabel>{isStopping ? "Stopping…" : "Stop"}</CollapsibleLabel>
                    </Button>
                )
            }
        />
    )
})
