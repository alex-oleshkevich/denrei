import { Person } from "@denrei/kit/components/app/people"
import { Pill } from "@denrei/kit/components/app/pills"
import { PresenceLabel } from "@denrei/kit/components/app/presence"
import { RowMenu, type RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { SettingsRow } from "@denrei/kit/components/app/settings/layout"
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
    const getActions = (): RowMenuAction[] => [
        { id: "view", label: "View", disabled: true, onSelect: () => {} },
        ...(canDelete
            ? [
                  {
                      id: "delete",
                      label: "Delete",
                      destructive: true,
                      disabled: state !== "disconnected",
                      onSelect: () => onDelete(runner),
                  },
              ]
            : []),
    ]

    return (
        <SettingsRow
            icon={<Person person={{ name: agent_name, hue: "indigo", agent: true }} size={AVATAR_SIZE} />}
            title={
                <span className="flex min-w-0 gap-2">
                    <span className="truncate" title={runner.name}>
                        {runner.name}
                    </span>
                    {info && <span className="truncate font-normal text-fg-tertiary">{info}</span>}
                </span>
            }
            description={
                (labelTexts.length > 0 || (state === "disconnected" && status_reason)) && (
                    <>
                        {labelTexts.length > 0 && (
                            <span className="flex flex-wrap gap-1.5">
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
                )
            }
            control={
                <>
                    <PresenceLabel
                        state={state}
                        since={state === "disconnected" ? ago(runner.status_changed_at) : undefined}
                    />
                    <span className="ml-auto @md/card:ml-0">
                        <RowMenu label={`Actions for ${runner.name}`} getActions={getActions} />
                    </span>
                </>
            }
        />
    )
})
