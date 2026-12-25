import { BarChart } from "@denrei/kit/components/app/bar-chart"
import { Lightbox } from "@denrei/kit/components/app/lightbox"
import { useState } from "react"
import { formatDate } from "@/lib/dates"
import { BlockSection, GoalRow, linkClass, StateText } from "./overview-blocks"
import type {
    OverviewChart,
    OverviewGoal,
    OverviewPicture,
    OverviewPullRequest,
    OverviewRelease,
} from "./overview-sample"

export type PullRequestListProps = {
    heading?: string
    pullRequests: OverviewPullRequest[]
    projectNames?: Record<string, string>
    onOpenPullRequest: () => void
}

export function PullRequestList({
    heading = "Pull requests",
    pullRequests,
    projectNames,
    onOpenPullRequest,
}: PullRequestListProps) {
    return (
        <BlockSection heading={heading}>
            <ul className="divide-y divide-line-secondary">
                {pullRequests.map(({ pull_request_id, project_key, name, number, state }) => (
                    <li key={pull_request_id} className="py-2">
                        <p className="wrap-anywhere font-medium text-fg-primary text-ui">{name}</p>
                        <p className="text-fg-tertiary text-meta">
                            {projectNames && `${projectNames[project_key]} · `}
                            <StateText state={state} />
                            {" · "}
                            <button type="button" className={linkClass} onClick={onOpenPullRequest}>
                                Pull request #{number}
                            </button>
                        </p>
                    </li>
                ))}
            </ul>
        </BlockSection>
    )
}

export type ReleaseBlockProps = { heading?: string; release: OverviewRelease; goals: OverviewGoal[] }

export function ReleaseBlock({ heading = "Release", release, goals }: ReleaseBlockProps) {
    return (
        <BlockSection heading={heading}>
            <p className="font-semibold text-fg-primary text-ui">{release.name}</p>
            <p className="text-fg-tertiary text-meta">
                {formatDate(release.date)} · <StateText state={release.state} />
            </p>
            <ul className="mt-1 divide-y divide-line-secondary">
                {goals.map((goal) => (
                    <GoalRow key={goal.goal_id} goal={goal} />
                ))}
            </ul>
        </BlockSection>
    )
}

export type PictureGridProps = { heading?: string; pictures: OverviewPicture[] }

export function PictureGrid({ heading = "Pictures", pictures }: PictureGridProps) {
    const [open, setOpen] = useState<number | null>(null)

    return (
        <BlockSection heading={heading}>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3">
                {pictures.map(({ picture_id, caption, url }, index) => (
                    <li key={picture_id}>
                        <button
                            type="button"
                            onClick={() => setOpen(index)}
                            className="flex w-full flex-col gap-1.5 rounded-card text-left outline-none focus-visible:ring-2 focus-visible:ring-focus"
                        >
                            <img
                                src={url}
                                alt=""
                                className="aspect-[16/10] w-full rounded-card border border-line-secondary object-cover"
                            />
                            <span className="text-fg-secondary text-meta">{caption}</span>
                        </button>
                    </li>
                ))}
            </ul>
            <Lightbox
                images={pictures.map(({ picture_id, caption, url }) => ({ id: picture_id, name: caption, url }))}
                index={open}
                onIndexChange={setOpen}
                onClose={() => setOpen(null)}
            />
        </BlockSection>
    )
}

export type ChartBlockProps = { heading?: string; chart: OverviewChart }

export function ChartBlock({ heading = "Chart", chart }: ChartBlockProps) {
    return (
        <BlockSection heading={heading}>
            <BarChart title={chart.title} bars={chart.bars} formatValue={(value) => `${value} done`} />
        </BlockSection>
    )
}
