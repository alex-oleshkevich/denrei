import { ProgressBar } from "@denrei/kit/components/app/progress-bar"
import { Button, buttonVariants } from "@denrei/kit/components/ui/button"
import { cn } from "@denrei/kit/lib/utils"
import { Link } from "@tanstack/react-router"
import { Fragment, type ReactNode, useState } from "react"
import { ago, compactAgo } from "@/lib/dates"
import type { OverviewEpic, TextBlock, Waiting } from "./overview-data"

const FIRST_WAITING = 5
const PERCENT = 100
const ALMOST_DONE = 0.8

const WAITING = "Waiting for you"

const LINK_PATTERN = /\[([^\]]+)\]\(((?:issue|epic|release|pull_request):[^)\s]+)\)/
export const linkClass =
    "rounded-sm underline decoration-fg-quaternary underline-offset-3 outline-none hover:decoration-current focus-visible:ring-2 focus-visible:ring-focus"

export type RenderLink = (label: string, target: string) => ReactNode

export type BlockSectionProps = { heading: string; children: ReactNode }

export function BlockSection({ heading, children }: BlockSectionProps) {
    return (
        <section>
            <h2 className="mb-2 font-medium text-fg-tertiary text-meta">{heading}</h2>
            {children}
        </section>
    )
}

type LinkedTextProps = { text: string; renderLink: RenderLink }

// split with two capture groups yields text, label, target, text, label, target, …
function LinkedText({ text, renderLink }: LinkedTextProps) {
    const parts = text.split(LINK_PATTERN)
    return parts.map((part, index) => {
        if (index % 3 === 2) return null
        // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one text never move
        return <Fragment key={index}>{index % 3 === 0 ? part : renderLink(part, parts[index + 1] ?? "")}</Fragment>
    })
}

export type BlockTextProps = { block: TextBlock; renderLink: RenderLink }

export function BlockText({ block, renderLink }: BlockTextProps) {
    return (
        <p className="wrap-anywhere max-w-[62ch] whitespace-pre-line text-body text-fg-secondary">
            <LinkedText text={block.text} renderLink={renderLink} />
        </p>
    )
}

export type BriefingProps = {
    title: string | null
    placeholder?: string
    texts: TextBlock[]
    renderLink: RenderLink
    children: ReactNode
}

export function Briefing({ title, placeholder = "No page yet.", texts, renderLink, children }: BriefingProps) {
    return (
        <section className="flex max-w-[62ch] flex-col gap-2">
            {title ? (
                <>
                    <h2 className="wrap-anywhere text-balance font-semibold text-fg-primary text-title">{title}</h2>
                    {texts.map((block) => (
                        <BlockText key={block.text} block={block} renderLink={renderLink} />
                    ))}
                </>
            ) : (
                <h2 className="text-body text-fg-tertiary">{placeholder}</h2>
            )}
            {children}
        </section>
    )
}

export type WriterLineProps = {
    workspace: string
    authorName?: string
    writtenAt: string | null
    agent?: { name: string; schedule: string }
    canEdit: boolean
    isWorkspaceWriter?: boolean
    isStarting?: boolean
    writingSessionId?: string
    problem?: { text: string; session_id: string }
    onWrite: () => void
    onChoose: () => void
}

