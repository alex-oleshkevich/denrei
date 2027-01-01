import { FeedEvent } from "@denrei/kit/components/app/activity"
import type { AgentChange } from "@denrei/kit/components/app/agent-change"
import { Person } from "@denrei/kit/components/app/people"
import { cn } from "@denrei/kit/lib/utils"
import { GitFork } from "lucide-react"
import { memo } from "react"
import { compactAgo } from "@/lib/dates"
import { ActivityFeed, type ActivityFeedProps } from "./ActivityFeed"
import { type ActivityLookups, describeActivity } from "./activity-text"
import type { ActivityData } from "./issue-feed-data"
import { AVATAR_SIZE } from "./issues-data"

const PULL_REQUEST_VERBS: Record<string, string> = {
    "pull_request.opened": "opened",
    "pull_request.closed": "closed",
    "pull_request.reopened": "reopened",
    "pull_request.merged": "merged",
    "pull_request.approved": "approved",
    "pull_request.ci_failed": "woke the agent: CI failed on",
    "pull_request.reviewed": "woke the agent: review on",
}

export type IssueActivityProps = ActivityLookups &
    Omit<ActivityFeedProps<ActivityData>, "describe" | "people" | "isReadOnly">

export const IssueActivity = memo(function IssueActivity({
    people,
    statuses,
    labels,
    releases,
    apps,
    epics,
    ...feed
}: IssueActivityProps) {
    const personOf = (user_id: string) => people.find((person) => person.id === user_id)
    const nameOf = (user_id: string) => personOf(user_id)?.name ?? "Former member"
    const describe = (event: ActivityData, change?: AgentChange) => {
        const pullRequestVerb = PULL_REQUEST_VERBS[event.kind]
        if (pullRequestVerb) {
            const { login, path, number, title, blocked_by_criteria } = event.data
            const blockedByCriteria = event.kind === "pull_request.merged" && blocked_by_criteria === true
            return (
                <FeedEvent
                    icon={<GitFork />}
                    time={compactAgo(event.created_at)}
                    change={change}
                    singleLine={!blockedByCriteria}
                >
                    <span className={cn(!blockedByCriteria && "max-w-32 shrink-0 truncate")}>{String(login)} </span>
                    <span>{pullRequestVerb} </span>
                    <a
                        href={`https://github.com/${String(path)}/pull/${String(number)}`}
                        target="_blank"
                        rel="noreferrer"
                        className={cn(
                            "rounded-sm text-fg-secondary outline-none hover:text-fg-primary hover:underline focus-visible:ring-2 focus-visible:ring-focus",
                            !blockedByCriteria && "truncate",
                        )}
                    >
                        #{String(number)} {String(title)}
                    </a>
                    {blockedByCriteria &&
                        ". Issue stayed open because required acceptance criteria still need to pass."}
                </FeedEvent>
            )
        }

        return (
            <FeedEvent
                icon={event.actor_name ? <GitFork /> : <Person person={personOf(event.actor_id)} size={AVATAR_SIZE} />}
                time={compactAgo(event.created_at)}
                change={change}
            >
                {event.actor_name ?? nameOf(event.actor_id)}
                {event.on_behalf_of ? ` (for ${nameOf(event.on_behalf_of)})` : ""}{" "}
                {describeActivity(event, { people, statuses, labels, releases, apps, epics })}
            </FeedEvent>
        )
    }

    return <ActivityFeed {...feed} people={people} describe={describe} />
})
