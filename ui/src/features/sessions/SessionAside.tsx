import { Person } from "@denrei/kit/components/app/people"
import { ProgressBar } from "@denrei/kit/components/app/progress-bar"
import { ProgressRing } from "@denrei/kit/components/app/progress-ring"
import { PropGroup, PropRow } from "@denrei/kit/components/app/properties"
import { Trace, TraceIcon, TraceLine, TraceTitle } from "@denrei/kit/components/ui/trace"
import { Link } from "@tanstack/react-router"
import { Circle, CircleCheck, CircleDot, Cpu, Gauge, LoaderCircle } from "lucide-react"
import { memo, type ReactNode } from "react"
import { duration } from "@/lib/dates"
import { agentPerson } from "./agent-person"
import { RunnerOfflineMarker, SessionStatusIcon, SessionStatusLabel, STATUS_LABEL } from "./session-status"
import type {
    ContextUsage,
    Quotas,
    QuotaWindow,
    SessionDetail,
    SessionStep,
    SessionSummary,
    TokenUsage,
} from "./sessions-data"
import {
    asOfText,
    contextLevel,
    costText,
    percentOf,
    quotaLevel,
    resetTime,
    tokens,
    type UsageLevel,
} from "./usage-format"

const TONE = { normal: "normal", warning: "warning", full: "danger" } as const satisfies Record<UsageLevel, string>

const QUOTA_STATE_TEXT: Record<QuotaWindow["state"], string> = {
    ok: "Under the limit",
    warning: "Near the limit",
    hit: "Limit reached",
}

function resetText(iso: string, now: number) {
    const time = resetTime(iso, now)
    return /^\d/.test(time) ? `Resets at ${time}` : `Resets ${time}`
}

type AsOfProps = { reportedAt: string | undefined; runnerOnline: boolean }

function AsOf({ reportedAt, runnerOnline }: AsOfProps) {
    if (runnerOnline || !reportedAt) return null
    return <span className="text-fg-tertiary text-meta">{asOfText(reportedAt)}</span>
}

type NoteProps = { children: ReactNode }

const Note = ({ children }: NoteProps) => <p className="px-2 text-fg-secondary text-ui">{children}</p>

type ContextSectionProps = { context: ContextUsage | null; agentName: string }

function ContextSection({ context, agentName }: ContextSectionProps) {
    if (!context) return <Note>{agentName} has not reported its context window yet.</Note>
    const level = contextLevel(context)
    const valueText = `${tokens(context.used_tokens)} of ${tokens(context.window_tokens)} tokens`
    return (
        <div className="flex flex-col gap-1.5 px-2">
            <ProgressBar
                value={context.used_tokens}
                max={context.window_tokens}
                label="Context window"
                valueText={valueText}
                tone={TONE[level]}
            />
            <p className="text-fg-secondary text-ui">{valueText}</p>
            {level === "full" && <p className="text-fg-secondary text-ui">Send /compact or start a new session.</p>}
        </div>
    )
}

type QuotaRowProps = { window: QuotaWindow; now: number }

function QuotaRow({ window, now }: QuotaRowProps) {
    const { name, used_percent, resets_at } = window
    const statusText =
        used_percent !== null && window.state !== "hit" ? `${used_percent}% used` : QUOTA_STATE_TEXT[window.state]
    return (
        <li className="flex flex-col gap-1">
            <div className="flex items-baseline justify-between gap-3 text-ui">
                <span className="min-w-0 break-words font-medium text-fg-primary">{name}</span>
                <span className="shrink-0 text-fg-secondary">{statusText}</span>
            </div>
            {used_percent !== null && (
                <ProgressBar
                    value={used_percent}
                    max={100}
                    label={name}
                    valueText={statusText}
                    tone={TONE[quotaLevel(window)]}
                />
            )}
            {resets_at && <span className="text-fg-tertiary text-meta">{resetText(resets_at, now)}</span>}
        </li>
    )
}

type QuotasSectionProps = { quotas: Quotas | null; agentName: string; now: number }

function QuotasSection({ quotas, agentName, now }: QuotasSectionProps) {
    if (!quotas) return <Note>{agentName} has not reported its quotas.</Note>
    return (
        <ul className="flex flex-col gap-3 px-2">
            {quotas.windows.map((window) => (
                <QuotaRow key={window.name} window={window} now={now} />
            ))}
        </ul>
    )
}

type SessionSectionProps = { tokenUsage: TokenUsage | null; workingMs: number }

function SessionSection({ tokenUsage, workingMs }: SessionSectionProps) {
    const count = (value: number | undefined) => (value === undefined ? "–" : tokens(value))
    const rows = [
        ["Tokens in", count(tokenUsage?.input)],
        ["Tokens out", count(tokenUsage?.output)],
        ["Cached in", count(tokenUsage?.cached_input)],
        ["Working time", duration(workingMs)],
    ]
    return (
        <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 px-2 text-ui">
            {rows.map(([term, value]) => (
                <div key={term} className="col-span-2 grid grid-cols-subgrid">
                    <dt className="text-fg-secondary">{term}</dt>
                    <dd className="tabular text-right text-fg-primary">{value}</dd>
                </div>
            ))}
        </dl>
    )
}

