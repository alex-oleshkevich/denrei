import { useMemo } from "react"
import { ActivityFeed, type ActivityFeedProps, SectionStatus } from "@/features/issues"
import { ReleaseEvent, type ReleaseEventProps } from "./ReleaseEvent"
import { groupActivity } from "./release-activity-text"
import type { ReleaseActivity } from "./releases-data"

export type ReleaseFeedProps = Omit<ActivityFeedProps<ReleaseActivity>, "describe" | "status"> &
    Pick<ReleaseEventProps, "releases" | "apps" | "linkTo"> & {
        isLoading: boolean
        hasError: boolean
        onRetry: () => void
    }

export function ReleaseFeed({
    activity,
    releases,
    apps,
    linkTo,
    isLoading,
    hasError,
    onRetry,
    ...feed
}: ReleaseFeedProps) {
    const rows = useMemo(() => groupActivity(activity), [activity])

    return (
        <ActivityFeed
            {...feed}
            status={<SectionStatus label="activity" isLoading={isLoading} hasError={hasError} onRetry={onRetry} />}
            activity={rows}
            describe={(event) => (
                <ReleaseEvent event={event} people={feed.people} releases={releases} apps={apps} linkTo={linkTo} />
            )}
        />
    )
}
