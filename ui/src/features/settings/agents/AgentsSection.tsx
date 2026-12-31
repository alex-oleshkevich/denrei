import { EmptyState } from "@denrei/kit/components/app/chrome"
import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import { hueFor } from "@denrei/kit/components/app/initial-mark"
import { Person } from "@denrei/kit/components/app/people"
import { PillList } from "@denrei/kit/components/app/pills"
import { type AgentState, PresenceLabel } from "@denrei/kit/components/app/presence"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { SettingsBox, SettingsGroup, SettingsRow, SettingsToolbar } from "@denrei/kit/components/app/settings/layout"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { toast } from "@denrei/kit/components/ui/toast"
import { Bot, Plus } from "lucide-react"
import { useEffect, useState } from "react"
import { closeOverlay, useOverlayRequest, usePageCommandContext } from "@/commands"
import type { RunnerChoice } from "@/features/sessions"
import { apiErrorMessage } from "@/lib/api"
import type { AgentSettings, Provider, ProviderInput, ProviderModels } from "./agents-data"
import { NewAgentDialog } from "./NewAgentDialog"
import { ProviderDialog } from "./ProviderDialog"

const SKELETON_ROW_IDS = ["first", "second"]
const AVATAR_SIZE = 20

export type AgentData = {
    user_id: string
    name: string
    labels: readonly string[]
    state?: AgentState
    is_assistant?: boolean
    runner?: RunnerChoice | null
    settings?: AgentSettings
}

export type AgentsSectionProps = {
    agents: readonly AgentData[]
    canManage: boolean
    isLoading?: boolean
    error?: string
    onRemove: (user_id: string) => void
    providers: readonly Provider[]
    providerModels: ProviderModels
    onAddProvider: (input: ProviderInput) => Promise<unknown>
    onEditProvider: (id: string, input: ProviderInput) => Promise<unknown>
    onCheckProvider: (id: string) => Promise<unknown>
    onDeleteProvider: (id: string) => Promise<void>
    onEdit: (id: string, settings: AgentSettings) => Promise<unknown>
    onCreate: (name: string, input: AgentSettings) => Promise<unknown>
}

export function AgentsSection({
    agents,
    canManage,
    isLoading = false,
    error,
    onRemove,
    onCreate,
    providers,
    providerModels,
    onAddProvider,
    onEditProvider,
    onCheckProvider,
    onDeleteProvider,
    onEdit,
}: AgentsSectionProps) {
    const [editing, setEditing] = useState<AgentData>()
    const [providerDialog, setProviderDialog] = useState<"new" | Provider>()
    const [deleting, setDeleting] = useState<Provider>()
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
            <SettingsToolbar
                className="mb-0 max-md:mb-0"
                actions={
                    <Button onClick={() => setCreating(true)}>
                        <Plus />
                        New agent
                    </Button>
                }
            />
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
                    description="Use a provider for an Assistant or connect a runner for a Builder."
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
                                    <PillList
                                        items={agent.labels.map((text) => ({ key: text, text, title: text }))}
                                        className="mt-1"
                                    />
                                )
                            }
                            meta={
                                agent.is_assistant ? (
                                    "Assistant"
                                ) : agent.state ? (
                                    <PresenceLabel state={agent.state} />
                                ) : (
                                    "Builder"
                                )
                            }
                            menu={
                                canManage &&
                                !isLoading &&
                                !error && (
                                    <RowMenu
                                        label={`Actions for ${agent.name}`}
                                        getActions={() => [
                                            {
                                                id: "edit",
                                                label: "Edit settings",
                                                disabled: agent.is_assistant && !agent.settings?.provider_id,
                                                onSelect: () => setEditing(agent),
                                            },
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
            {canManage && (
                <SettingsGroup
                    title="Providers"
                    actions={
                        <Button variant="outline" onClick={() => setProviderDialog("new")}>
                            <Plus />
                            Add provider
                        </Button>
                    }
                >
                    {providers.length > 0 && (
                        <SettingsBox>
                            {providers.map((provider) => (
                                <SettingsRow
                                    key={provider.provider_id}
                                    title={provider.name}
                                    description={provider.base_url ?? provider.kind}
                                    menu={
                                        <RowMenu
                                            label={`Actions for ${provider.name}`}
                                            getActions={() => [
                                                {
                                                    id: "edit",
                                                    label: "Edit",
                                                    onSelect: () => setProviderDialog(provider),
                                                },
                                                {
                                                    id: "check",
                                                    label: "Check connection",
                                                    onSelect: () =>
                                                        void onCheckProvider(provider.provider_id).then(
                                                            () =>
                                                                toast.add({
                                                                    type: "success",
                                                                    title: `${provider.name} is connected.`,
                                                                }),
                                                            (error) =>
                                                                toast.add({
                                                                    type: "error",
                                                                    title: apiErrorMessage(error),
                                                                }),
                                                        ),
                                                },
                                                {
                                                    id: "remove",
                                                    label: "Remove",
                                                    destructive: true,
                                                    onSelect: () => setDeleting(provider),
                                                },
                                            ]}
                                        />
                                    }
                                />
                            ))}
                        </SettingsBox>
                    )}
                </SettingsGroup>
            )}
            {providerDialog && (
                <ProviderDialog
                    onClose={() => setProviderDialog(undefined)}
                    provider={providerDialog === "new" ? undefined : providerDialog}
                    onSave={
                        providerDialog === "new"
                            ? onAddProvider
                            : (input) => onEditProvider(providerDialog.provider_id, input)
                    }
                />
            )}
            <ConfirmDialog
                open={Boolean(deleting)}
                onOpenChange={(open) => !open && setDeleting(undefined)}
                title={`Remove ${deleting?.name}?`}
                description="This deletes the saved API key."
                confirmLabel="Remove"
                onConfirm={() =>
                    deleting &&
                    void onDeleteProvider(deleting.provider_id).catch((error) =>
                        toast.add({ type: "error", title: apiErrorMessage(error, "provider_id") }),
                    )
                }
            />
            <NewAgentDialog
                open={isCreating}
                providers={canManage ? providers : undefined}
                providerModels={providerModels}
                onOpenChange={setCreating}
                onCreate={onCreate}
            />
            {editing && (
                <NewAgentDialog
                    open
                    agent={editing}
                    providers={providers}
                    providerModels={providerModels}
                    onOpenChange={(open) => !open && setEditing(undefined)}
                    onCreate={(_, input) => onEdit(editing.user_id, input)}
                />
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
