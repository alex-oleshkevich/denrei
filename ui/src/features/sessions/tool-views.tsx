import {
    CodeBlock,
    CodeBlockContent,
    CodeBlockHeader,
    CodeBlockLine,
    CodeBlockTitle,
} from "@denrei/kit/components/ui/code-block"
import {
    Trace,
    TraceCollapsible,
    TraceCollapsibleContent,
    TraceCollapsibleTrigger,
    TraceDescription,
    TraceIcon,
    TraceLine,
    TraceTitle,
} from "@denrei/kit/components/ui/trace"
import { useHighlightedCode } from "@denrei/kit/hooks/use-highlighted-code"
import { cn } from "@denrei/kit/lib/utils"
import {
    ChevronRight,
    CircleDashed,
    CircleX,
    FileText,
    Globe,
    LoaderCircle,
    Pencil,
    Search,
    SquareTerminal,
    Wrench,
} from "lucide-react"
import { type ComponentType, memo } from "react"
import type { ToolCall, ToolContent, ToolKind, ToolStatus } from "./sessions-data"

const HIGHLIGHT_MAX_BYTES = 64 * 1024
const MAX_ACTIONS_IN_LABEL = 2
const SCROLLER_CLASS = "max-h-80 overflow-auto"
const TRUNCATED_NOTE = "Output cut at 1 MiB."

export const lineClass = "h-prop text-fg-secondary text-ui data-[status=pending]:opacity-100"
export const tapLineClass = `${lineClass} max-md:min-h-touch`
export const detailClass = "border-line-secondary text-fg-primary text-ui"

type IconComponent = ComponentType<{ className?: string }>

const TOOL_ICON: Partial<Record<ToolKind, IconComponent>> = {
    read: FileText,
    edit: Pencil,
    search: Search,
    execute: SquareTerminal,
    fetch: Globe,
}

type DiffLinesProps = { text: string; sign: "−" | "+"; className: string }

function DiffLines({ text, sign, className }: DiffLinesProps) {
    return text.split("\n").map((line, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: lines of one diff never reorder
        <div key={index} className={cn("flex gap-2 px-2", className)}>
            <span className="select-none">{sign}</span>
            <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{line}</span>
        </div>
    ))
}

type DiffViewProps = { path: string; oldText: string | null; newText: string }

function DiffView({ path, oldText, newText }: DiffViewProps) {
    return (
        <CodeBlock size="sm">
            <CodeBlockHeader>
                <CodeBlockTitle>{path}</CodeBlockTitle>
            </CodeBlockHeader>
            <div className={cn(SCROLLER_CLASS, "py-2 font-mono")}>
                {oldText !== null && <DiffLines text={oldText} sign="−" className="bg-error/10" />}
                <DiffLines text={newText} sign="+" className="bg-hue-green-solid/10" />
            </div>
        </CodeBlock>
    )
}

type HighlightedLinesProps = { text: string; path: string }

function HighlightedLines({ text, path }: HighlightedLinesProps) {
    const language = text.length > HIGHLIGHT_MAX_BYTES ? "" : path.slice(path.lastIndexOf(".") + 1)
    const lines = useHighlightedCode(text, language)

    return (
        <CodeBlockContent className="max-h-80">
            {lines.map((line, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: lines have no identity
                <CodeBlockLine key={index}>{line}</CodeBlockLine>
            ))}
        </CodeBlockContent>
    )
}

type TextViewProps = { tool: ToolCall; text: string }

