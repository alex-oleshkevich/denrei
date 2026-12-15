import { EmptyState } from "@denrei/kit/components/app/chrome"
import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import { hueFor } from "@denrei/kit/components/app/initial-mark"
import { Person } from "@denrei/kit/components/app/people"
import { Pill } from "@denrei/kit/components/app/pills"
import { type AgentState, PresenceLabel } from "@denrei/kit/components/app/presence"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { SettingsBox, SettingsRow } from "@denrei/kit/components/app/settings/layout"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { Bot, Plus } from "lucide-react"
import { useEffect, useState } from "react"
import { closeOverlay, useOverlayRequest, usePageCommandContext } from "@/commands"
import { NewAgentDialog } from "./NewAgentDialog"

const SKELETON_ROW_IDS = ["first", "second"]
const AVATAR_SIZE = 20

export type AgentData = { user_id: string; name: string; labels: readonly string[]; state?: AgentState }

export type AgentsSectionProps = {
    agents: readonly AgentData[]
    canManage: boolean
    isLoading?: boolean
    error?: string
    onRemove: (user_id: string) => void
    onCreate: (name: string) => Promise<unknown>
}

export function AgentsSection({ agents, canManage, isLoading = false, error, onRemove, onCreate }: AgentsSectionProps) {
    const [removing, setRemoving] = useState<AgentData>()
    const [isCreating, setCreating] = useState(false)
    usePageCommandContext({ agents: { create: () => setCreating(true) } })
    const { name: overlayName } = useOverlayRequest()
    useEffect(() => {
        if (overlayName !== "createAgent") return
        closeOverlay()
        setCreating(true)
    }, [overlayName])

    return (
        <div className="@container/panel flex flex-col gap-4">
            <div className="flex">
                <Button className="ml-auto" onClick={() => setCreating(true)}>
                    <Plus />
                    New agent
                </Button>
            </div>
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
                <EmptyState
                    icon={<Bot />}
                    title="No agents yet"
                    description="Add an agent, then sign a runner in as it."
                    action={
                        <Button onClick={() => setCreating(true)}>
                            <Plus /> New agent
                        </Button>
                    }
                />
            )}
            {agents.length > 0 && (
                <SettingsBox>
                    {agents.map((agent) => (
                        <SettingsRow
                            key={agent.user_id}
                            columns
                            icon={
                                <Person
                                    person={{ name: agent.name, hue: hueFor(agent.user_id), agent: true }}
                                    size={AVATAR_SIZE}
                                />
                            }
                            title={
                                <span className="block truncate" title={agent.name}>
                                    {agent.name}
                                </span>
                            }
                            description={
                                agent.labels.length > 0 && (
                                    <span className="mt-1 flex flex-wrap gap-1.5">
                                        {agent.labels.map((label) => (
                                            <Pill key={label} title={label} className="min-w-0 max-w-full">
                                                <span className="truncate">{label}</span>
                                            </Pill>
                                        ))}
                                    </span>
                                )
                            }
                            control={
                                <>
                                    {agent.state && <PresenceLabel state={agent.state} />}
                                    {canManage && (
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
                                    )}
                                </>
                            }
                        />
                    ))}
                </SettingsBox>
            )}
            <NewAgentDialog open={isCreating} onOpenChange={setCreating} onCreate={onCreate} />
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
