import { List, ListRow, RowTitleLink } from "@denrei/kit/components/app/list"
import { ProgressBar } from "@denrei/kit/components/app/progress-bar"
import { buttonVariants } from "@denrei/kit/components/ui/button"
import { formatShortDay } from "@denrei/kit/lib/dates"
import { cn } from "@denrei/kit/lib/utils"
import { Link } from "@tanstack/react-router"
import { Fragment, type ReactElement, type ReactNode, useState } from "react"
import type { OverviewEpic, OverviewProject, OverviewPullRequest, OverviewRelease, Waiting } from "./overview-data"

const FIRST_WAITING = 5
const PERCENT = 100

const PULL_REQUEST_STATES = { draft: "Draft", open: "Open", merged: "Merged", closed: "Closed" } as const

export type BlockSectionProps = { heading: string; className?: string; children: ReactNode }

export function BlockSection({ heading, className, children }: BlockSectionProps) {
    return (
        <section>
            <h2 className="mb-1 font-semibold text-fg-primary text-ui">{heading}</h2>
            <List aria-label={heading} className={className}>
                {children}
            </List>
        </section>
    )
}

export type OverviewRowProps = {
    title: string
    link?: ReactElement
    meta?: ReactNode
    value?: ReactNode
    className?: string
}

/** One row of every Overview section: the title opens the thing, with a muted line and a value at the right. */
export function OverviewRow({ title, link, meta, value, className }: OverviewRowProps) {
    return (
        <ListRow
            variant="inset"
            className={cn("h-auto min-h-8 py-1 max-md:min-h-touch", !link && "hover:bg-transparent", className)}
        >
            <span className="flex min-w-0 flex-1 flex-col">
                <RowTitleLink link={link} className="wrap-anywhere line-clamp-2 font-normal text-fg-secondary">
                    {title}
                </RowTitleLink>
                {meta && <span className="wrap-anywhere line-clamp-2 text-fg-tertiary text-meta">{meta}</span>}
            </span>
            {value && <span className="shrink-0 whitespace-nowrap text-fg-tertiary text-meta">{value}</span>}
        </ListRow>
    )
}

const joined = (parts: ReactNode[]) =>
    parts.filter(Boolean).map((part, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one line never move
        <Fragment key={index}>
            {index > 0 && " · "}
            {part}
        </Fragment>
    ))

export type WaitingListProps = { workspace: string; waiting: Waiting[]; projectNames?: Record<string, string> }

export function WaitingList({ workspace, waiting, projectNames }: WaitingListProps) {
    const [isExpanded, setIsExpanded] = useState(false)
    const shown = isExpanded ? waiting : waiting.slice(0, FIRST_WAITING)

    return (
        <div>
            <BlockSection heading="Waiting for you" className="rounded-lg border border-line-primary bg-card p-1">
                {shown.map((item) => (
                    <WaitingRow
                        key={item.kind === "review" ? item.issue_key : item.session_id}
                        workspace={workspace}
                        item={item}
                        projectName={item.project_key ? projectNames?.[item.project_key] : undefined}
                    />
                ))}
            </BlockSection>
            {waiting.length > FIRST_WAITING && (
                <button
                    type="button"
                    onClick={() => setIsExpanded(!isExpanded)}
                    className="press-shrink mt-1 rounded-md px-0.5 py-1.5 text-fg-tertiary text-meta outline-none hover:text-fg-secondary focus-visible:ring-2 focus-visible:ring-focus"
                >
                    {isExpanded ? "Show less" : "Show more"}
                </button>
            )}
        </div>
    )
}

type WaitingRowProps = { workspace: string; item: Waiting; projectName?: string }

