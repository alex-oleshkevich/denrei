import { NotFoundState } from "@denrei/kit/components/app/route-states"
import { SettingsRow } from "@denrei/kit/components/app/settings/layout"
import { StatusLabel } from "@denrei/kit/components/app/status-label"
import { Button } from "@denrei/kit/components/ui/button"
import { Switch } from "@denrei/kit/components/ui/switch"
import { Link } from "@tanstack/react-router"
import {
    CheckCircle2,
    CircleAlert,
    CircleDashed,
    CircleX,
    KeyRound,
    Pencil,
    Send,
    TriangleAlert,
    Webhook,
} from "lucide-react"
import type { ReactNode } from "react"
import type { ProjectData } from "@/features/projects"
import { formatDate } from "@/lib/dates"
import { SettingsLinkRow, type SettingsLinkRowProps, urlHost } from "../SettingsLinkRow"
import { ALL_EVENTS, WEBHOOK_EVENT_GROUPS, type Webhook as WebhookData } from "./webhooks-data"

const STATUS = {
    on: { icon: CheckCircle2, label: "On", iconClassName: "text-hue-green-solid" },
    off: { icon: CircleDashed, label: "Off", iconClassName: "text-fg-tertiary" },
    failing: { icon: TriangleAlert, label: "Failing", iconClassName: "text-hue-orange-solid" },
    turnedOff: { icon: CircleX, label: "Turned off", iconClassName: "text-error" },
}

const codeClass = "wrap-anywhere font-mono text-fg-secondary text-meta"

const statusOf = (webhook: WebhookData) => {
    if (webhook.disabled_reason) return STATUS.turnedOff
    if (!webhook.is_enabled) return STATUS.off
    return webhook.failing_since ? STATUS.failing : STATUS.on
}

const eventsText = (events: readonly string[]) => {
    if (events.includes(ALL_EVENTS)) return "All events"
    return WEBHOOK_EVENT_GROUPS.flatMap((eventGroup) =>
        eventGroup.events.every((event) => events.includes(event.name))
            ? [eventGroup.allLabel]
            : eventGroup.events.filter((event) => events.includes(event.name)).map((event) => event.label),
    ).join(", ")
}

const projectsText = (webhook: WebhookData, projects: readonly ProjectData[]) => {
    if (webhook.project_ids === null) return "All projects"
    if (webhook.project_ids.length === 0) return "The picked projects were deleted, so no events are sent."
    return projects
        .filter((project) => webhook.project_ids?.includes(project.project_id))
        .map((project) => project.name)
        .join(", ")
}

export function WebhooksRefused() {
    return <NotFoundState line="Only owners and admins can manage webhooks." home={<Link to="/" />} />
}

export type WebhookRowProps = Pick<SettingsLinkRowProps, "link" | "getActions" | "onFocusChange"> & {
    webhook: WebhookData
}

export function WebhookRow({ webhook, ...props }: WebhookRowProps) {
    return (
        <SettingsLinkRow
            {...props}
            icon={<Webhook aria-hidden />}
            title={webhook.name}
            description={urlHost(webhook.url)}
            status={<StatusLabel {...statusOf(webhook)} />}
        />
    )
}

export type WebhookDetailProps = {
    webhook: WebhookData
    projects: readonly ProjectData[]
    onEnabledChange: (is_enabled: boolean) => void
    onEdit: () => void
    onSendTest: () => void
    onReplaceSecret: () => void
    /** The "···" menu on phones: it holds Edit and Send test. */
    menu?: ReactNode
}

/** The webhook's rows, for a SettingsBox. */
export function WebhookDetail({
    webhook,
    projects,
    onEnabledChange,
    onEdit,
    onSendTest,
    onReplaceSecret,
    menu,
}: WebhookDetailProps) {
    const host = urlHost(webhook.url)

    return (
        <>
            <SettingsRow
                icon={<Webhook aria-hidden />}
                title={
                    <span className="block truncate" title={webhook.name}>
                        {webhook.name}
                    </span>
                }
                description={
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="truncate" title={host}>
                            {host}
                        </span>
                        <StatusLabel {...statusOf(webhook)} />
                    </span>
                }
                menu={menu}
                control={
                    !menu && (
                        <span className="flex gap-1.5">
                            <Button variant="outline" size="sm" onClick={onEdit}>
                                <Pencil />
                                Edit
                            </Button>
                            <Button variant="outline" size="sm" disabled={!webhook.is_enabled} onClick={onSendTest}>
                                <Send />
                                Send test
                            </Button>
                        </span>
                    )
                }
            />
            {webhook.disabled_reason ? (
                <SettingsRow
                    role="alert"
                    icon={<CircleAlert aria-hidden className="text-error" />}
                    title={<span className="text-error">Turned off by Denrei</span>}
                    description={
                        <span className="wrap-anywhere text-error">
                            {webhook.failing_since && `Failing since ${formatDate(webhook.failing_since)}. `}
                            {webhook.disabled_reason}
                        </span>
                    }
                />
            ) : (
                webhook.is_enabled &&
                webhook.failing_since && (
                    <SettingsRow
                        role="alert"
                        icon={<TriangleAlert aria-hidden className="text-hue-orange-solid" />}
                        title={`Failing since ${formatDate(webhook.failing_since)}`}
                        description="Denrei turns the webhook off after 3 days without a successful delivery."
                    />
                )
            )}
            <SettingsRow
                title="Send events"
                control={
                    <Switch checked={webhook.is_enabled} onCheckedChange={onEnabledChange} aria-label="Send events" />
                }
            />
            <SettingsRow
                title="Projects"
                description={<span className="wrap-anywhere">{projectsText(webhook, projects)}</span>}
            />
            <SettingsRow
                title="Events"
                description={<span className="wrap-anywhere">{eventsText(webhook.events)}</span>}
            />
            <SettingsRow
                title="Signing secret"
                description="Shown once when created."
                control={
                    <Button variant="outline" size="sm" onClick={onReplaceSecret}>
                        <KeyRound />
                        Replace
                    </Button>
                }
            />
            <SettingsRow
                title="Checking a request"
                description={
                    <span className="flex flex-col gap-1.5">
                        <span>
                            Each request carries <code className={codeClass}>Denrei-Timestamp</code> and{" "}
                            <code className={codeClass}>Denrei-Signature: v1=&lt;hex&gt;</code>, the HMAC-SHA256 of{" "}
                            <code className={codeClass}>&lt;timestamp&gt;.&lt;body&gt;</code> with the secret.
                        </span>
                        <span>
                            The same <code className={codeClass}>Idempotency-Key</code> can arrive twice: handle it
                            once. Events can arrive out of order: compare their{" "}
                            <code className={codeClass}>created_at</code>.
                        </span>
                    </span>
                }
            />
        </>
    )
}
