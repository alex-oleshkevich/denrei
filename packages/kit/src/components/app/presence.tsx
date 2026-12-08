import { Circle, CircleDashed, CircleDot, CircleX, MessageCircleQuestion } from "lucide-react"
import { type ComponentType, memo } from "react"
import { cn } from "../../lib/utils"

export type AgentState = "starting" | "idle" | "working" | "asking" | "disconnected"
export type PresenceLabelProps = { state: AgentState; since?: string }

const presence: Record<AgentState, { Icon: ComponentType<{ className?: string }>; word: string; tone: string }> = {
    starting: { Icon: CircleDashed, word: "Starting", tone: "text-fg-tertiary" },
    idle: { Icon: Circle, word: "Idle", tone: "fill-current text-hue-green-solid" },
    working: { Icon: CircleDot, word: "Working", tone: "text-brand motion-safe:animate-pulse" },
    asking: { Icon: MessageCircleQuestion, word: "Asking", tone: "text-hue-orange-solid" },
    disconnected: { Icon: CircleX, word: "Disconnected", tone: "text-error" },
}

export const PresenceLabel = memo(function PresenceLabel({ state, since }: PresenceLabelProps) {
    const { Icon, word, tone } = presence[state]
    return (
        <span className="flex min-w-0 items-center gap-1.5 text-fg-secondary text-ui">
            <Icon aria-hidden className={cn("size-3.5 shrink-0", tone)} />
            <span className="shrink-0">{word}</span>
            {since && <span className="truncate text-fg-tertiary">{since}</span>}
        </span>
    )
})
