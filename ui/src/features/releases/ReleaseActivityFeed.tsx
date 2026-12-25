import { BlockState } from "@denrei/kit/components/app/block-state"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { type ReactElement, useMemo } from "react"
import { ReleaseEvent } from "./ReleaseEvent"
import { groupAdditions } from "./release-activity-text"
import type { ReleaseActivity } from "./releases-data"

export type ReleaseActivityFeedProps = {
    activity: readonly ReleaseActivity[]
    people: readonly PersonOption[]
    releases: readonly { release_id: string; version: string }[]
    linkTo: (issue_key: string) => ReactElement
    isLoading?: boolean
    error?: string
    onRetry: () => void
}

export function ReleaseActivityFeed({
    activity,
    people,
    releases,
    linkTo,
    isLoading,
    error,
    onRetry,
}: ReleaseActivityFeedProps) {
    const rows = useMemo(() => groupAdditions(activity), [activity])

    return (
        <section aria-label="Activity" className="mt-6 flex flex-col border-line-secondary border-t pt-5">
            <h2 className="mb-2 font-medium text-body text-fg-primary">Activity</h2>
            <BlockState
                error={error}
                errorTitle="Could not load activity"
                onRetry={onRetry}
                isLoading={isLoading}
                loadingLabel="Loading activity"
                empty={activity.length === 0 && <p className="text-fg-tertiary text-ui">No activity yet.</p>}
            >
                {rows.map((event) => (
                    <ReleaseEvent
                        key={event.activity_id}
                        event={event}
                        people={people}
                        releases={releases}
                        linkTo={linkTo}
                    />
                ))}
            </BlockState>
        </section>
    )
}
