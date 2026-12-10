import { Composer } from "@denrei/kit/components/app/composer"
import { type Ref, useState } from "react"
import { SessionChips, type SessionChipsValue } from "./SessionChips"
import type { AgentChoice, SendInput, SessionDetail } from "./sessions-data"
import { resetTime } from "./usage-format"

export type SessionDockProps = {
    session: SessionDetail
    agents: readonly AgentChoice[]
    onSend: (input: SendInput) => void
    inputRef: Ref<HTMLTextAreaElement>
}

function hintFor(session: SessionDetail, agentOffline: boolean, agentName: string) {
    const hitQuota = session.usage.quotas?.windows.find((window) => window.state === "hit")
    if (session.stop_requested_at) return "Stopping…"
    if (hitQuota?.resets_at)
        return `The ${hitQuota.name} limit resets at ${resetTime(hitQuota.resets_at)}. You can switch the agent or the model now.`
    if (session.status === "waiting")
        return `${session.agent.name} is offline. The session starts when it comes online.`
    if (session.status === "working")
        return `${session.agent.name} is working. Your message waits for the current step.`
    if (agentOffline) return `${agentName} is offline, so it uses its own model and effort.`
    return undefined
}

export function SessionDock({ session, agents, onSend, inputRef }: SessionDockProps) {
    const [chips, setChips] = useState<SessionChipsValue>({
        agent_id: session.agent.user_id,
        model: session.model,
        effort: session.effort,
    })
    const agent = agents.find((candidate) => candidate.user_id === chips.agent_id)
    const closed = session.status === "closed"

    return (
        <Composer
            aria-label="Message"
            placeholder={closed ? "This session is closed." : `Reply to ${session.agent.name}…`}
            disabled={closed}
            onSubmit={(text) => onSend({ text, ...chips })}
            inputRef={inputRef}
            chips={<SessionChips agents={agents} value={chips} onChange={setChips} />}
            hint={closed ? undefined : hintFor(session, agent?.state === "disconnected", agent?.name ?? "")}
        />
    )
}
