import { BlockState } from "@denrei/kit/components/app/block-state"
import { EmptyState } from "@denrei/kit/components/app/chrome"
import { ErrorState } from "@denrei/kit/components/app/route-states"
import { SettingsBox, SettingsGroup, SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { Button } from "@denrei/kit/components/ui/button"
import { createFileRoute, Link, Outlet } from "@tanstack/react-router"
import { Plus, Webhook } from "lucide-react"
import { useState } from "react"
import { type CommandContext, commandActions, commandIdsOf, usePageCommandContext } from "@/commands"
import { WebhookRow, WebhooksRefused } from "@/features/settings/webhooks/webhook"
import { useWebhookDialogs } from "@/features/settings/webhooks/webhook-dialogs"
import { useWebhooks } from "@/features/settings/webhooks/webhooks-data"
import { SettingsPage } from "@/layouts/SettingsLayout"
import { useWorkspaceAccess } from "@/layouts/use-live-sync"
import { MANAGER_ROLES } from "@/lib/roles"

export const Route = createFileRoute("/$workspace/settings/webhooks")({
    staticData: { title: "Webhooks · Settings" },
    component: WebhooksRoute,
})

function WebhooksRoute() {
    const { workspace } = Route.useParams()
    const { role } = Route.useRouteContext().workspace
    const hasAccess = useWorkspaceAccess(workspace)
    const webhooks = useWebhooks(workspace)
    const { commandsFor, dialogs } = useWebhookDialogs(workspace, webhooks)
    const [focusedId, setFocusedId] = useState<string>()
    const focused = webhooks.webhooks.find((webhook) => webhook.webhook_id === focusedId)

    if (!hasAccess) {
        return (
            <ErrorState
                line="You no longer have access to this workspace."
                onReload={() => location.reload()}
                home={<Link to="/" />}
            />
        )
    }
    if (!MANAGER_ROLES.includes(role)) return <WebhooksRefused />

    return (
        <SettingsPage>
            {focused && <FocusedWebhookCommands commands={commandsFor(focused)} />}
            <SettingsTitle title="Webhooks" description="Send what happens in this workspace to other services." />
            <SettingsGroup
                actions={
                    <Button
                        nativeButton={false}
                        render={<Link to="/$workspace/settings/webhooks/new" params={{ workspace }} />}
                    >
                        <Plus />
                        New webhook
                    </Button>
                }
            >
                <SettingsBox>
                    <BlockState
                        error={webhooks.error}
                        errorTitle="Could not load webhooks"
                        onRetry={webhooks.onRetry}
                        isLoading={webhooks.isLoading}
                        loadingLabel="Loading webhooks"
                        empty={
                            webhooks.webhooks.length === 0 && (
                                <EmptyState
                                    icon={<Webhook />}
                                    title="No webhooks"
                                    description="Add a webhook to send events to another service."
                                />
                            )
                        }
                    >
                        {webhooks.webhooks.map((webhook) => (
                            <WebhookRow
                                key={webhook.webhook_id}
                                webhook={webhook}
                                link={
                                    <Link
                                        to="/$workspace/settings/webhooks/$webhook_id"
                                        params={{ workspace, webhook_id: webhook.webhook_id }}
                                    />
                                }
                                getActions={() =>
                                    commandActions(commandIdsOf("webhook"), { webhook: commandsFor(webhook) })
                                }
                                onFocusChange={(isFocused) => setFocusedId(isFocused ? webhook.webhook_id : undefined)}
                            />
                        ))}
                    </BlockState>
                </SettingsBox>
            </SettingsGroup>
            {dialogs}
            <Outlet />
        </SettingsPage>
    )
}

type FocusedWebhookCommandsProps = { commands: CommandContext["webhook"] }

function FocusedWebhookCommands({ commands }: FocusedWebhookCommandsProps) {
    usePageCommandContext({ webhook: commands })
    return null
}
