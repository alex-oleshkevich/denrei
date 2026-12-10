import { RichTextView } from "@denrei/editor"
import { AnswerCard } from "@denrei/kit/components/app/answer-card"
import { Person } from "@denrei/kit/components/app/people"
import { Attachment, AttachmentContent, AttachmentGroup, AttachmentTitle } from "@denrei/kit/components/ui/attachment"
import { Bubble, BubbleContent } from "@denrei/kit/components/ui/bubble"
import { Marker, MarkerContent } from "@denrei/kit/components/ui/marker"
import { Message, MessageContent, MessageHeader } from "@denrei/kit/components/ui/message"
import {
    Trace,
    TraceCollapsible,
    TraceCollapsibleContent,
    TraceCollapsibleTrigger,
    TraceIcon,
    TraceLine,
    TraceTitle,
} from "@denrei/kit/components/ui/trace"
import { cn } from "@denrei/kit/lib/utils"
import { CircleStop, CircleX, LoaderCircle, ShieldCheck } from "lucide-react"
import { type ComponentType, memo } from "react"
import { ago, duration } from "@/lib/dates"
import { NO_ANSWER_AFTER_MS, type RunnerRef, type SessionEntry } from "./sessions-data"
import { detailClass, lineClass, ToolRow } from "./tool-views"
import { resetTime } from "./usage-format"

type ThoughtRowProps = {
    entry: Extract<SessionEntry, { kind: "thought" }>
    open: boolean
    onOpenChange: (open: boolean) => void
}

function ThoughtRow({ entry, open, onOpenChange }: ThoughtRowProps) {
    const title = entry.ended_at
        ? `Thought for ${duration(Date.parse(entry.ended_at) - Date.parse(entry.started_at))}`
        : "Thinking"
    return (
        <TraceCollapsible open={open} onOpenChange={onOpenChange}>
            <TraceCollapsibleTrigger className={lineClass}>
                <TraceLine className={lineClass}>
                    <TraceTitle>{title}</TraceTitle>
                </TraceLine>
            </TraceCollapsibleTrigger>
            <TraceCollapsibleContent className={detailClass}>{entry.text}</TraceCollapsibleContent>
        </TraceCollapsible>
    )
}

type PromptRowProps = { entry: Extract<SessionEntry, { kind: "prompt" }>; runner: RunnerRef }

function PromptRow({ entry, runner }: PromptRowProps) {
    return (
        <Message className="my-2" align="end">
            <MessageContent>
                <MessageHeader className="justify-end gap-2">
                    <Person person={{ name: entry.author.name, hue: "indigo" }} size={16} />
                    {entry.author.name}
                    <span className="font-normal">{ago(entry.at)}</span>
                </MessageHeader>
                <Bubble align="end" variant="muted">
                    <BubbleContent className="whitespace-pre-wrap break-words">{entry.text}</BubbleContent>
                </Bubble>
                {entry.attachments.length > 0 && (
                    <AttachmentGroup className="justify-end">
                        {entry.attachments.map((image) => (
                            <Attachment key={image.file_id} size="sm">
                                <AttachmentContent>
                                    <AttachmentTitle>{image.name}</AttachmentTitle>
                                </AttachmentContent>
                            </Attachment>
                        ))}
                    </AttachmentGroup>
                )}
                {entry.is_queued && !runner.is_online && (
                    <p className="text-right text-fg-tertiary text-ui">Not sent yet. {runner.name} is offline.</p>
                )}
            </MessageContent>
        </Message>
    )
}

type DividerProps = { children: string; className?: string }

function Divider({ children, className }: DividerProps) {
    return (
        <Marker
            variant="separator"
            className={cn("py-2 text-fg-secondary text-ui before:bg-line-secondary after:bg-line-secondary", className)}
        >
            <MarkerContent className="group-data-[variant=separator]/marker:shrink">{children}</MarkerContent>
        </Marker>
    )
}

type ErrorRowProps = { entry: Extract<SessionEntry, { kind: "error" }>; agentName: string }

