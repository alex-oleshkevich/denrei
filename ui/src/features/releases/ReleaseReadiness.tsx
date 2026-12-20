import { CollapsibleSection } from "@denrei/kit/components/app/collapsible-section"
import { formatDay, localToday } from "@denrei/kit/lib/dates"
import { CircleCheck, TriangleAlert } from "lucide-react"
import { type ReadinessReason, ReadinessReasons } from "./release-parts"

export type ReleaseReadinessProps = { reasons: readonly ReadinessReason[]; target_date: string | null }

export function ReleaseReadiness({ reasons, target_date }: ReleaseReadinessProps) {
    return (
        <CollapsibleSection title="Readiness" storageKey="release-section:readiness">
            <div className="flex flex-col gap-2">
                {reasons.length === 0 ? (
                    <p className="flex items-center gap-2 text-fg-primary text-ui">
                        <CircleCheck aria-hidden className="size-3.5 shrink-0 text-hue-green-solid" />
                        Ready
                    </p>
                ) : (
                    <ReadinessReasons reasons={reasons} />
                )}
                {target_date && target_date < localToday() && (
                    <p className="flex items-center gap-2 text-fg-secondary text-meta">
                        <TriangleAlert aria-hidden className="size-3.5 shrink-0 text-hue-amber-solid" />
                        The target date, {formatDay(target_date)}, has passed.
                    </p>
                )}
            </div>
        </CollapsibleSection>
    )
}
