import type { BreadcrumbItem } from "@denrei/kit/components/app/chrome"
import { CollapsibleLabel } from "@denrei/kit/components/app/responsive"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { Button } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { Link } from "@tanstack/react-router"
import { LoaderCircle, Square } from "lucide-react"
import { useState } from "react"
import { commandActions, usePageCommandContext } from "@/commands"
import { ShellHeader } from "@/layouts/PanelLayout"
import type { SessionStatus, SessionSummary } from "./sessions-data"
import { reportFailure } from "./WaitingMessagesConnected"

const STOPPABLE: readonly SessionStatus[] = ["running", "asking"]
const SESSION_MENU_IDS = ["session-stop", "session-release-queue"]

export type SessionHeaderProps = {
    session: SessionSummary
    onStop: () => Promise<void>
    canRelease: boolean
    onRelease: () => Promise<void>
    crumb: BreadcrumbItem
}

export const sessionsCrumb = (workspace: string) => ({
    label: "Sessions",
    render: <Link to="/$workspace/sessions" params={{ workspace }} />,
})

export function SessionHeader({ session, onStop, canRelease, onRelease, crumb }: SessionHeaderProps) {
    const [stoppedFrom, setStoppedFrom] = useState<SessionStatus | null>(null)
    if (stoppedFrom !== null && stoppedFrom !== session.status) setStoppedFrom(null)
    const isStopping = stoppedFrom === session.status

    const canStop = STOPPABLE.includes(session.status) && !isStopping

    const stop = () => {
        setStoppedFrom(session.status)
        onStop().catch(() => {
            setStoppedFrom(null)
            toast.add({ title: "That did not go through. Try again." })
        })
    }

    const release = () => {
        onRelease().catch(reportFailure)
    }

    usePageCommandContext({ session: { title: session.title, canStop, stop, canRelease, release } })

    return (
        <ShellHeader
            crumbs={[crumb, { label: session.title }]}
            phoneTitle={session.title}
            actions={
                (canStop || canRelease) && (
                    <RowMenu
                        label="Session actions"
                        className="size-8 md:hidden"
                        getActions={() =>
                            commandActions(SESSION_MENU_IDS, {
                                session: { title: session.title, canStop, stop, canRelease, release },
                            })
                        }
                    />
                )
            }
            wideActions={
                STOPPABLE.includes(session.status) && (
                    <Button variant="ghost" disabled={isStopping} onClick={stop} className="disabled:opacity-100">
                        {isStopping ? <LoaderCircle className="motion-safe:animate-spin" /> : <Square />}
                        <CollapsibleLabel>{isStopping ? "Stopping…" : "Stop"}</CollapsibleLabel>
                    </Button>
                )
            }
        />
    )
}
