import { DatePicker } from "@denrei/kit/components/app/pickers"
import { PropGroup, PropRow } from "@denrei/kit/components/app/properties"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { formatShortDay } from "@denrei/kit/lib/dates"
import { CalendarCheck, CalendarDays, CircleAlert, ExternalLink, Lock, Pencil } from "lucide-react"
import type { ReactElement, ReactNode } from "react"
import { type DeliveryStatus, DeliveryStatusIcon } from "@/features/apps"
import { StatusIcon } from "@/features/issues"
import { DeliveryStatusPicker } from "./DeliveryStatusPicker"
import { type ReleaseEpicData, ReleaseEpics } from "./ReleaseEpics"
import { isOpenRelease } from "./release-parts"
import type { ReleaseView } from "./releases-data"

const PLAIN_ROW = "hover:bg-transparent hover:text-fg-secondary"

export type ReleasePropertiesProps = {
    release: Pick<ReleaseView, "status" | "stage" | "target_date" | "released_on" | "deleted_at">
    epics?: readonly ReleaseEpicData[]
    /** One `ReleaseAppProperty` for each app of the release. */
    children?: ReactNode
    wrapStatus?: (trigger: ReactElement) => ReactNode
    onTargetDateChange: (target_date: string | null) => void
    onChangeApps: () => void
}

export function ReleaseProperties({
    release,
    epics,
    children,
    wrapStatus,
    onTargetDateChange,
    onChangeApps,
}: ReleasePropertiesProps) {
    const { status, target_date, released_on } = release
    const isTrashed = release.deleted_at !== null

    return (
        <>
            <PropGroup title={<span className="@max-5xl/panel:sr-only">Properties</span>}>
                {wrapStatus ? (
                    wrapStatus(<PropRow icon={<StatusIcon status={status} />}>{status.name}</PropRow>)
                ) : (
                    <PropRow render={<div />} icon={<StatusIcon status={status} />} className={PLAIN_ROW}>
                        {status.name}
                    </PropRow>
                )}
                {release.stage === "stabilizing" && (
                    <PropRow render={<div />} icon={<Lock />} className={PLAIN_ROW}>
                        Scope locked
                    </PropRow>
                )}
                <DatePicker
                    value={target_date ?? undefined}
                    clearLabel="Remove target date"
                    title="Target date"
                    onChange={(date) => onTargetDateChange(date ?? null)}
                >
                    <PropRow disabled={isTrashed} icon={<CalendarDays />}>
                        <span className="text-fg-tertiary">{target_date ? "Target" : "Target date"}</span>{" "}
                        {target_date && formatShortDay(target_date)}
                    </PropRow>
                </DatePicker>
                {release.stage === "released" && released_on && (
                    <PropRow render={<div />} icon={<CalendarCheck />} className={PLAIN_ROW}>
                        <span className="text-fg-tertiary">Released</span> {formatShortDay(released_on)}
                    </PropRow>
                )}
            </PropGroup>
            <PropGroup
                title="Apps"
                action={
                    !isTrashed &&
                    isOpenRelease(release) && (
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Change apps"
                            title="Change apps"
                            className="text-fg-tertiary"
                            onClick={onChangeApps}
                        >
                            <Pencil />
                        </Button>
                    )
                }
            >
                {children || <p className="px-2 text-fg-tertiary text-ui">No apps</p>}
            </PropGroup>
            {epics && <ReleaseEpics epics={epics} />}
        </>
    )
}

export type ReleaseAppPropertyProps = {
    name: string
    version: string
    liveVersion: string | null
    /** Already checked: only http or https. */
    url?: string
    /** Missing while the app's statuses load. */
    status?: DeliveryStatus
    statuses: readonly DeliveryStatus[]
    /** Set when the statuses did not load. */
    onRetry?: () => void
    disabled: boolean
    onChange: (delivery_status_id: string) => void
}

export function ReleaseAppProperty({
    name,
    version,
    liveVersion,
    url,
    status,
    statuses,
    onRetry,
    disabled,
    onChange,
}: ReleaseAppPropertyProps) {
    const label = (state: ReactNode) => (
        <span className="flex gap-3">
            <span className="min-w-0 flex-1 truncate">{name}</span>
            <span className="max-w-1/2 shrink-0 truncate">{state}</span>
        </span>
    )

    return (
        <div className="pb-1.5">
            {onRetry ? (
                <PropRow icon={<CircleAlert className="text-error" />} onClick={onRetry}>
                    {label("Retry")}
                </PropRow>
            ) : status ? (
                <DeliveryStatusPicker value={status.delivery_status_id} statuses={statuses} onChange={onChange}>
                    <PropRow disabled={disabled} icon={<DeliveryStatusIcon status={status} />}>
                        {label(status.name)}
                    </PropRow>
                </DeliveryStatusPicker>
            ) : (
                <PropRow disabled icon={<Skeleton className="size-3.5 rounded-full" />}>
                    {label(null)}
                </PropRow>
            )}
            <div className="flex gap-3 pr-2 pl-8.5 text-fg-tertiary text-meta max-md:items-center">
                <span className="tabular min-w-0 flex-1 truncate">
                    {version}
                    {liveVersion && liveVersion !== version && ` · live ${liveVersion}`}
                </span>
                {url && (
                    <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex shrink-0 items-center gap-1 rounded-sm outline-none hover:text-fg-primary focus-visible:ring-2 focus-visible:ring-focus max-md:min-h-touch"
                    >
                        CI run
                        <ExternalLink aria-hidden className="size-3" />
                    </a>
                )}
            </div>
        </div>
    )
}