type CostSectionProps = { costUsd: number | null }

function CostSection({ costUsd }: CostSectionProps) {
    return (
        <div className="flex flex-col gap-1 px-2">
            <p className="tabular break-words text-fg-primary text-ui">{costText(costUsd)}</p>
            {costUsd !== null && <p className="text-fg-tertiary text-meta">At API list prices.</p>}
        </div>
    )
}

const STEP_ICON = {
    pending: <Circle />,
    in_progress: <LoaderCircle className="motion-safe:animate-spin" />,
    completed: <CircleCheck className="text-status-completed" />,
} as const satisfies Record<SessionStep["status"], ReactNode>

const STEP_LABEL: Record<SessionStep["status"], string> = {
    pending: "To do",
    in_progress: "In progress",
    completed: "Done",
}

type StepsSectionProps = { steps: readonly SessionStep[] }

function StepsSection({ steps }: StepsSectionProps) {
    return (
        <Trace role="list" className="gap-1.5 px-2">
            {steps.map((step) => (
                <TraceLine
                    key={step.content}
                    role="listitem"
                    className={
                        step.status === "in_progress"
                            ? "items-start text-fg-primary text-ui"
                            : "items-start text-fg-secondary text-ui"
                    }
                >
                    <TraceIcon className="h-5">{STEP_ICON[step.status]}</TraceIcon>
                    <TraceTitle className="whitespace-normal wrap-anywhere">
                        <span className="sr-only">{STEP_LABEL[step.status]}: </span>
                        {step.content}
                    </TraceTitle>
                </TraceLine>
            ))}
        </Trace>
    )
}

const staticRow = "hover:bg-transparent hover:text-fg-secondary"

type PropertiesSectionProps = { session: SessionDetail; workspace: string }

function PropertiesSection({ session, workspace }: PropertiesSectionProps) {
    const { status, runner, issue, agent, model, effort } = session
    return (
        <PropGroup title="Properties">
            <PropRow render={<div />} icon={<SessionStatusIcon status={status} />} className={staticRow}>
                <span className="flex items-center gap-2">
                    <span className="truncate">{STATUS_LABEL[status]}</span>
                    {!runner.is_online && status !== "closed" && <RunnerOfflineMarker runnerName={runner.name} />}
                </span>
            </PropRow>
            {issue && (
                <PropRow
                    icon={<CircleDot />}
                    render={<Link to="/$workspace/issue/$key" params={{ workspace, key: issue.key }} />}
                >
                    {issue.key} {issue.title}
                </PropRow>
            )}
            <PropRow
                render={<div />}
                icon={<Person person={agentPerson(agent.name)} size={16} />}
                className={staticRow}
            >
                {agent.name}
            </PropRow>
            <PropRow render={<div />} icon={<Cpu />} className={staticRow}>
                {model ?? "Default model"}
            </PropRow>
            <PropRow render={<div />} icon={<Gauge />} className={staticRow}>
                {effort ?? "Default effort"}
            </PropRow>
        </PropGroup>
    )
}

export type SessionAsideProps = { session: SessionDetail; workspace: string; now: number }

export const SessionAside = memo(function SessionAside({ session, workspace, now }: SessionAsideProps) {
    const { context, quotas, tokens: tokenUsage, cost_usd, working_ms, steps } = session
    const agentName = session.agent.name
    return (
        <div className="flex flex-col [&>section:last-child]:mb-0">
            <PropertiesSection session={session} workspace={workspace} />
            <PropGroup title="Context window">
                <ContextSection context={context} agentName={agentName} />
            </PropGroup>
            <PropGroup
                title="Quotas"
                action={<AsOf reportedAt={quotas?.reported_at} runnerOnline={session.runner.is_online} />}
            >
                <QuotasSection quotas={quotas} agentName={agentName} now={now} />
            </PropGroup>
            <PropGroup title="This session">
                <SessionSection tokenUsage={tokenUsage} workingMs={working_ms} />
            </PropGroup>
            <PropGroup title="Cost">
                <CostSection costUsd={cost_usd} />
            </PropGroup>
            {steps.length > 0 && (
                <PropGroup title="Steps">
                    <StepsSection steps={steps} />
                </PropGroup>
            )}
        </div>
    )
})

export type SessionAsideSummaryProps = { session: SessionSummary }

export const SessionAsideSummary = memo(function SessionAsideSummary({ session }: SessionAsideSummaryProps) {
    const { status, context } = session
    return (
        <>
            <SessionStatusLabel status={status} />
            {context && (
                <span
                    role="img"
                    aria-label={`Context ${percentOf(context.used_tokens, context.window_tokens)}%`}
                    className="tabular flex items-center gap-1.5 text-fg-secondary text-meta"
                >
                    <ProgressRing
                        value={context.used_tokens}
                        max={context.window_tokens}
                        label="Context window"
                        tone={TONE[contextLevel(context)]}
                    />
                    {percentOf(context.used_tokens, context.window_tokens)}%
                </span>
            )}
        </>
    )
})
