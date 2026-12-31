import { ErrorState } from "@denrei/kit/components/app/route-states"
import { SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { cn } from "@denrei/kit/lib/utils"
import { createFileRoute, Link, useBlocker, useNavigate } from "@tanstack/react-router"
import { ChevronLeft } from "lucide-react"
import { useState } from "react"
import { useWorkspaceProjects } from "@/features/projects"
import { WebhookForm } from "@/features/settings/webhooks/WebhookForm"
import { WebhooksRefused } from "@/features/settings/webhooks/webhook"
import { WebhookSecretDialog } from "@/features/settings/webhooks/webhook-dialogs"
import { type NewWebhook, useWebhooks } from "@/features/settings/webhooks/webhooks-data"
import { SettingsPage } from "@/layouts/SettingsLayout"
import { navItemClass } from "@/layouts/sidebar-nav"
import { useWorkspaceAccess } from "@/layouts/use-live-sync"
import { MANAGER_ROLES } from "@/lib/roles"

export const Route = createFileRoute("/$workspace/settings/webhooks_/new")({
    staticData: { title: "New webhook · Settings" },
    component: NewWebhookRoute,
})

type Saving = { isSubmitting?: boolean; error?: unknown }

function NewWebhookRoute() {
    const { workspace } = Route.useParams()
    const { role } = Route.useRouteContext().workspace
    const navigate = useNavigate()
    const hasAccess = useWorkspaceAccess(workspace)
    const webhooks = useWebhooks(workspace)
    const { projects } = useWorkspaceProjects(workspace)
    const [saving, setSaving] = useState<Saving>({})
    const [created, setCreated] = useState<{ webhook_id: string; secret: string }>()
    useBlocker({ disabled: !saving.isSubmitting || !!created, shouldBlockFn: () => true })
    const toList = () => navigate({ to: "/$workspace/settings/webhooks", params: { workspace } })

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

    const create = (input: NewWebhook) => {
        setSaving({ isSubmitting: true })
        webhooks.create(input).then(setCreated, (error: unknown) => setSaving({ error }))
    }

    return (
        <SettingsPage>
            <Link
                to="/$workspace/settings/webhooks"
                params={{ workspace }}
                activeOptions={{ exact: true }}
                className={cn(navItemClass, "mb-4 ml-2 w-fit max-w-full pr-2.5 text-fg-secondary max-md:hidden")}
            >
                <ChevronLeft /> Webhooks
            </Link>
            <SettingsTitle title="New webhook" />
            <WebhookForm {...saving} projects={projects} onSubmit={create} onCancel={toList} />
            {created && (
                <WebhookSecretDialog
                    secret={created.secret}
                    onClose={() =>
                        navigate({
                            to: "/$workspace/settings/webhooks/$webhook_id",
                            params: { workspace, webhook_id: created.webhook_id },
                            replace: true,
                        })
                    }
                />
            )}
        </SettingsPage>
    )
}
