import { Person } from "@denrei/kit/components/app/people"
import { Pill } from "@denrei/kit/components/app/pills"
import { PresenceLabel } from "@denrei/kit/components/app/presence"
import { SettingsRow } from "@denrei/kit/components/app/settings/layout"
import { Button } from "@denrei/kit/components/ui/button"
import { memo } from "react"
import { ago } from "@/lib/dates"
import type { RunnerData } from "./runners-data"

const AVATAR_SIZE = 20

export type RunnerRowProps = {
    runner: RunnerData
    canDelete: boolean
    onDelete: (runner: RunnerData) => void
}

export const RunnerRow = memo(function RunnerRow({ runner, canDelete, onDelete }: RunnerRowProps) {
    const { agent_name, agent_info, labels, state, status_reason } = runner
    const info = agent_info && [agent_info.title ?? agent_info.name, agent_info.version].filter(Boolean).join(" ")
    const labelTexts = Object.entries(labels)
        .map(([key, value]) => `${key}=${value}`)
        .sort()

    return (
        <SettingsRow
            icon={<Person person={{ name: agent_name, hue: "indigo", agent: true }} size={AVATAR_SIZE} />}
            title={
                <span className="block truncate" title={runner.name}>
                    {runner.name}
                </span>
            }
            description={
                <>
                    <span className="block truncate" title={info ? `${agent_name} · ${info}` : agent_name}>
                        {info ? `${agent_name} · ${info}` : agent_name}
                    </span>
                    {labelTexts.length > 0 && (
                        <span className="mt-1.5 flex flex-wrap gap-1.5">
                            {labelTexts.map((text) => (
                                <Pill key={text} title={text} className="min-w-0 max-w-full">
                                    <span className="truncate">{text}</span>
                                </Pill>
                            ))}
                        </span>
                    )}
                    {state === "disconnected" && status_reason && (
                        <span className="mt-1.5 block text-meta">{status_reason}</span>
                    )}
                </>
            }
            control={
                <>
                    <PresenceLabel
                        state={state}
                        since={state === "disconnected" ? ago(runner.status_changed_at) : undefined}
                    />
                    {canDelete && state === "disconnected" && (
                        <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Delete ${runner.name}`}
                            onClick={() => onDelete(runner)}
                        >
                            Delete
                        </Button>
                    )}
                </>
            }
        />
    )
})
