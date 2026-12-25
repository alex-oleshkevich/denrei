import { ProgressBar } from "@denrei/kit/components/app/progress-bar"
import { Button, buttonVariants } from "@denrei/kit/components/ui/button"
import { Input } from "@denrei/kit/components/ui/input"
import { cn } from "@denrei/kit/lib/utils"
import { Check } from "lucide-react"
import { type ReactNode, useEffect, useRef } from "react"
import { compactAgo } from "@/lib/dates"
import {
    type Briefing as BriefingData,
    type OverviewAction,
    type OverviewGoal,
    type OverviewNotification,
    type OverviewProject,
    WAITING,
} from "./overview-sample"

const FIRST_ACTIONS = 5
const PERCENT = 100

const headingClass = "mb-2 font-medium text-fg-tertiary text-meta"
export const linkClass =
    "rounded-sm underline decoration-fg-quaternary underline-offset-3 outline-none hover:decoration-current focus-visible:ring-2 focus-visible:ring-focus"

export type BriefingProps = {
    briefing?: BriefingData
    headline: string
    isWriting: boolean
    onWrite: () => void
    renderLink: (project_key: string, text: string) => ReactNode
}

export function Briefing({ briefing, headline, isWriting, onWrite, renderLink }: BriefingProps) {
    return (
        <section className="flex max-w-[62ch] flex-col gap-2">
            {briefing ? (
                <>
                    <h2 className="text-balance font-semibold text-fg-primary text-title">{headline}</h2>
                    {briefing.paragraphs.map(({ project_key, parts }) => (
                        <p key={parts.join()} className="text-body text-fg-secondary">
                            {parts.map((part) =>
                                typeof part === "string" ? part : renderLink(project_key, part.link),
                            )}
                        </p>
                    ))}
                </>
            ) : (
                <h2 className="text-body text-fg-tertiary">No briefing yet.</h2>
            )}
            <div>
                <Button variant="outline" size="sm" aria-live="polite" onClick={() => isWriting || onWrite()}>
                    {isWriting ? "Writing…" : "Write a new one"}
                </Button>
            </div>
        </section>
    )
}

export type ActionListProps = {
    actions: OverviewAction[]
    results: Record<string, string>
    writingFor?: string
    projectNames?: Record<string, string>
    isExpanded: boolean
    onToggleExpanded: () => void
    onResult: (action_id: string, result?: string) => void
    onWriteAnswer: (action_id?: string) => void
    onOpenPullRequest: () => void
}

export function ActionList({ actions, results, isExpanded, onToggleExpanded, ...row }: ActionListProps) {
    const shown = isExpanded ? actions : actions.slice(0, FIRST_ACTIONS)
    const isAllDone = actions.every(({ action_id }) => results[action_id])

    return (
        <section>
            <h2 className={headingClass}>Actions</h2>
            {shown.length > 0 && (
                <ul className="divide-y divide-line-secondary rounded-lg border border-line-primary bg-card">
                    {shown.map((action) => (
                        <ActionRow key={action.action_id} action={action} result={results[action.action_id]} {...row} />
                    ))}
                </ul>
            )}
            {actions.length > FIRST_ACTIONS && (
                <button
                    type="button"
                    onClick={onToggleExpanded}
                    className="mt-1 rounded-md px-0.5 py-1.5 text-fg-tertiary text-meta outline-none hover:text-fg-secondary focus-visible:ring-2 focus-visible:ring-focus"
                >
                    {isExpanded ? "Show less" : "Show more"}
                </button>
            )}
            {isAllDone && <p className="mt-2 text-fg-tertiary text-meta">Nothing waits for you.</p>}
        </section>
    )
}

type ActionRowProps = Omit<ActionListProps, "actions" | "results" | "isExpanded" | "onToggleExpanded"> & {
    action: OverviewAction
    result?: string
}

