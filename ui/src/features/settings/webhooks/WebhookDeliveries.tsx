import { BlockState } from "@denrei/kit/components/app/block-state"
import { EmptyState } from "@denrei/kit/components/app/chrome"
import { SettingsBox, SettingsGroup, SettingsRow, SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { StatusLabel } from "@denrei/kit/components/app/status-label"
import { Button } from "@denrei/kit/components/ui/button"
import {
    CodeBlock,
    CodeBlockActions,
    CodeBlockContent,
    CodeBlockCopyButton,
} from "@denrei/kit/components/ui/code-block"
import { cn } from "@denrei/kit/lib/utils"
import { CheckCircle2, CircleAlert, CircleX, Clock, History, RotateCw } from "lucide-react"
import type { ReactElement } from "react"
import { ago } from "@/lib/dates"
import { eventLabel, type WebhookDelivery } from "./webhooks-data"

const deliveryStatus = ({ state, attempts }: WebhookDelivery) => {
    if (state === "delivered") return { icon: CheckCircle2, label: "Delivered", iconClassName: "text-hue-green-solid" }
    if (state === "failed") return { icon: CircleX, label: "Failed", iconClassName: "text-error" }
    return attempts > 0
        ? { icon: RotateCw, label: "Retrying", iconClassName: "text-hue-orange-solid" }
        : { icon: Clock, label: "Queued", iconClassName: "text-fg-tertiary" }
}

const attemptsText = (attempts: number) => `${attempts} ${attempts === 1 ? "attempt" : "attempts"}`

export const canResend = ({ state, attempts }: WebhookDelivery) => state !== "queued" || attempts > 0

export type WebhookDeliveriesProps = {
    deliveries: readonly WebhookDelivery[]
    isLoading?: boolean
    error?: string
    onRetry?: () => void
    hasMore?: boolean
    isLoadingMore?: boolean
    onShowMore: () => void
    linkTo: (delivery: WebhookDelivery) => ReactElement
}

export function WebhookDeliveries({
    deliveries,
    isLoading,
    error,
    onRetry,
    hasMore,
    isLoadingMore,
    onShowMore,
    linkTo,
}: WebhookDeliveriesProps) {
    return (
        <SettingsGroup title="Deliveries" description="Kept for 7 days.">
            <SettingsBox>
                <BlockState
                    error={error}
                    errorTitle="Could not load the deliveries"
                    onRetry={onRetry}
                    isLoading={isLoading}
                    loadingLabel="Loading the deliveries"
                    empty={deliveries.length === 0 && <EmptyState icon={<History />} title="No deliveries yet" />}
                >
                    {deliveries.map((delivery) => (
                        <SettingsRow
                            key={delivery.delivery_id}
                            render={linkTo(delivery)}
                            title={eventLabel(delivery.event)}
                            description={[
                                ago(delivery.created_at),
                                delivery.http_status && `HTTP ${delivery.http_status}`,
                                delivery.attempts > 0 && attemptsText(delivery.attempts),
                            ]
                                .filter(Boolean)
                                .join(" · ")}
                            meta={<StatusLabel {...deliveryStatus(delivery)} />}
                        />
                    ))}
                </BlockState>
            </SettingsBox>
            {hasMore && (
                <Button
                    variant="ghost"
                    size="sm"
                    className="mt-2 ml-1.5 self-start"
                    disabled={isLoadingMore}
                    onClick={onShowMore}
                >
                    Show more
                </Button>
            )}
        </SettingsGroup>
    )
}

type FactRowProps = { title: string; value: string | number; className?: string }

function FactRow({ title, value, className }: FactRowProps) {
    return (
        <SettingsRow
            title={title}
            control={<span className={cn("wrap-anywhere text-fg-secondary text-ui", className)}>{value}</span>}
        />
    )
}

export type WebhookDeliveryViewProps = {
    delivery?: WebhookDelivery & { body: string | null }
    isLoading?: boolean
    error?: string
    onRetry?: () => void
    /** Absent while the delivery cannot be sent again. */
    onResend?: () => void
}

export function WebhookDeliveryView({ delivery, isLoading, error, onRetry, onResend }: WebhookDeliveryViewProps) {
    return (
        <BlockState
            error={error}
            errorTitle="Could not load the delivery"
            onRetry={onRetry}
            isLoading={isLoading}
            loadingLabel="Loading the delivery"
        >
            {delivery && (
                <>
                    <SettingsTitle
                        title={eventLabel(delivery.event)}
                        description={ago(delivery.created_at)}
                        actions={
                            onResend && (
                                <Button onClick={onResend}>
                                    <RotateCw />
                                    Send again
                                </Button>
                            )
                        }
                    />
                    <SettingsBox>
                        <SettingsRow title="Status" control={<StatusLabel {...deliveryStatus(delivery)} />} />
                        {delivery.error && (
                            <SettingsRow
                                role="alert"
                                icon={<CircleAlert aria-hidden className="text-error" />}
                                title={<span className="text-error">Error</span>}
                                description={<span className="wrap-anywhere text-error">{delivery.error}</span>}
                            />
                        )}
                        <FactRow title="Event" value={delivery.event} className="font-mono" />
                        <FactRow
                            title="Answer"
                            value={delivery.http_status ? `HTTP ${delivery.http_status}` : "None"}
                        />
                        <FactRow title="Attempts" value={delivery.attempts} className="tabular" />
                        <FactRow
                            title="Last attempt"
                            value={delivery.last_attempt_at ? ago(delivery.last_attempt_at) : "Not yet"}
                        />
                    </SettingsBox>
                    <SettingsGroup title="Sent body">
                        {delivery.body ? (
                            <CodeBlock size="sm">
                                <CodeBlockActions>
                                    <CodeBlockCopyButton value={delivery.body} />
                                </CodeBlockActions>
                                <CodeBlockContent wrap className="max-h-96">
                                    {JSON.stringify(JSON.parse(delivery.body), null, 2)}
                                </CodeBlockContent>
                            </CodeBlock>
                        ) : (
                            <SettingsBox>
                                <EmptyState icon={<Clock />} title="Not prepared yet" />
                            </SettingsBox>
                        )}
                    </SettingsGroup>
                </>
            )}
        </BlockState>
    )
}
