import { Person } from "@denrei/kit/components/app/people"
import { ProgressBar } from "@denrei/kit/components/app/progress-bar"
import { PropGroup, PropRow } from "@denrei/kit/components/app/properties"
import { Trace, TraceIcon, TraceLine, TraceTitle } from "@denrei/kit/components/ui/trace"
import { cn } from "@denrei/kit/lib/utils"
import { Link } from "@tanstack/react-router"
import { Circle, CircleCheck, CircleDot, Cpu, LoaderCircle, Repeat2 } from "lucide-react"
import { memo, type ReactNode } from "react"
import { duration } from "@/lib/dates"
import { agentPerson } from "./agent-person"
import { ContextRing, RING_TONE } from "./ContextRing"
import { SessionStatusIcon, SessionStatusLabel, statusLabelOf } from "./session-status"
import {
    agentNameOf,
    type ContextUsage,
    isRunnerOffline,
    type QuotaWindow,
    type SessionDetail,
    type SessionStep,
    type SessionSummary,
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

const FULL_PERCENT = 100

const QUOTA_STATE_TEXT: Record<QuotaWindow["state"], string> = {
    ok: "Under the limit",
    warning: "Near the limit",
    hit: "Limit reached",
}

type MeterProps = {
    name: string
    resetsText?: string
    percent: number | null
    text: string
    valueText: string
    level: UsageLevel
    children?: ReactNode
}

function Meter({ name, resetsText, percent, text, valueText, level, children }: MeterProps) {
    return (
        <div className="flex flex-col gap-1">
            <div className="flex items-baseline justify-between gap-3 text-ui">
                <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                    <span className="wrap-anywhere min-w-0 text-fg-secondary">{name}</span>
                    {resetsText && <span className="text-fg-tertiary text-meta">{resetsText}</span>}
                </span>
                <span className="tabular shrink-0 text-fg-primary">{text}</span>
            </div>
            {percent !== null && (
                <ProgressBar
                    value={percent}
                    max={FULL_PERCENT}
                    label={name}
                    valueText={valueText}
                    tone={level === "normal" ? "neutral" : RING_TONE[level]}
                    className="h-1"
                />
            )}
            {children}
        </div>
    )
}

type ContextMeterProps = { context: ContextUsage }

function ContextMeter({ context }: ContextMeterProps) {
    const level = contextLevel(context)
    const text = `${tokens(context.used_tokens)} of ${tokens(context.window_tokens)}`
    return (
        <Meter
            name="Context window"
            percent={percentOf(context.used_tokens, context.window_tokens)}
            text={text}
            valueText={`${text} tokens`}
            level={level}
        >
            {level === "full" && <p className="text-fg-secondary text-ui">Send /compact or start a new session.</p>}
        </Meter>
    )
}

type QuotaMeterProps = { window: QuotaWindow; now: number }

function QuotaMeter({ window, now }: QuotaMeterProps) {
    const { name, used_percent, resets_at, state } = window
    const stateText = used_percent === null || state === "hit" ? QUOTA_STATE_TEXT[state] : null
    return (
        <Meter
            name={name}
            resetsText={resets_at ? `Resets ${resetTime(resets_at, now)}` : undefined}
            percent={used_percent}
            text={stateText ?? `${used_percent}%`}
            valueText={stateText ?? `${used_percent}% used`}
            level={quotaLevel(window)}
        />
    )
}

type UsageRowProps = { term: string; children: ReactNode }

const UsageRow = ({ term, children }: UsageRowProps) => (
    <div className="flex justify-between gap-3">
        <dt className="text-fg-secondary">{term}</dt>
        <dd className="tabular text-right text-fg-primary">{children}</dd>
    </div>
)

type UsageSectionProps = { session: SessionDetail }

function UsageSection({ session }: UsageSectionProps) {
    const { context, tokens: tokenUsage, cost_usd, working_ms } = session
    return (
        <div className="flex flex-col gap-3 px-2">
            {context && <ContextMeter context={context} />}
            <dl className="flex flex-col gap-1 text-ui">
                <UsageRow term="Working time">{duration(working_ms)}</UsageRow>
                {tokenUsage && (
                    <>
                        <UsageRow term="Tokens">
                            {tokens(tokenUsage.input)} in, {tokens(tokenUsage.output)} out
                        </UsageRow>
                        <UsageRow term="Cached">{tokens(tokenUsage.cached_input)}</UsageRow>
                    </>
                )}
                {cost_usd !== null && <UsageRow term="Cost at API prices">{costText(cost_usd)}</UsageRow>}
            </dl>
        </div>
    )
}

const STEP_ICON = {
    pending: <Circle />,
    in_progress: <LoaderCircle className="motion-safe:animate-spin" />,
    completed: <CircleCheck />,
} as const satisfies Record<SessionStep["status"], ReactNode>

const STEP_TEXT: Record<SessionStep["status"], string> = {
    pending: "text-fg-secondary",
    in_progress: "text-fg-primary",
    completed: "text-fg-tertiary",
}

const STEP_LABEL: Record<SessionStep["status"], string> = {
    pending: "To do",
    in_progress: "In progress",
    completed: "Done",
}

type StepsSectionProps = { steps: readonly SessionStep[]; isRunnerOffline: boolean }

function StepsSection({ steps, isRunnerOffline }: StepsSectionProps) {
    return (
        <Trace role="list" className="gap-1.5 px-2">
            {steps.map((step) => (
                <TraceLine
                    key={step.content}
                    role="listitem"
                    className={cn("items-start gap-2.5 text-ui", STEP_TEXT[step.status])}
                >
                    <TraceIcon className={cn("h-5", isRunnerOffline && "[&_svg]:animate-none")}>
                        {STEP_ICON[step.status]}
                    </TraceIcon>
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
    const { status, runner, issue, loop_id, model, effort } = session
    const agentName = agentNameOf(session)
    const agentText = runner ? `${agentName} on ${runner.name}` : agentName
    const modelText = [model ?? "Default model", effort].filter(Boolean).join(" · ")
    return (
        <PropGroup title={<span className="@max-5xl/panel:sr-only">Properties</span>}>
            <PropRow
                render={<div />}
                icon={<SessionStatusIcon status={status} isRunnerOffline={isRunnerOffline(runner)} />}
                className={staticRow}
            >
                {statusLabelOf(status, isRunnerOffline(runner))}
            </PropRow>
            {issue && (
                <PropRow
                    icon={<CircleDot />}
                    title={`${issue.key} ${issue.title}`}
                    render={<Link to="/$workspace/issue/$key" params={{ workspace, key: issue.key }} />}
                >
                    {issue.key} {issue.title}
                </PropRow>
            )}
            {loop_id && (
                <PropRow
                    icon={<Repeat2 />}
                    render={<Link to="/$workspace/loops/$loop_id" params={{ workspace, loop_id }} />}
                >
                    Run of a loop
                </PropRow>
            )}
            <PropRow
                render={<div />}
                icon={<Person person={agentPerson(session.agent?.user_id ?? "", agentName)} size={16} />}
                title={agentText}
                className={staticRow}
            >
                {agentText}
            </PropRow>
            <PropRow render={<div />} icon={<Cpu />} title={modelText} className={staticRow}>
                {modelText}
            </PropRow>
        </PropGroup>
    )
}

export type SessionAsideProps = { session: SessionDetail; workspace: string; now: number }

export const SessionAside = memo(function SessionAside({ session, workspace, now }: SessionAsideProps) {
    const { quotas, runner, steps } = session
    return (
        <div className="flex flex-col gap-2 [&>section:last-child]:mb-0">
            <PropertiesSection session={session} workspace={workspace} />
            {steps.length > 0 && (
                <PropGroup title="Steps">
                    <StepsSection steps={steps} isRunnerOffline={isRunnerOffline(runner)} />
                </PropGroup>
            )}
            <PropGroup title="This session">
                <UsageSection session={session} />
            </PropGroup>
            {quotas && quotas.windows.length > 0 && (
                <PropGroup
                    title="Quotas"
                    action={
                        isRunnerOffline(runner) && (
                            <span className="pr-2 text-fg-tertiary text-meta">{asOfText(quotas.reported_at)}</span>
                        )
                    }
                >
                    <ul className="flex flex-col gap-3 px-2">
                        {quotas.windows.map((window) => (
                            <li key={window.name}>
                                <QuotaMeter window={window} now={now} />
                            </li>
                        ))}
                    </ul>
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
            <SessionStatusLabel status={status} isRunnerOffline={isRunnerOffline(session.runner)} />
            {context && <ContextRing context={context} className="tabular text-fg-secondary text-meta" />}
        </>
    )
})