export function WriterLine({
    workspace,
    authorName,
    writtenAt,
    agent,
    canEdit,
    isWorkspaceWriter,
    isStarting,
    writingSessionId,
    problem,
    onWrite,
    onChoose,
}: WriterLineProps) {
    const about = [authorName ?? agent?.name, writtenAt && ago(writtenAt), agent?.schedule.toLowerCase()]
        .filter(Boolean)
        .join(" · ")
    const sessionLink = (session_id: string, label: string) => (
        <Link
            to="/$workspace/sessions/$session_id"
            params={{ workspace, session_id }}
            className={cn(linkClass, "text-fg-secondary")}
        >
            {label}
        </Link>
    )

    return (
        <div className="flex flex-col gap-1 text-fg-tertiary text-meta" aria-live="polite">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {!agent
                    ? canEdit && (
                          <Button variant="outline" size="sm" onClick={onChoose}>
                              Choose an agent
                          </Button>
                      )
                    : writingSessionId
                      ? sessionLink(writingSessionId, `${agent.name} is writing…`)
                      : canEdit &&
                        (isWorkspaceWriter ? (
                            <Button variant="outline" size="sm" onClick={onChoose}>
                                Choose another agent
                            </Button>
                        ) : (
                            <Button variant="outline" size="sm" disabled={isStarting} onClick={onWrite}>
                                Write a new one
                            </Button>
                        ))}
                {canEdit && agent && !isWorkspaceWriter ? (
                    <button
                        type="button"
                        className="rounded-sm text-left outline-none hover:text-fg-secondary focus-visible:ring-2 focus-visible:ring-focus"
                        onClick={onChoose}
                    >
                        {about}
                    </button>
                ) : (
                    <span>{about}</span>
                )}
                {isWorkspaceWriter && (
                    <Link to="/$workspace/" params={{ workspace }} className={linkClass}>
                        Written with the workspace Overview
                    </Link>
                )}
            </div>
            {problem && (
                <p>
                    {problem.text} {sessionLink(problem.session_id, "Open the session")}
                </p>
            )}
        </div>
    )
}

export type NoWriterProps = { workspace: string; isProject: boolean; canEdit: boolean; onChoose: () => void }

export function NoWriter({ workspace, isProject, canEdit, onChoose }: NoWriterProps) {
    if (isProject && canEdit) {
        return (
            <section className="flex max-w-[62ch] flex-col items-start gap-2">
                <h2 className="text-balance font-semibold text-fg-primary text-title">No agent writes this page yet</h2>
                <p className="text-body text-fg-secondary">
                    One agent chosen on the workspace Overview writes a page for every project, in plain words.
                </p>
                <div className="flex flex-wrap gap-2">
                    <Link to="/$workspace/" params={{ workspace }} className={buttonVariants()}>
                        Go to the workspace Overview
                    </Link>
                    <Button variant="outline" onClick={onChoose}>
                        Choose an agent only for this project
                    </Button>
                </div>
            </section>
        )
    }

    return (
        <section className="flex max-w-[62ch] flex-col items-start gap-2">
            <h2 className="text-balance font-semibold text-fg-primary text-title">
                {canEdit ? "Choose an agent to write this page" : "No page yet"}
            </h2>
            <p className="text-body text-fg-secondary">
                {canEdit
                    ? "An agent reads what changed and tells you here what matters, in plain words. It also writes a page for every project."
                    : "Nobody chose an agent to write this page."}
            </p>
            {canEdit && <Button onClick={onChoose}>Choose an agent</Button>}
        </section>
    )
}

export type WaitingListProps = {
    workspace: string
    waiting: Waiting[]
    projectNames?: Record<string, string>
}

export function WaitingList({ workspace, waiting, projectNames }: WaitingListProps) {
    const [isExpanded, setIsExpanded] = useState(false)
    const shown = isExpanded ? waiting : waiting.slice(0, FIRST_WAITING)

    if (waiting.length === 0) return <p className="text-fg-tertiary text-meta">Nothing waits for you.</p>

    return (
        <BlockSection heading={WAITING}>
            <ul className="divide-y divide-line-secondary rounded-lg border border-line-primary bg-card">
                {shown.map((item) => (
                    <WaitingRow
                        key={item.kind === "review" ? item.issue_key : item.session_id}
                        workspace={workspace}
                        item={item}
                        projectName={item.project_key ? projectNames?.[item.project_key] : undefined}
                    />
                ))}
            </ul>
            {waiting.length > FIRST_WAITING && (
                <button
                    type="button"
                    onClick={() => setIsExpanded(!isExpanded)}
                    className="mt-1 rounded-md px-0.5 py-1.5 text-fg-tertiary text-meta outline-none hover:text-fg-secondary focus-visible:ring-2 focus-visible:ring-focus"
                >
                    {isExpanded ? "Show less" : "Show more"}
                </button>
            )}
        </BlockSection>
    )
}

type WaitingRowProps = { workspace: string; item: Waiting; projectName?: string }

