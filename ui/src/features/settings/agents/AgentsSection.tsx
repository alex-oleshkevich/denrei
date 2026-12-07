import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import { Person } from "@denrei/kit/components/app/people"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { SettingsBox, SettingsRow } from "@denrei/kit/components/app/settings/layout"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { useState } from "react"

const SKELETON_ROW_IDS = ["first", "second"]
const AVATAR_SIZE = 20

export type AgentData = { user_id: string; name: string }

export type AgentsSectionProps = {
    agents: readonly AgentData[]
    canManage: boolean
    isLoading?: boolean
    error?: string
    onRemove: (user_id: string) => void
}

export function AgentsSection({ agents, canManage, isLoading = false, error, onRemove }: AgentsSectionProps) {
    const [removing, setRemoving] = useState<AgentData>()

    return (
        <div className="@container/panel flex flex-col gap-4">
            {error && (
                <p role="alert" className="py-10 text-center text-error text-ui">
                    {error}
                </p>
            )}
            {isLoading && (
                <SettingsBox>
                    {SKELETON_ROW_IDS.map((row_id) => (
                        <div key={row_id} className="flex min-h-14 items-center gap-3 p-4">
                            <Skeleton className="size-5 rounded-full" />
                            <Skeleton className="h-4 w-40" />
                        </div>
                    ))}
                </SettingsBox>
            )}
            {!isLoading && !error && agents.length === 0 && (
                <p className="py-10 text-center text-fg-tertiary text-ui">Agents appear here when a runner connects.</p>
            )}
            {agents.length > 0 && (
                <SettingsBox>
                    {agents.map((agent) => (
                        <SettingsRow
                            columns
                            key={agent.user_id}
                            icon={
                                <Person person={{ name: agent.name, hue: "indigo", agent: true }} size={AVATAR_SIZE} />
                            }
                            title={
                                <span className="block truncate" title={agent.name}>
                                    {agent.name}
                                </span>
                            }
                            control={
                                canManage && (
                                    <RowMenu
                                        label={`Actions for ${agent.name}`}
                                        getActions={() => [
                                            {
                                                id: "remove",
                                                label: "Remove",
                                                destructive: true,
                                                onSelect: () => setRemoving(agent),
                                            },
                                        ]}
                                    />
                                )
                            }
                        />
                    ))}
                </SettingsBox>
            )}
            <ConfirmDialog
                open={Boolean(removing)}
                onOpenChange={(next) => !next && setRemoving(undefined)}
                title={`Remove ${removing?.name}?`}
                description="It loses access to this workspace. Its past work stays."
                confirmLabel="Remove"
                onConfirm={() => removing && onRemove(removing.user_id)}
            />
        </div>
    )
}
