import { Button } from "@denrei/kit/components/ui/button"
import { cn } from "@denrei/kit/lib/utils"
import { CircleAlert, LoaderCircle, Lock, WifiOff } from "lucide-react"
import { memo } from "react"

export type PageSyncState = "connecting" | "reconnecting" | "too_long" | "no_access"

export type PageSyncNoticeProps = { state: PageSyncState; onCopyMine: () => void }

const notices = {
    connecting: {
        Icon: LoaderCircle,
        tone: "text-fg-tertiary motion-safe:animate-spin",
        role: "status",
        text: "Connecting. You can edit when the page is connected.",
    },
    reconnecting: {
        Icon: WifiOff,
        tone: "text-hue-amber-solid",
        role: "status",
        text: "Reconnecting. You can keep typing, and your changes are sent when the connection is back.",
    },
    too_long: {
        Icon: CircleAlert,
        tone: "text-error",
        role: "alert",
        text: "This page is too long to save. Remove some text to save the latest changes.",
    },
    no_access: {
        Icon: Lock,
        tone: "text-error",
        role: "alert",
        text: "You no longer have access to this page. Your latest changes may not be saved.",
    },
} as const

export const PageSyncNotice = memo(function PageSyncNotice({ state, onCopyMine }: PageSyncNoticeProps) {
    const { Icon, tone, role, text } = notices[state]

    return (
        <div
            role={role}
            className="mb-4 flex flex-wrap items-center gap-2 rounded-lg bg-band px-3 py-2 text-fg-secondary text-ui"
        >
            <Icon aria-hidden className={cn("size-4 shrink-0", tone)} />
            <span className="min-w-0 flex-1">{text}</span>
            {state === "no_access" && (
                <Button variant="outline" size="sm" className="w-full @md/main:w-auto" onClick={onCopyMine}>
                    Copy my text
                </Button>
            )}
        </div>
    )
})
