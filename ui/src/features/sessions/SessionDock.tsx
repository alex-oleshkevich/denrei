import { Composer } from "@denrei/kit/components/app/composer"
import { Button } from "@denrei/kit/components/ui/button"
import { ChoiceChip } from "./SessionChips"
import { newSessionPath } from "./session-paths"
import type { RunnerChoice, SendInput, SessionDetail, SessionOptions } from "./sessions-data"

export type SessionDockProps = {
    session: SessionDetail
    workspace: string
    runnerChoice: RunnerChoice | undefined
    onSend: (input: SendInput) => Promise<void>
    onSetOptions: (options: SessionOptions) => void
}

function hintFor({ status, agent, runner }: SessionDetail) {
    if (!runner.is_online) return `${runner.name} is offline. Your message waits until it is back.`
    if (status === "running") return `${agent.name} is working. Your message waits until it finishes.`
    if (status === "asking") return `${agent.name} is waiting for approval above.`
    return undefined
}

export function SessionDock({ session, workspace, runnerChoice, onSend, onSetOptions }: SessionDockProps) {
    if (session.status === "closed") {
        return (
            <div className="flex items-center justify-between gap-3 rounded-card border border-line-secondary bg-panel p-card text-fg-secondary text-ui">
                <p>This session is closed.</p>
                <Button variant="outline" size="sm" render={<a href={newSessionPath(workspace)} />}>
                    New session
                </Button>
            </div>
        )
    }

    const { model, effort, runner } = session

    return (
        <Composer
            aria-label="Message"
            placeholder={`Reply to ${session.agent.name}…`}
            onSubmit={(text) => void onSend({ text, file_ids: [] })}
            chips={
                <>
                    <ChoiceChip
                        title="Model"
                        defaultLabel="Default model"
                        choices={runnerChoice?.models ?? []}
                        value={model}
                        disabled={!runner.is_online}
                        onChange={(next) => onSetOptions({ model: next, effort })}
                    />
                    <ChoiceChip
                        title="Effort"
                        defaultLabel="Default effort"
                        choices={runnerChoice?.efforts ?? []}
                        value={effort}
                        disabled={!runner.is_online}
                        onChange={(next) => onSetOptions({ model, effort: next })}
                    />
                </>
            }
            hint={hintFor(session)}
        />
    )
}