function WaitingRow({ workspace, item, projectName }: WaitingRowProps) {
    const isReview = item.kind === "review"
    const link = isReview ? (
        <Link to="/$workspace/issue/$key" params={{ workspace, key: item.issue_key }} />
    ) : (
        <Link to="/$workspace/sessions/$session_id" params={{ workspace, session_id: item.session_id }} />
    )
    const pullRequests = isReview
        ? item.pull_requests.map(({ number, url }) => (
              <a
                  key={number}
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Pull request #${number}`}
                  className="press-row relative z-[1] rounded-sm hover:text-fg-secondary focus-visible:outline-2 focus-visible:outline-focus"
              >
                  #{number}
              </a>
          ))
        : []

    return (
        <OverviewRow
            title={isReview ? item.title : item.question}
            link={link}
            className="mx-0 px-2.5"
            meta={joined([projectName, !isReview && `${item.agent_name} asks`, ...pullRequests])}
            value={
                <span aria-hidden className={buttonVariants({ variant: "secondary", size: "sm" })}>
                    {isReview ? "Review" : "Answer"}
                </span>
            }
        />
    )
}

export type ProjectListProps = { workspace: string; projects: OverviewProject[] }

export function ProjectList({ workspace, projects }: ProjectListProps) {
    return (
        <BlockSection heading="Projects">
            {projects.map(({ key, name, title }) => (
                <OverviewRow
                    key={key}
                    title={name}
                    meta={title}
                    link={<Link to="/$workspace/projects/$key/overview" params={{ workspace, key }} />}
                />
            ))}
        </BlockSection>
    )
}

export type ItemListProps = { heading: string; items: { text: string; link?: ReactElement }[] }

export function ItemList({ heading, items }: ItemListProps) {
    return (
        <BlockSection heading={heading}>
            {items.map(({ text, link }) => (
                <OverviewRow key={text} title={text} link={link} />
            ))}
        </BlockSection>
    )
}

export type GoalListProps = {
    workspace: string
    heading?: string
    epics: OverviewEpic[]
    projectNames?: Record<string, string>
}

export function GoalList({ workspace, heading = "Goals", epics, projectNames }: GoalListProps) {
    return (
        <BlockSection heading={heading}>
            {epics.map((epic) => {
                const percent = epic.total_count > 0 ? Math.round((epic.done_count / epic.total_count) * PERCENT) : 0
                return (
                    <OverviewRow
                        key={epic.epic_id}
                        title={epic.title}
                        meta={projectNames?.[epic.project_key]}
                        link={
                            <Link
                                to="/$workspace/projects/$key/epics/$epic_id"
                                params={{ workspace, key: epic.project_key, epic_id: epic.epic_id }}
                            />
                        }
                        value={
                            <ProgressBar
                                value={percent}
                                max={PERCENT}
                                label={epic.title}
                                valueText={`${percent}% done`}
                                className="w-16"
                            />
                        }
                    />
                )
            })}
        </BlockSection>
    )
}

export type PullRequestListProps = {
    heading?: string
    pullRequests: OverviewPullRequest[]
    projectNames?: Record<string, string>
}

export function PullRequestList({ heading = "Pull requests", pullRequests, projectNames }: PullRequestListProps) {
    return (
        <BlockSection heading={heading}>
            {pullRequests.map(({ pull_request_id, project_key, title, url, state }) => (
                <OverviewRow
                    key={pull_request_id}
                    title={title}
                    meta={projectNames?.[project_key]}
                    link={<a href={url} target="_blank" rel="noreferrer" />}
                    value={PULL_REQUEST_STATES[state]}
                />
            ))}
        </BlockSection>
    )
}

const releaseDate = ({ released_on, target_date }: OverviewRelease) => {
    if (released_on) return `Released ${formatShortDay(released_on)}`
    return target_date && formatShortDay(target_date)
}

export type ReleaseListProps = {
    workspace: string
    heading?: string
    releases: OverviewRelease[]
    projectNames?: Record<string, string>
}

export function ReleaseList({ workspace, heading = "Releases", releases, projectNames }: ReleaseListProps) {
    return (
        <BlockSection heading={heading}>
            {releases.map((release) => (
                <OverviewRow
                    key={release.release_id}
                    title={release.name}
                    meta={projectNames?.[release.project_key]}
                    link={
                        <Link
                            to="/$workspace/projects/$key/releases/$release_id"
                            params={{ workspace, key: release.project_key, release_id: release.release_id }}
                        />
                    }
                    value={releaseDate(release)}
                />
            ))}
        </BlockSection>
    )
}
