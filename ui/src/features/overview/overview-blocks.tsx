import { ProgressBar } from "@denrei/kit/components/app/progress-bar"
import { Button, buttonVariants } from "@denrei/kit/components/ui/button"
import { Input } from "@denrei/kit/components/ui/input"
import { cn } from "@denrei/kit/lib/utils"
import { Check } from "lucide-react"
import { type ReactNode, useEffect, useRef } from "react"
import { ago, compactAgo } from "@/lib/dates"
import type { TextBlock } from "./arrange-blocks"
import {
    type OverviewAction,
    type OverviewGoal,
    type OverviewNotification,
    type OverviewProject,
    WAITING,
} from "./overview-sample"

const FIRST_ACTIONS = 5
const PERCENT = 100

const LINK_PATTERN = /\[([^\]]+)\]\(goal:[^)]+\)/
export const linkClass =
    "rounded-sm underline decoration-fg-quaternary underline-offset-3 outline-none hover:decoration-current focus-visible:ring-2 focus-visible:ring-focus"

export type BlockSectionProps = { heading: string; children: ReactNode }

export function BlockSection({ heading, children }: BlockSectionProps) {
    return (
        <section>
            <h2 className="mb-2 font-medium text-fg-tertiary text-meta">{heading}</h2>
            {children}
        </section>
    )
}

export type RenderLink = (project_key: string, text: string) => ReactNode

export type BlockTextProps = { block: TextBlock; renderLink: RenderLink }

export function BlockText({ block, renderLink }: BlockTextProps) {
    return (
        <p className="max-w-[62ch] text-body text-fg-secondary">
            {block.text
                .split(LINK_PATTERN)
                .map((part, index) => (index % 2 === 1 ? renderLink(block.project_key, part) : part))}
        </p>
    )
}

export type BriefingProps = {
    headline: string
    writtenAt: string
    texts: TextBlock[]
    isWriting: boolean
    onWrite: () => void
    renderLink: RenderLink
}

export function Briefing({ headline, writtenAt, texts, isWriting, onWrite, renderLink }: BriefingProps) {
    return (
        <section className="flex max-w-[62ch] flex-col gap-2">
            {headline ? (
                <>
                    <h2 className="text-balance font-semibold text-fg-primary text-title">{headline}</h2>
                    {texts.map((block) => (
                        <BlockText key={block.text} block={block} renderLink={renderLink} />
                    ))}
                </>
            ) : (
                <h2 className="text-body text-fg-tertiary">No briefing yet.</h2>
            )}
            <div className="flex items-center gap-3">
                <Button variant="outline" size="sm" aria-live="polite" onClick={() => isWriting || onWrite()}>
                    {isWriting ? "Writing…" : "Write a new one"}
                </Button>
                {headline && <p className="text-fg-tertiary text-meta">Written {ago(writtenAt)}</p>}
            </div>
        </section>
    )
}

export type ActionListProps = {
    heading?: string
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

export function ActionList({
    heading = "Actions",
    actions,
    results,
    isExpanded,
    onToggleExpanded,
    ...row
}: ActionListProps) {
    const shown = isExpanded ? actions : actions.slice(0, FIRST_ACTIONS)

    return (
        <BlockSection heading={heading}>
            <ul className="divide-y divide-line-secondary rounded-lg border border-line-primary bg-card">
                {shown.map((action) => (
                    <ActionRow key={action.action_id} action={action} result={results[action.action_id]} {...row} />
                ))}
            </ul>
            {actions.length > FIRST_ACTIONS && (
                <button
                    type="button"
                    onClick={onToggleExpanded}
                    className="mt-1 rounded-md px-0.5 py-1.5 text-fg-tertiary text-meta outline-none hover:text-fg-secondary focus-visible:ring-2 focus-visible:ring-focus"
                >
                    {isExpanded ? "Show less" : "Show more"}
                </button>
            )}
        </BlockSection>
    )
}

type ActionRowProps = Omit<ActionListProps, "heading" | "actions" | "results" | "isExpanded" | "onToggleExpanded"> & {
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
    heading?: string
    notifications: OverviewNotification[]
    projectNames?: Record<string, string>
}

export function NotificationList({ heading = "Notifications", notifications, projectNames }: NotificationListProps) {
    return (
        <BlockSection heading={heading}>
            <ul className="divide-y divide-line-secondary">
                {notifications.map(({ notification_id, project_key, text, at, is_new }) => (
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
        </BlockSection>
    )
}

export type GoalListProps = {
    heading?: string
    goals: OverviewGoal[]
    groupBy?: OverviewProject[]
}

export function GoalList({ heading = "Goals", goals, groupBy }: GoalListProps) {
    const groups = groupBy
        ? groupBy.map((project) => ({ name: project.name, goals: goals.filter((g) => g.project_key === project.key) }))
        : [{ name: "", goals }]

    return (
        <BlockSection heading={heading}>
            <div className="flex flex-col gap-4">
                {groups.map((group) => (
                    <div key={group.name}>
                        {group.name && <h3 className="mb-1 font-semibold text-fg-primary text-meta">{group.name}</h3>}
                        <ul className="divide-y divide-line-secondary">
                            {group.goals.map((goal) => (
                                <GoalRow key={goal.goal_id} goal={goal} />
                            ))}
                        </ul>
                    </div>
                ))}
            </div>
        </BlockSection>
    )
}

export type GoalRowProps = { goal: OverviewGoal }

export function GoalRow({ goal: { name, progress, state } }: GoalRowProps) {
    return (
        <li className="flex flex-col gap-1.5 py-2">
            <span className="font-medium text-fg-primary text-ui">{name}</span>
            <ProgressBar
                value={Math.round(progress * PERCENT)}
                max={PERCENT}
                label={name}
                valueText={`${Math.round(progress * PERCENT)}% done`}
            />
            <StateText state={state} />
        </li>
    )
}

export type StateTextProps = { state: string }

export function StateText({ state }: StateTextProps) {
    return (
        <span className={cn("text-meta", state === WAITING ? "font-medium text-primary" : "text-fg-tertiary")}>
            {state}
        </span>
    )
}
