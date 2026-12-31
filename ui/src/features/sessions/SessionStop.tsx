import { CollapsibleLabel } from "@denrei/kit/components/app/responsive"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { Button } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { LoaderCircle, Square } from "lucide-react"
import { useState } from "react"
import { commandActions, usePageCommandContext } from "@/commands"
import type { SessionStatus, SessionSummary } from "./sessions-data"
import { reportFailure } from "./WaitingMessagesConnected"

const STOPPABLE: readonly SessionStatus[] = ["running", "asking"]
const SESSION_MENU_IDS = ["session-stop", "session-release-queue"]

export type SessionStopProps = {
    session: SessionSummary
    onStop: () => Promise<void>
    canRelease: boolean
    onRelease: () => Promise<void>
    /** Shows the label in a narrow panel too. */
    keepsLabel?: boolean
}

export function SessionStop(props: SessionStopProps) {
    return useSessionActions({ ...props, keepsLabel: true }).stopButton
}

/** Publishes the session commands of ⌘K. Each part is undefined when it has nothing to do, so a header leaves no gap. */
export function useSessionActions({ session, onStop, canRelease, onRelease, keepsLabel }: SessionStopProps) {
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

    const context = { session: { title: session.title, canStop, stop, canRelease, release } }
    usePageCommandContext(context)

    const label = isStopping ? "Stopping…" : "Stop"

    return {
        stopButton: STOPPABLE.includes(session.status) ? (
            <Button variant="ghost" disabled={isStopping} onClick={stop} className="disabled:opacity-100">
                {isStopping ? <LoaderCircle className="motion-safe:animate-spin" /> : <Square />}
                {keepsLabel ? label : <CollapsibleLabel>{label}</CollapsibleLabel>}
            </Button>
        ) : undefined,
        phoneMenu:
            canStop || canRelease ? (
                <RowMenu
                    label="Session actions"
                    className="size-8 md:hidden"
                    getActions={() => commandActions(SESSION_MENU_IDS, context)}
                />
            ) : undefined,
    }
}
