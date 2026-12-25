import { useMemo } from "react"
import { ActivityFeed, type ActivityFeedProps, SectionStatus } from "@/features/issues"
import { ReleaseEvent, type ReleaseEventProps } from "./ReleaseEvent"
import { groupAdditions } from "./release-activity-text"
import type { ReleaseActivity } from "./releases-data"

export type ReleaseFeedProps = Omit<ActivityFeedProps<ReleaseActivity>, "describe"> &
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
    const rows = useMemo(() => groupAdditions(activity), [activity])

    return (
        <>
            <SectionStatus label="activity" isLoading={isLoading} hasError={hasError} onRetry={onRetry} />
            <ActivityFeed
                {...feed}
                activity={rows}
                describe={(event) => (
                    <ReleaseEvent event={event} people={feed.people} releases={releases} apps={apps} linkTo={linkTo} />
                )}
            />
        </>
    )
}
