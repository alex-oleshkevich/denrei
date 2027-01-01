import { FeedEvent } from "@denrei/kit/components/app/activity"
import { Person } from "@denrei/kit/components/app/people"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { safeUrl } from "@denrei/kit/lib/safe-url"
import { cn } from "@denrei/kit/lib/utils"
import { ChevronRight, CircleX, Wrench } from "lucide-react"
import { type ReactElement, type ReactNode, useState } from "react"
import { compactAgo } from "@/lib/dates"
import { describeReleaseActivity, isScopeChange } from "./release-activity-text"
import { IssueRef } from "./release-parts"
import type { DeliveryData, ReleaseActivity, ScopeData, ScopeIssue } from "./releases-data"

const AVATAR_SIZE = 16

export type ReleaseEventProps = {
    event: ReleaseActivity
    people: readonly PersonOption[]
    releases: readonly { release_id: string; version: string }[]
    apps: readonly { app_id: string; name: string }[]
    linkTo: (issue_key: string) => ReactElement
    defaultOpen?: boolean
}

export function ReleaseEvent({ event, people, releases, apps, linkTo, defaultOpen = false }: ReleaseEventProps) {
    const [isExpanded, setExpanded] = useState(defaultOpen)
    const { actor_id, on_behalf_of, created_at } = event
    const personOf = (user_id: string) => people.find((person) => person.id === user_id)
    const nameOf = (user_id: string) => personOf(user_id)?.name ?? "Former member"
    const versionOf = (release_id: string) =>
        releases.find((release) => release.release_id === release_id)?.version ?? "another release"
    const avatar = <Person person={personOf(actor_id)} size={AVATAR_SIZE} />
    const line = (text: ReactNode, icon: ReactNode = avatar) => (
        <div className="*:py-1">
            <FeedEvent icon={icon} time={compactAgo(created_at)}>
                {nameOf(actor_id)}
                {on_behalf_of ? ` (for ${nameOf(on_behalf_of)})` : ""} {text}
            </FeedEvent>
        </div>
    )

    if (event.kind === "release.delivery_changed") {
        const { app_id, version, from, to, category, url } = event.data as DeliveryData
        // CI can send a new link for the same status.
        const isNewLink = from === to
        const link = safeUrl(url ?? undefined)
        return line(
            <>
                {isNewLink ? "updated the link of" : "moved"}{" "}
                <span className="text-fg-secondary">
                    {apps.find((app) => app.app_id === app_id)?.name ?? "a deleted app"} {version}
                </span>
                {!isNewLink && (
                    <>
                        {" "}
                        to <span className="text-fg-secondary">{to}</span>
                    </>
                )}
                {link && (
                    <>
                        {" · "}
                        <a
                            href={link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="whitespace-nowrap rounded-sm underline underline-offset-2 outline-none hover:text-fg-primary focus-visible:ring-2 focus-visible:ring-focus"
                        >
                            CI run
                        </a>
                    </>
                )}
            </>,
            category === "failed" ? <CircleX role="img" aria-label="Failed" className="text-error" /> : avatar,
        )
    }

    if (!isScopeChange(event)) return line(describeReleaseActivity(event))

    const { issue_ids, count, late, reason, from, to, cause } = event.data as ScopeData
    const issues = issue_ids.map((issue_id) => ({
        issue_id,
        issue: event.issues?.find((issue) => issue.issue_id === issue_id),
    }))
    const [first] = issues
    const subject =
        first && count === 1 ? (
            <ScopeIssueName issue={first.issue} linkTo={linkTo} />
        ) : (
            <button
                type="button"
                aria-expanded={isExpanded}
                onClick={() => setExpanded(!isExpanded)}
                className="press-shrink inline-flex items-center gap-0.5 rounded-sm text-fg-secondary outline-none hover:text-fg-primary focus-visible:ring-2 focus-visible:ring-focus"
            >
                {count} issues
                <ChevronRight
                    aria-hidden
                    className={cn("size-3.5 transition-transform duration-150", isExpanded && "rotate-90")}
                />
            </button>
        )

    return (
        <>
            {line(
                <>
                    {event.kind === "release.issues_added" ? "added" : to ? "moved" : "removed"} {subject}
                    {late && (
                        <>
                            {" as a "}
                            <span className="text-fg-secondary">late fix</span>
                        </>
                    )}
                    {from && ` from ${versionOf(from)}`}
                    {to && ` to ${versionOf(to)}`}
                    {cause === "release" && (from ? " when it was released" : " when this release was released")}
                </>,
                late ? <Wrench aria-hidden className="text-hue-amber-solid" /> : avatar,
            )}
            {reason && <p className="wrap-anywhere mb-1.5 pl-9 text-fg-secondary text-ui">{reason}</p>}
            {isExpanded && (
                <ul className="wrap-anywhere mb-1.5 pl-9 text-fg-tertiary text-ui">
                    {issues.map(({ issue_id, issue }) => (
                        <li key={issue_id}>
                            <ScopeIssueName issue={issue} linkTo={linkTo} />
                        </li>
                    ))}
                    {count > issues.length && <li>and {count - issues.length} more</li>}
                </ul>
            )}
        </>
    )
}

type ScopeIssueNameProps = { issue: ScopeIssue | undefined; linkTo: ReleaseEventProps["linkTo"] }

function ScopeIssueName({ issue, linkTo }: ScopeIssueNameProps) {
    if (!issue) return "a deleted issue"
    const { issue_id, key, title, is_trashed } = issue
    if (is_trashed) return `${key} ${title} (in the trash)`
    return <IssueRef issue={{ issue_id, issue_key: key, title, link: linkTo(key) }} />
}
