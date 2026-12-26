import { BlockState } from "@denrei/kit/components/app/block-state"
import { NotFoundState } from "@denrei/kit/components/app/route-states"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { SettingsBox, SettingsGroup } from "@denrei/kit/components/app/settings/layout"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { cn } from "@denrei/kit/lib/utils"
import { createFileRoute, Link } from "@tanstack/react-router"
import { ChevronLeft } from "lucide-react"
import { commandActions, commandIdsOf, usePageCommandContext } from "@/commands"
import { useWorkspaceProjects } from "@/features/projects"
import { canResend, WebhookDeliveries, WebhookDeliveryView } from "@/features/settings/webhooks/WebhookDeliveries"
import { WebhookDetail } from "@/features/settings/webhooks/webhook"
import { useWebhookDialogs } from "@/features/settings/webhooks/webhook-dialogs"
import {
    useWebhookDeliveries,
    useWebhookDelivery,
    useWebhooks,
    type Webhook,
    type Webhooks,
} from "@/features/settings/webhooks/webhooks-data"
import { SettingsDialog, useCloseToParent } from "@/layouts/SettingsLayout"
import { navItemClass } from "@/layouts/sidebar-nav"

type WebhookSearch = { delivery?: string }

export const Route = createFileRoute("/$workspace/settings/webhooks/$webhook_id")({
    staticData: { title: "Webhook · Settings" },
    validateSearch: (search: Record<string, unknown>): WebhookSearch => ({
        delivery: typeof search.delivery === "string" ? search.delivery : undefined,
    }),
    component: WebhookRoute,
})

function WebhookRoute() {
    const { workspace, webhook_id } = Route.useParams()
    const { delivery } = Route.useSearch()
    const webhooks = useWebhooks(workspace)
    const { projects } = useWorkspaceProjects(workspace)
    const close = useCloseToParent()
    const isMobile = useIsMobile()
    const { commandsFor, dialogs } = useWebhookDialogs(workspace, webhooks, close)
    const webhook = webhooks.webhooks.find((candidate) => candidate.webhook_id === webhook_id)
    const commands = webhook && commandsFor(webhook)
    usePageCommandContext({ webhook: commands })
    if (!webhooks.isLoading && !webhooks.error && !webhook) {
        return (
            <SettingsDialog title="Webhook">
                <NotFoundState line="Webhook not found" home={<Link to="/" />} />
            </SettingsDialog>
        )
    }

    if (webhook && delivery) {
        return (
            <SettingsDialog title={webhook.name}>
                <Link
                    to={Route.to}
                    params={{ workspace, webhook_id }}
                    activeOptions={{ exact: true, includeSearch: true }}
                    replace
                    className={cn(navItemClass, "mb-4 ml-2 w-fit max-w-full pr-2.5 text-fg-secondary max-md:-ml-2.5")}
                >
                    <ChevronLeft /> <span className="truncate">{webhook.name}</span>
                </Link>
                <DeliveryLevel workspace={workspace} webhook={webhook} webhooks={webhooks} delivery_id={delivery} />
                {dialogs}
            </SettingsDialog>
        )
    }

    const menu = webhook && commands && (
        <RowMenu
            label={`Actions for ${webhook.name}`}
            getActions={() => commandActions(commandIdsOf("webhook"), { webhook: commands })}
        />
    )

    return (
        <SettingsDialog title={webhook?.name ?? "Webhook"}>
            <SettingsGroup title="Webhook" actions={!isMobile && menu}>
                <SettingsBox>
                    <BlockState
                        error={webhooks.error}
                        errorTitle="Could not load the webhook"
                        onRetry={webhooks.onRetry}
                        isLoading={webhooks.isLoading}
                        loadingLabel="Loading the webhook"
                    >
                        {webhook && commands && (
                            <WebhookDetail
                                webhook={webhook}
                                projects={projects}
                                onEnabledChange={commands.setEnabled}
                                onEdit={commands.edit}
                                onSendTest={commands.sendTest}
                                onReplaceSecret={commands.replaceSecret}
                                menu={isMobile && menu}
                            />
                        )}
                    </BlockState>
                </SettingsBox>
            </SettingsGroup>
            {webhook && <DeliveryLog workspace={workspace} webhook_id={webhook.webhook_id} />}
            {dialogs}
        </SettingsDialog>
    )
}

type DeliveryLogProps = { workspace: string; webhook_id: string }

function DeliveryLog({ workspace, webhook_id }: DeliveryLogProps) {
    const log = useWebhookDeliveries(workspace, webhook_id)
    return (
        <WebhookDeliveries
            {...log}
            linkTo={(delivery) => (
                <Link
                    to={Route.to}
                    params={{ workspace, webhook_id }}
                    search={{ delivery: delivery.delivery_id }}
                    replace
                />
            )}
        />
    )
}

type DeliveryLevelProps = { workspace: string; webhook: Webhook; webhooks: Webhooks; delivery_id: string }

function DeliveryLevel({ workspace, webhook, webhooks, delivery_id }: DeliveryLevelProps) {
    const detail = useWebhookDelivery(workspace, webhook.webhook_id, delivery_id)
    const resend =
        webhook.is_enabled && detail.delivery && canResend(detail.delivery)
            ? () => webhooks.resend(webhook, delivery_id)
            : undefined
    usePageCommandContext({ webhookDelivery: resend && { resend } })
    return <WebhookDeliveryView {...detail} onResend={resend} />
}
