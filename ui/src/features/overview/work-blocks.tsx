import { formatShortDay } from "@denrei/kit/lib/dates"
import { Link } from "@tanstack/react-router"
import { BlockSection, linkClass } from "./overview-blocks"
import type { OverviewPullRequest, OverviewRelease } from "./overview-data"

const PULL_REQUEST_STATES = { draft: "Draft", open: "Open", merged: "Merged", closed: "Closed" } as const

export type PullRequestListProps = {
    heading?: string
    pullRequests: OverviewPullRequest[]
    projectNames?: Record<string, string>
}

export function PullRequestList({ heading = "Pull requests", pullRequests, projectNames }: PullRequestListProps) {
    return (
        <BlockSection heading={heading}>
            <ul className="divide-y divide-line-secondary">
                {pullRequests.map(({ pull_request_id, project_key, title, number, url, state }) => (
                    <li key={pull_request_id} className="py-2">
                        <p className="wrap-anywhere font-medium text-fg-primary text-ui">{title}</p>
                        <p className="text-fg-tertiary text-meta">
                            {projectNames?.[project_key] && `${projectNames[project_key]} · `}
                            {PULL_REQUEST_STATES[state]}
                            {" · "}
                            <a href={url} target="_blank" rel="noreferrer" className={linkClass}>
                                Pull request #{number}
                            </a>
                        </p>
                    </li>
                ))}
            </ul>
        </BlockSection>
    )
}

const releaseDate = ({ released_on, target_date }: OverviewRelease) => {
    if (released_on) return `Released ${formatShortDay(released_on)}`
    if (target_date) return `Ships ${formatShortDay(target_date)}`
    return "No date yet"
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
            <ul className="divide-y divide-line-secondary">
                {releases.map((release) => (
                    <li key={release.release_id} className="py-2">
                        <Link
                            to="/$workspace/projects/$key/releases/$release_id"
                            params={{ workspace, key: release.project_key, release_id: release.release_id }}
                            className="wrap-anywhere rounded-sm font-medium text-fg-primary text-ui outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus"
                        >
                            {release.name}
                        </Link>
                        <p className="text-fg-tertiary text-meta">
                            {projectNames?.[release.project_key] && `${projectNames[release.project_key]} · `}
                            {releaseDate(release)}
                        </p>
                    </li>
                ))}
            </ul>
        </BlockSection>
    )
}