function errorText({ entry, agentName }: ErrorRowProps): string {
    if (entry.reason === "context_full") return "The context window is full. Send /compact or start a new session."
    if (entry.reason === "usage_limit")
        return entry.resets_at
            ? `Usage limit reached. It resets at ${resetTime(entry.resets_at)}.`
            : "Usage limit reached."
    return entry.reason === "agent_crashed"
        ? `${agentName} stopped unexpectedly.`
        : `${agentName} could not finish the prompt. Send the prompt again.`
}

function ErrorRow(props: ErrorRowProps) {
    return (
        <div role="alert" className="flex items-center gap-2 text-error text-ui">
            <CircleX aria-hidden className="size-3.5 shrink-0" />
            <span className="min-w-0 flex-1">{errorText(props)}</span>
        </div>
    )
}

type NoteRowProps = { icon: ComponentType<{ className?: string }>; children: string }

function NoteRow({ icon: Icon, children }: NoteRowProps) {
    return (
        <Trace>
            <TraceLine className={lineClass}>
                <TraceIcon>
                    <Icon className="size-3.5" />
                </TraceIcon>
                <span className="min-w-0 truncate">{children}</span>
            </TraceLine>
        </Trace>
    )
}

export type EntryViewProps = {
    entry: SessionEntry
    agentName: string
    runner: RunnerRef
    open: boolean
    onOpenChange: (entryId: string, open: boolean) => void
    onAnswer: (entryId: string, optionId: string) => void
}

export const EntryView = memo(function EntryView({
    entry,
    agentName,
    runner,
    open,
    onOpenChange,
    onAnswer,
}: EntryViewProps) {
    const setOpen = (next: boolean) => onOpenChange(entry.entry_id, next)

    switch (entry.kind) {
        case "prompt":
            return <PromptRow entry={entry} runner={runner} />
        case "reply":
            return (
                <div className="my-2">
                    <RichTextView markdown={entry.text} variant="compact" />
                </div>
            )
        case "thought":
            return <ThoughtRow entry={entry} open={open} onOpenChange={setOpen} />
        case "tool":
            return <ToolRow tool={entry.tool} open={open} onOpenChange={setOpen} />
        case "options":
            return <Divider className="text-meta">{`${entry.before} → ${entry.after} · ${entry.by.name}`}</Divider>
        case "approval": {
            if (entry.answer) {
                const { option_id, by } = entry.answer
                const option = entry.options.find((candidate) => candidate.option_id === option_id)
                const verdict = option?.kind.startsWith("reject") ? "Rejected" : "Approved"
                return <NoteRow icon={ShieldCheck}>{`${verdict}: ${option?.name ?? option_id} · ${by.name}`}</NoteRow>
            }
            return (
                <AnswerCard
                    label="Waiting for approval"
                    title={entry.title}
                    choices={entry.options.map(({ option_id, name }) => ({ id: option_id, label: name }))}
                    onChoose={(optionId) => onAnswer(entry.entry_id, optionId)}
                    note={
                        runner.is_online
                            ? undefined
                            : `${runner.name} is offline. Stop the session or wait for it to come back.`
                    }
                    disabled={!runner.is_online}
                />
            )
        }
        case "error":
            return <ErrorRow entry={entry} agentName={agentName} />
        case "stop":
            return <NoteRow icon={CircleStop}>{`${entry.by.name} stopped the session`}</NoteRow>
    }
})

export type WorkingRowProps = { agentName: string; startedAt: string; hasActivity: boolean; now: number }

export const WorkingRow = memo(function WorkingRow({ agentName, startedAt, hasActivity, now }: WorkingRowProps) {
    const elapsed = now - Date.parse(startedAt)
    const text =
        !hasActivity && elapsed >= NO_ANSWER_AFTER_MS
            ? `No answer from ${agentName} yet`
            : `Working for ${duration(elapsed)}`
    return (
        <Trace>
            <TraceLine status="running" className={lineClass}>
                <TraceIcon>
                    <LoaderCircle className="size-3.5 motion-safe:animate-spin" />
                </TraceIcon>
                <TraceTitle>{text}</TraceTitle>
            </TraceLine>
        </Trace>
    )
})
