import { RichTextView } from "@denrei/editor"
import { AnswerCard } from "@denrei/kit/components/app/answer-card"
import { hueFor } from "@denrei/kit/components/app/initial-mark"
import { Person } from "@denrei/kit/components/app/people"
import { ShowMore } from "@denrei/kit/components/app/show-more"
import {
    Attachment,
    AttachmentContent,
    AttachmentDescription,
    AttachmentGroup,
    AttachmentMedia,
    AttachmentTitle,
} from "@denrei/kit/components/ui/attachment"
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
import { formatBytes } from "@denrei/kit/lib/format"
import { cn } from "@denrei/kit/lib/utils"
import { CircleStop, CircleX, FileText, ImageIcon, LoaderCircle, MessageCircleQuestion } from "lucide-react"
import { type ComponentType, memo, type ReactNode, useEffect, useState } from "react"
import { ago, duration } from "@/lib/dates"
import { useFileTransfer } from "@/lib/uploads"
import {
    type AttachmentRef,
    isRunnerOffline,
    NO_ANSWER_AFTER_MS,
    type RunnerRef,
    type SessionEntry,
    type StopReason,
} from "./sessions-data"
import { detailClass, lineClass, ToolRow, tapLineClass } from "./tool-views"
import { resetTime } from "./usage-format"
import { attachmentKind } from "./use-attachments"

type ThoughtRowProps = {
    entry: Extract<SessionEntry, { kind: "thought" }>
    open: boolean
    onOpenChange: (open: boolean) => void
}

function ThoughtRow({ entry, open, onOpenChange }: ThoughtRowProps) {
    const title = entry.ended_at
        ? `Thought for ${duration(Date.parse(entry.ended_at) - Date.parse(entry.started_at))}`
        : "Thinking…"
    return (
        <TraceCollapsible open={open} onOpenChange={onOpenChange}>
            <TraceCollapsibleTrigger>
                <TraceLine status={entry.ended_at ? undefined : "running"} className={tapLineClass}>
                    <TraceTitle>{title}</TraceTitle>
                </TraceLine>
            </TraceCollapsibleTrigger>
            <TraceCollapsibleContent className={detailClass}>{entry.text}</TraceCollapsibleContent>
        </TraceCollapsible>
    )
}

type ThumbnailProps = { workspace: string; fileId: string }

export function Thumbnail({ workspace, fileId }: ThumbnailProps) {
    const { resolveFile } = useFileTransfer(workspace)
    const [url, setUrl] = useState<string>()

    useEffect(() => {
        let isCurrent = true
        resolveFile(fileId)
            .then((file) => isCurrent && setUrl(file?.url))
            .catch(() => {})
        return () => {
            isCurrent = false
        }
    }, [resolveFile, fileId])

    return url ? <img src={url} alt="" /> : <ImageIcon />
}

type PromptFileProps = { file: AttachmentRef; workspace: string }

export function PromptFile({ file, workspace }: PromptFileProps) {
    const isImage = attachmentKind({ name: file.name, type: file.mime }) === "image"
    return (
        <Attachment orientation={isImage ? "vertical" : "horizontal"}>
            <AttachmentMedia variant={isImage ? "image" : "icon"}>
                {isImage ? <Thumbnail workspace={workspace} fileId={file.file_id} /> : <FileText />}
            </AttachmentMedia>
            <AttachmentContent>
                <AttachmentTitle>{file.name}</AttachmentTitle>
                <AttachmentDescription className="text-fg-secondary">
                    {formatBytes(file.size_bytes)}
                </AttachmentDescription>
            </AttachmentContent>
        </Attachment>
    )
}

type PromptRowProps = {
    entry: Extract<SessionEntry, { kind: "prompt" }>
    workspace: string
}

function PromptRow({ entry, workspace }: PromptRowProps) {
    return (
        <Message className="my-2" align="end">
            <MessageContent>
                <MessageHeader className="justify-end gap-2">
                    <Person person={{ name: entry.author.name, hue: hueFor(entry.author.user_id) }} size={16} />
                    {entry.author.name}
                    <span className="font-normal">{ago(entry.at)}</span>
                </MessageHeader>
                <Bubble align="end" variant="muted">
                    <BubbleContent>
                        <ShowMore className="whitespace-pre-wrap break-words">{entry.text}</ShowMore>
                    </BubbleContent>
                </Bubble>
                {entry.attachments.length > 0 && (
                    <AttachmentGroup className="items-start justify-end">
                        {entry.attachments.map((file) => (
                            <PromptFile key={file.file_id} file={file} workspace={workspace} />
                        ))}
                    </AttachmentGroup>
                )}
            </MessageContent>
        </Message>
    )
}

type DividerProps = { children: ReactNode; className?: string }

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

function questionNote(hasOptions: boolean, canAnswer: boolean): string {
    if (!canAnswer) return "The session closed before anyone answered."
    return hasOptions ? "Or write your own answer below." : "Write your answer below."
}