function WaitingRow({ workspace, item, projectName }: WaitingRowProps) {
    const button = cn(buttonVariants({ variant: "outline", size: "sm" }))

    return (
        <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-2.5">
            <div className="min-w-0 flex-1 basis-40">
                <p className="wrap-anywhere font-medium text-fg-primary text-ui">{item.title}</p>
                <p className="text-fg-tertiary text-meta">
                    {projectName && `${projectName} · `}
                    {item.kind === "review" ? "Finished" : `${item.agent_name} asks`}
                    {item.kind === "review" &&
                        item.pull_requests.map(({ number, url }) => (
                            <span key={number}>
                                {" · "}
                                <a href={url} target="_blank" rel="noreferrer" className={linkClass}>
                                    Pull request #{number}
                                </a>
                            </span>
                        ))}
                </p>
            </div>
            {item.kind === "review" ? (
                <Link to="/$workspace/issue/$key" params={{ workspace, key: item.issue_key }} className={button}>
                    Review
                </Link>
            ) : (
                <Link
                    to="/$workspace/sessions/$session_id"
                    params={{ workspace, session_id: item.session_id }}
                    className={button}
                >
                    Answer
                </Link>
            )}
        </li>
    )
}

export type NewsListProps = { heading?: string; items: { text: string; at?: string }[]; renderLink: RenderLink }

export function NewsList({ heading = "News", items, renderLink }: NewsListProps) {
    return (
        <BlockSection heading={heading}>
            <ul className="divide-y divide-line-secondary">
                {items.map(({ text, at }) => (
                    <li key={text} className="flex items-baseline gap-2.5 py-1.5">
                        <span className="wrap-anywhere min-w-0 flex-1 text-fg-primary text-ui">
                            <LinkedText text={text} renderLink={renderLink} />
                        </span>
                        {at && (
                            <time dateTime={at} className="whitespace-nowrap text-fg-tertiary text-meta">
                                {compactAgo(at)}
                            </time>
                        )}
                    </li>
                ))}
            </ul>
        </BlockSection>
    )
}

function goalState({ state, done_count, total_count }: OverviewEpic, isWaiting: boolean) {
    if (isWaiting) return WAITING
    if (state === "planned") return "Not started"
    if (state === "done") return "Done"
    return done_count / total_count >= ALMOST_DONE ? "Almost done" : "Being built"
}

export type GoalListProps = {
    workspace: string
    heading?: string
    epics: OverviewEpic[]
    waitingEpicIds: ReadonlySet<string>
    projectNames?: Record<string, string>
}

export function GoalList({ workspace, heading = "Goals", epics, waitingEpicIds, projectNames }: GoalListProps) {
    const keys = projectNames ? [...new Set(epics.map(({ project_key }) => project_key))] : [""]

    return (
        <BlockSection heading={heading}>
            <div className="flex flex-col gap-4">
                {keys.map((key) => (
                    <div key={key}>
                        {projectNames?.[key] && (
                            <h3 className="mb-1 font-semibold text-fg-primary text-meta">{projectNames[key]}</h3>
                        )}
                        <ul className="divide-y divide-line-secondary">
                            {epics
                                .filter((epic) => !key || epic.project_key === key)
                                .map((epic) => (
                                    <GoalRow
                                        key={epic.epic_id}
                                        workspace={workspace}
                                        epic={epic}
                                        state={goalState(epic, waitingEpicIds.has(epic.epic_id))}
                                    />
                                ))}
                        </ul>
                    </div>
                ))}
            </div>
        </BlockSection>
    )
}

type GoalRowProps = { workspace: string; epic: OverviewEpic; state: string }

function GoalRow({ workspace, epic, state }: GoalRowProps) {
    const percent = epic.total_count > 0 ? Math.round((epic.done_count / epic.total_count) * PERCENT) : 0

    return (
        <li className="flex flex-col gap-1.5 py-2">
            <Link
                to="/$workspace/projects/$key/epics/$epic_id"
                params={{ workspace, key: epic.project_key, epic_id: epic.epic_id }}
                className="wrap-anywhere self-start rounded-sm font-medium text-fg-primary text-ui outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus"
            >
                {epic.title}
            </Link>
            <ProgressBar value={percent} max={PERCENT} label={epic.title} valueText={`${percent}% done`} />
            <span className={cn("text-meta", state === WAITING ? "font-medium text-primary" : "text-fg-tertiary")}>
                {state}
            </span>
        </li>
    )
}