const FENCED_TEXT = /^```[^\n`]*\n([\s\S]*?)\n?```\s*$/

function unfenced(text: string): string {
    return FENCED_TEXT.exec(text)?.[1] ?? text
}

function TextView({ tool, text: rawText }: TextViewProps) {
    const text = unfenced(rawText)
    const path = tool.locations[0]?.path ?? ""

    switch (tool.kind) {
        case "read":
            return (
                <CodeBlock size="sm">
                    <CodeBlockHeader>
                        <CodeBlockTitle>{path || tool.title}</CodeBlockTitle>
                    </CodeBlockHeader>
                    <HighlightedLines text={text} path={path} />
                </CodeBlock>
            )
        case "execute":
            return (
                <CodeBlock size="sm">
                    <CodeBlockContent wrap className="max-h-80">
                        {text}
                    </CodeBlockContent>
                </CodeBlock>
            )
        case "search":
            return (
                <ul className={cn(SCROLLER_CLASS, "font-mono")}>
                    {text.split("\n").map((line, index) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: result lines never reorder
                        <li key={index} className="[overflow-wrap:anywhere] py-0.5">
                            {line}
                        </li>
                    ))}
                </ul>
            )
        case "fetch":
            return (
                <blockquote className={cn(SCROLLER_CLASS, "whitespace-pre-wrap border-line-secondary border-l pl-3")}>
                    {text}
                </blockquote>
            )
        case "think":
            return <p className={cn(SCROLLER_CLASS, "whitespace-pre-wrap italic")}>{text}</p>
        default:
            return <p className={cn(SCROLLER_CLASS, "whitespace-pre-wrap")}>{text}</p>
    }
}

type ToolBodyProps = { tool: ToolCall; block: ToolContent }

function ToolBody({ tool, block }: ToolBodyProps) {
    return block.type === "text" ? (
        <TextView tool={tool} text={block.text} />
    ) : (
        <DiffView path={block.path} oldText={block.old_text} newText={block.new_text} />
    )
}

const TRACE_STATUS = { pending: "pending", in_progress: "running", failed: "error", completed: undefined } as const
const STATUS_ICON: Partial<Record<ToolStatus, IconComponent>> = {
    pending: CircleDashed,
    in_progress: LoaderCircle,
    failed: CircleX,
}

const ACTIONS = {
    read: ["read", "reading", "file"],
    edit: ["edited", "editing", "file"],
    delete: ["deleted", "deleting", "file"],
    move: ["moved", "moving", "file"],
    search: ["ran", "running", "search"],
    execute: ["ran", "running", "command"],
    fetch: ["fetched", "fetching", "page"],
    think: ["thought through", "thinking through", "step"],
    switch_mode: ["switched", "switching", "mode"],
    skill: ["loaded", "loading", "skill"],
    other: ["used", "using", "tool"],
} as const

function toolSummary(calls: ToolCall[]) {
    const counts = new Map<ToolKind | "skill", number>()
    let skill: string | undefined
    let failed = 0
    let running = 0
    let pending = 0
    for (const call of calls) {
        const name = /^Load skill: ([a-zA-Z0-9][a-zA-Z0-9_-]{0,63})$/.exec(call.title)?.[1]
        if (name) skill = name.charAt(0).toUpperCase() + name.slice(1)
        const action = name ? "skill" : call.kind
        counts.set(action, (counts.get(action) ?? 0) + 1)
        if (call.status === "failed") failed++
        if (call.status === "in_progress") running++
        if (call.status === "pending") pending++
    }

    const status = running ? "in_progress" : pending ? "pending" : failed ? "failed" : "completed"
    const mixed = calls.length > 1 && status !== "completed"
    const phrases = []
    for (const [action, count] of counts) {
        const [past, present, noun] = ACTIONS[action]
        const verb = running || pending ? present : past
        const plural = noun === "search" ? "searches" : `${noun}s`
        let subject = `${count} ${count === 1 ? noun : plural}`
        if (action === "skill" && count === 1) subject = `the ${skill} skill`
        if (calls.length === 1 && noun === "file") {
            subject = calls[0]?.locations[0]?.path.split(/[\\/]/).at(-1) || subject
        }
        phrases.push(mixed ? subject : `${verb} ${subject}`)
    }
    const label =
        phrases.length > MAX_ACTIONS_IN_LABEL ? `${mixed ? "" : "Used "}${calls.length} tools` : phrases.join(" and ")
    return { label: label.charAt(0).toUpperCase() + label.slice(1), status, failed, running, pending } as const
}

export type ToolRowProps = {
    tool: ToolCall | ToolCall[]
    nested?: boolean
    isRunnerOffline?: boolean
    open: boolean
    onOpenChange: (open: boolean) => void
}

export const ToolRow = memo(function ToolRow({
    tool: value,
    nested,
    isRunnerOffline,
    open,
    onOpenChange,
}: ToolRowProps) {
    const calls = Array.isArray(value) ? value : [value]
    const tool = calls[0]
    if (!tool) return null
    const { label, status, failed, running, pending } = toolSummary(calls)
    const Icon = STATUS_ICON[status] ?? TOOL_ICON[tool.kind] ?? Wrench

    const isStalled = status === "in_progress" && isRunnerOffline

    const line = (
        <TraceLine status={isStalled ? undefined : TRACE_STATUS[status]} className={tapLineClass}>
            <TraceIcon>
                <Icon
                    className={cn("size-3.5", status === "in_progress" && !isStalled && "motion-safe:animate-spin")}
                />
            </TraceIcon>
            <TraceTitle>{nested && tool.title ? tool.title : label}</TraceTitle>
            {pending > 0 && (
                <TraceDescription>{calls.length === 1 ? "Pending" : `${pending} pending`}</TraceDescription>
            )}
            {running > 0 && calls.length > 1 && <TraceDescription>{running} running</TraceDescription>}
            {running > 0 && nested && <span className="sr-only">Running</span>}
            {failed > 0 && (
                <TraceDescription className="text-error">
                    {calls.length === 1 ? "Failed" : `${failed} failed`}
                </TraceDescription>
            )}
        </TraceLine>
    )

    if (calls.length > 1) {
        return (
            <Trace>
                <button
                    type="button"
                    className="press-row cursor-pointer items-center gap-1"
                    aria-expanded={open}
                    onClick={() => onOpenChange(!open)}
                >
                    {line}
                    <TraceIcon className={cn("text-fg-secondary", open && "rotate-90")}>
                        <ChevronRight />
                    </TraceIcon>
                </button>
            </Trace>
        )
    }

    return (
        <TraceCollapsible open={open} onOpenChange={onOpenChange}>
            <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
            <TraceCollapsibleContent className={cn(detailClass, "flex flex-col gap-2")}>
                <pre className="whitespace-pre-wrap [overflow-wrap:anywhere]">{tool.title}</pre>
                {tool.content.map((block) => (
                    <ToolBody
                        key={block.type === "text" ? block.text : `${block.path}:${block.new_text}`}
                        tool={tool}
                        block={block}
                    />
                ))}
                {tool.is_truncated && <p>{TRUNCATED_NOTE}</p>}
            </TraceCollapsibleContent>
        </TraceCollapsible>
    )
})
