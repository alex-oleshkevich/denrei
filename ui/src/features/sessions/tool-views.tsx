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
    TraceIcon,
    TraceLine,
    TraceTitle,
} from "@denrei/kit/components/ui/trace"
import { useHighlightedCode } from "@denrei/kit/hooks/use-highlighted-code"
import { cn } from "@denrei/kit/lib/utils"
import {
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
const SCROLLER_CLASS = "max-h-80 overflow-auto"
const TRUNCATED_NOTE = "Output cut at 1 MiB."

export const lineClass = "h-prop text-fg-secondary text-ui data-[status=pending]:opacity-100"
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

export type ToolRowProps = { tool: ToolCall; open: boolean; onOpenChange: (open: boolean) => void }

export const ToolRow = memo(function ToolRow({ tool, open, onOpenChange }: ToolRowProps) {
    const Icon = STATUS_ICON[tool.status] ?? TOOL_ICON[tool.kind] ?? Wrench
    const line = (
        <TraceLine status={TRACE_STATUS[tool.status]} className={lineClass}>
            <TraceIcon>
                <Icon className={cn("size-3.5", tool.status === "in_progress" && "motion-safe:animate-spin")} />
            </TraceIcon>
            <TraceTitle>{tool.title}</TraceTitle>
        </TraceLine>
    )
    if (tool.content.length === 0) return <Trace>{line}</Trace>

    return (
        <TraceCollapsible open={open} onOpenChange={onOpenChange}>
            <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
            <TraceCollapsibleContent className={cn(detailClass, "flex flex-col gap-2")}>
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
