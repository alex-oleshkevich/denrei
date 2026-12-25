import { DatePicker } from "@denrei/kit/components/app/pickers"
import { PropGroup, PropRow } from "@denrei/kit/components/app/properties"
import { Button } from "@denrei/kit/components/ui/button"
import { formatShortDay } from "@denrei/kit/lib/dates"
import { Boxes, CalendarCheck, CalendarDays, Lock, Pencil } from "lucide-react"
import type { ReactElement, ReactNode } from "react"
import { StatusIcon } from "@/features/issues"
import { isOpenRelease } from "./release-parts"
import type { ReleaseView } from "./releases-data"

const PLAIN_ROW = "hover:bg-transparent hover:text-fg-secondary"

export type ReleaseAppData = { app_id: string; name: string; version: string; live_version: string | null }

export type ReleasePropertiesProps = {
    release: Pick<ReleaseView, "status" | "stage" | "target_date" | "released_on" | "deleted_at">
    apps: readonly ReleaseAppData[]
    wrapStatus?: (trigger: ReactElement) => ReactNode
    onTargetDateChange: (target_date: string | null) => void
    onChangeApps: () => void
}

export function ReleaseProperties({
    release,
    apps,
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
                {apps.length === 0 && <p className="px-2 text-fg-tertiary text-ui">No apps</p>}
                {apps.map((app) => (
                    <PropRow key={app.app_id} render={<div />} icon={<Boxes />} className={PLAIN_ROW}>
                        {app.name} <span className="tabular">{app.version}</span>
                        {app.live_version && app.live_version !== app.version && (
                            <span className="tabular text-fg-tertiary"> · live {app.live_version}</span>
                        )}
                    </PropRow>
                ))}
            </PropGroup>
        </>
    )
}