function stopReasonText(stopReason: StopReason, agentName: string): string {
    if (stopReason === "max_tokens") return "The turn hit the agent's token limit."
    if (stopReason === "max_turn_requests") return "The turn hit the agent's request limit."
    if (stopReason === "refusal") return `${agentName} refused the prompt.`
    return "The turn was interrupted. Send the prompt again."
}

function errorText({ entry, agentName }: ErrorRowProps): string {
    if (entry.provider_error === "access") return "The provider denied access. Check the API key and model permissions."
    if (entry.provider_error === "configuration")
        return "The provider rejected the request. Check the model, effort and provider URL."
    if (entry.provider_error === "rate_limit") return "The provider rate limit was reached. Try again later."
    if (entry.provider_error === "timeout")
        return "The provider timed out. Check for completed actions before retrying."
    if (entry.provider_error === "interrupted")
        return "The worker stopped. Check for completed actions before retrying."
    if (entry.reason === "context_full") return "The context window is full. Send /compact or start a new session."
    if (entry.reason === "usage_limit")
        return entry.resets_at
            ? `Usage limit reached. It resets at ${resetTime(entry.resets_at)}.`
            : "Usage limit reached."
    if (entry.reason === "turn_failed" && entry.stop_reason) return stopReasonText(entry.stop_reason, agentName)
    return entry.reason === "agent_crashed"
        ? `${agentName} stopped unexpectedly. Send the prompt again.`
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

type NoteRowProps = { icon: ComponentType<{ className?: string }>; isWrapped?: boolean; children: string }

function NoteRow({ icon: Icon, isWrapped, children }: NoteRowProps) {
    return (
        <Trace>
            <TraceLine className={cn(lineClass, isWrapped && "h-auto min-h-prop")}>
                <TraceIcon>
                    <Icon className="size-3.5" />
                </TraceIcon>
                <span className={cn("min-w-0", isWrapped ? "wrap-anywhere whitespace-pre-wrap" : "truncate")}>
                    {children}
                </span>
            </TraceLine>
        </Trace>
    )
}

export type EntryViewProps = {
    entry: SessionEntry
    agentName: string
    runner: RunnerRef | null
    is_assistant?: boolean
    workspace: string
    open: boolean
    onOpenChange: (entryId: string, open: boolean) => void
    /** Nothing in a closed session, where nobody can answer any more. */
    onAnswer?: (entryId: string, text: string) => Promise<unknown> | undefined
}

export const EntryView = memo(function EntryView({
    entry,
    agentName,
    runner,
    is_assistant,
    workspace,
    open,
    onOpenChange,
    onAnswer,
}: EntryViewProps) {
    const setOpen = (next: boolean) => onOpenChange(entry.entry_id, next)

    switch (entry.kind) {
        case "prompt":
            return <PromptRow entry={entry} workspace={workspace} />
        case "reply":
            return (
                <div className="my-2">
                    <RichTextView markdown={entry.text} variant="compact" />
                </div>
            )
        case "thought":
            return <ThoughtRow entry={entry} open={open} onOpenChange={setOpen} />
        case "tool":
            return (
                <ToolRow
                    nested
                    tool={entry.tool}
                    isRunnerOffline={isRunnerOffline({ runner, is_assistant })}
                    open={open}
                    onOpenChange={setOpen}
                />
            )
        case "options":
            return (
                <Divider className="text-meta">
                    {entry.before} → {entry.after} <span className="whitespace-nowrap">· {entry.by.name}</span>
                </Divider>
            )
        case "question": {
            if (entry.answer) {
                const { text, by } = entry.answer
                return (
                    <NoteRow icon={MessageCircleQuestion} isWrapped>
                        {`${entry.question}\n${text} · ${by.name}`}
                    </NoteRow>
                )
            }
            return (
                <AnswerCard
                    label={`${agentName} asks`}
                    title={entry.question}
                    choices={entry.options.map(({ label, hint }, index) => ({
                        id: String(index),
                        label,
                        hint,
                        isRecommended: index === entry.recommended,
                    }))}
                    onChoose={(index) => onAnswer?.(entry.entry_id, entry.options[Number(index)]?.label ?? "")}
                    onChooseMany={
                        entry.multi_select
                            ? (indexes) =>
                                  onAnswer?.(
                                      entry.entry_id,
                                      indexes.map((index) => entry.options[Number(index)]?.label ?? "").join(", "),
                                  )
                            : undefined
                    }
                    note={questionNote(entry.options.length > 0, onAnswer !== undefined)}
                    disabled={!onAnswer}
                />
            )
        }
        case "error":
            return <ErrorRow entry={entry} agentName={agentName} />
        case "stop":
            return <NoteRow icon={CircleStop}>{`Stopped by ${entry.by.name}.`}</NoteRow>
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
