import { ErrorState, NotFoundState } from "@denrei/kit/components/app/route-states"
import { SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { cn } from "@denrei/kit/lib/utils"
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import { ChevronLeft } from "lucide-react"
import { useState } from "react"
import { useWorkspaceProjects } from "@/features/projects"
import { WebhookForm } from "@/features/settings/webhooks/WebhookForm"
import { WebhooksRefused } from "@/features/settings/webhooks/webhook"
import { type NewWebhook, useWebhooks } from "@/features/settings/webhooks/webhooks-data"
import { SettingsPage } from "@/layouts/SettingsLayout"
import { navItemClass } from "@/layouts/sidebar-nav"
import { useWorkspaceAccess } from "@/layouts/use-live-sync"
import { MANAGER_ROLES } from "@/lib/roles"

export const Route = createFileRoute("/$workspace/settings/webhooks_/$webhook_id/edit")({
    staticData: { title: "Edit webhook · Settings" },
    component: EditWebhookRoute,
})

type Saving = { isSubmitting?: boolean; error?: unknown }

function EditWebhookRoute() {
    const { workspace, webhook_id } = Route.useParams()
    const { role } = Route.useRouteContext().workspace
    const navigate = useNavigate()
    const hasAccess = useWorkspaceAccess(workspace)
    const webhooks = useWebhooks(workspace)
    const { projects } = useWorkspaceProjects(workspace)
    const [saving, setSaving] = useState<Saving>({})
    const webhook = webhooks.webhooks.find((candidate) => candidate.webhook_id === webhook_id)
    const home = <Link to="/" />
    const toDetail = (replace = false) =>
        navigate({ to: "/$workspace/settings/webhooks/$webhook_id", params: { workspace, webhook_id }, replace })

    if (!hasAccess) {
        return (
            <ErrorState
                line="You no longer have access to this workspace."
                onReload={() => location.reload()}
                home={home}
            />
        )
    }
    if (!MANAGER_ROLES.includes(role)) return <WebhooksRefused />
    if (webhooks.error && !webhook)
        return <ErrorState line="Could not load the webhook." onReload={webhooks.onRetry} home={home} />
    if (webhooks.isLoading)
        return (
            <SettingsPage>
                <Skeleton className="h-6 w-48" />
                <Skeleton className="mt-6 h-48 w-full" />
            </SettingsPage>
        )
    if (!webhook) return <NotFoundState line="Webhook not found" home={home} />

    const save = (input: NewWebhook) => {
        setSaving({ isSubmitting: true })
        webhooks.edit(webhook, input).then(
            () => toDetail(true),
            (error: unknown) => setSaving({ error }),
        )
    }

    return (
        <SettingsPage>
            <Link
                to="/$workspace/settings/webhooks/$webhook_id"
                params={{ workspace, webhook_id }}
                activeOptions={{ exact: true }}
                className={cn(navItemClass, "mb-4 ml-2 w-fit max-w-full pr-2.5 text-fg-secondary max-md:hidden")}
            >
                <ChevronLeft /> <span className="truncate">{webhook.name}</span>
            </Link>
            <SettingsTitle title="Edit webhook" />
            <WebhookForm
                {...saving}
                webhook={webhook}
                projects={projects}
                onSubmit={save}
                onCancel={() => toDetail()}
            />
        </SettingsPage>
    )
}
