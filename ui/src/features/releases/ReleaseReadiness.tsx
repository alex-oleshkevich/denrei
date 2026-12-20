import { BlockState } from "@denrei/kit/components/app/block-state"
import { CircleAlert, CircleCheck, TriangleAlert } from "lucide-react"
import { useId } from "react"
import { formatDay } from "@/lib/dates"
import { ReadinessReasonList, type ReleaseReadinessData, type ReleaseStage } from "./releases-data"

export type ReleaseReadinessProps = {
    stage: ReleaseStage
    readiness: ReleaseReadinessData
    isLoading?: boolean
    error?: string
    onRetry?: () => void
}

export function ReleaseReadiness({ stage, readiness, isLoading, error, onRetry }: ReleaseReadinessProps) {
    const headingId = useId()
    if (stage === "released" || stage === "canceled") return null

    const isReady = readiness.reasons.length === 0
    return (
        <section aria-labelledby={headingId} className="flex flex-col gap-2">
            <h2 id={headingId} className="font-medium text-fg-tertiary text-ui">
                Readiness
            </h2>
            {error || isLoading ? (
                <BlockState
                    error={error}
                    errorTitle="Could not load readiness"
                    onRetry={onRetry}
                    isLoading={isLoading}
                    loadingLabel="Loading readiness"
                />
            ) : (
                <div className="flex flex-col gap-2 rounded-lg border border-line-primary px-4 py-3">
                    <div className="flex items-center gap-2 font-medium text-fg-primary text-ui">
                        {isReady ? (
                            <>
                                <CircleCheck aria-hidden className="size-4 shrink-0 text-hue-green-solid" />
                                <span>Ready</span>
                            </>
                        ) : (
                            <>
                                <CircleAlert aria-hidden className="size-4 shrink-0 text-error" />
                                <span>Not ready</span>
                            </>
                        )}
                    </div>
                    {!isReady && <ReadinessReasonList reasons={readiness.reasons} />}
                    {readiness.past_target_date && (
                        <div className="flex items-center gap-2 text-fg-secondary text-meta">
                            <TriangleAlert aria-hidden className="size-3.5 shrink-0 text-hue-amber-solid" />
                            <span>Target date {formatDay(readiness.past_target_date)} has passed.</span>
                        </div>
                    )}
                </div>
            )}
        </section>
    )
}
