import { FeedEvent } from "@denrei/kit/components/app/activity"
import { BlockState } from "@denrei/kit/components/app/block-state"
import { Person } from "@denrei/kit/components/app/people"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { compactAgo } from "@/lib/dates"
import { describeReleaseActivity } from "./release-activity-text"
import type { ReleaseActivity } from "./releases-data"

const AVATAR_SIZE = 16

export type ReleaseActivityFeedProps = {
    activity: readonly ReleaseActivity[]
    people: readonly PersonOption[]
    isLoading?: boolean
    error?: string
    onRetry: () => void
}

export function ReleaseActivityFeed({ activity, people, isLoading, error, onRetry }: ReleaseActivityFeedProps) {
    const personOf = (user_id: string) => people.find((person) => person.id === user_id)
    const nameOf = (user_id: string) => personOf(user_id)?.name ?? "Former member"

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
                {activity.map((event) => (
                    <FeedEvent
                        key={event.activity_id}
                        icon={<Person person={personOf(event.actor_id)} size={AVATAR_SIZE} />}
                        time={compactAgo(event.created_at)}
                    >
                        {nameOf(event.actor_id)}
                        {event.on_behalf_of ? ` (for ${nameOf(event.on_behalf_of)})` : ""}{" "}
                        {describeReleaseActivity(event)}
                    </FeedEvent>
                ))}
            </BlockState>
        </section>
    )
}