function ActionRow({
    action,
    result,
    writingFor,
    projectNames,
    onResult,
    onWriteAnswer,
    onOpenPullRequest,
}: ActionRowProps) {
    const { action_id } = action
    const isWriting = writingFor === action_id
    const isOpenQuestion = action.kind === "question" && !result
    const controls = useRef<HTMLDivElement>(null)
    const state = result ?? String(isWriting)
    const lastState = useRef(state)

    useEffect(() => {
        if (lastState.current === state) return
        lastState.current = state
        // The control that had focus is gone once the row changes, so focus moves to the row's new first control.
        if (document.activeElement === document.body)
            controls.current?.querySelector<HTMLElement>("input, button, a")?.focus()
    }, [state])

    return (
        <li
            className={cn("flex gap-x-3 gap-y-2 px-3.5 py-2.5", isOpenQuestion ? "flex-col" : "flex-wrap items-center")}
        >
            <div className={cn("min-w-0 flex-1", !isOpenQuestion && "basis-40")}>
                <p className="wrap-anywhere font-medium text-fg-primary text-ui">{action.title}</p>
                <p className="text-fg-tertiary text-meta">
                    {projectNames && `${projectNames[action.project_key]} · `}
                    {action.note}
                    {action.kind === "approval" && action.pull_request && (
                        <>
                            {" · "}
                            <button type="button" className={linkClass} onClick={onOpenPullRequest}>
                                Pull request #{action.pull_request}
                            </button>
                        </>
                    )}
                </p>
            </div>
            <div ref={controls} className="contents">
                {result ? (
                    <div className="flex items-center gap-2">
                        <span className="flex items-center gap-1 font-medium text-fg-secondary text-meta">
                            <Check aria-hidden className="size-3.5 text-hue-green-solid" />
                            {result}
                        </span>
                        {/* Undo appears where Approve was, so the second click of a double click must not count. */}
                        <Button variant="ghost" size="sm" onClick={(event) => event.detail > 1 || onResult(action_id)}>
                            Undo
                        </Button>
                    </div>
                ) : action.kind === "blocker" ? (
                    <a
                        href={action.href}
                        target="_blank"
                        rel="noreferrer"
                        className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
                        onClick={() => onResult(action_id, "Opened")}
                    >
                        {action.button}
                    </a>
                ) : action.kind === "approval" ? (
                    <Button variant="outline" size="sm" onClick={() => onResult(action_id, "Approved")}>
                        Approve
                    </Button>
                ) : isWriting ? (
                    <Input
                        autoFocus
                        aria-label="Your answer"
                        placeholder="Your answer"
                        onKeyDown={(event) => {
                            const text = event.currentTarget.value.trim()
                            if (event.key === "Enter" && text) {
                                // Without this the same Enter press also clicks Undo, which takes the focus next.
                                event.preventDefault()
                                onResult(action_id, `You answered: ${text}`)
                            }
                            if (event.key === "Escape") onWriteAnswer()
                        }}
                    />
                ) : (
                    <div className="flex flex-wrap gap-1.5">
                        {action.choices.map((choice) => (
                            <Button
                                key={choice}
                                variant="outline"
                                size="sm"
                                onClick={() => onResult(action_id, `You answered: ${choice}`)}
                            >
                                {choice}
                            </Button>
                        ))}
                        <Button variant="ghost" size="sm" onClick={() => onWriteAnswer(action_id)}>
                            Write an answer
                        </Button>
                    </div>
                )}
            </div>
        </li>
    )
}

export type NotificationListProps = {
    notifications: OverviewNotification[]
    projectNames?: Record<string, string>
}

export function NotificationList({ notifications, projectNames }: NotificationListProps) {
    const newestFirst = [...notifications].sort((a, b) => b.at.localeCompare(a.at))

    return (
        <section>
            <h2 className={headingClass}>Notifications</h2>
            <ul className="divide-y divide-line-secondary">
                {newestFirst.map(({ notification_id, project_key, text, at, is_new }) => (
                    <li key={notification_id} className="flex items-baseline gap-2.5 py-1.5">
                        <span
                            aria-hidden
                            className={cn("relative -top-0.5 size-1.5 shrink-0 rounded-full", is_new && "bg-primary")}
                        />
                        <span className={cn("min-w-0 flex-1 text-fg-primary text-ui", is_new && "font-medium")}>
                            {is_new && <span className="sr-only">New: </span>}
                            {text}
                            {projectNames && (
                                <span className="font-normal text-fg-tertiary text-meta">
                                    {" "}
                                    {projectNames[project_key]}
                                </span>
                            )}
                        </span>
                        <time dateTime={at} className="whitespace-nowrap text-fg-tertiary text-meta">
                            {compactAgo(at)}
                        </time>
                    </li>
                ))}
            </ul>
        </section>
    )
}

export type GoalListProps = {
    goals: OverviewGoal[]
    groupBy?: OverviewProject[]
}

export function GoalList({ goals, groupBy }: GoalListProps) {
    const groups = groupBy
        ? groupBy.map((project) => ({ name: project.name, goals: goals.filter((g) => g.project_key === project.key) }))
        : [{ name: "", goals }]

    return (
        <section>
            <h2 className={headingClass}>Goals</h2>
            <div className="flex flex-col gap-4">
                {groups.map((group) => (
                    <div key={group.name}>
                        {group.name && <h3 className="mb-1 font-semibold text-fg-primary text-meta">{group.name}</h3>}
                        <ul className="divide-y divide-line-secondary">
                            {group.goals.map(({ goal_id, name, progress, state }) => (
                                <li key={goal_id} className="flex flex-col gap-1.5 py-2">
                                    <span className="font-medium text-fg-primary text-ui">{name}</span>
                                    <ProgressBar
                                        value={Math.round(progress * PERCENT)}
                                        max={PERCENT}
                                        label={name}
                                        valueText={`${Math.round(progress * PERCENT)}% done`}
                                    />
                                    <span
                                        className={cn(
                                            "text-meta",
                                            state === WAITING ? "font-medium text-primary" : "text-fg-tertiary",
                                        )}
                                    >
                                        {state}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </div>
                ))}
            </div>
        </section>
    )
}
