import { EditableText } from "@denrei/kit/components/app/editable-text"
import { ListRow } from "@denrei/kit/components/app/list"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { Button, buttonVariants } from "@denrei/kit/components/ui/button"
import { Input } from "@denrei/kit/components/ui/input"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { cn } from "@denrei/kit/lib/utils"
import { ExternalLink, MessageSquare, Pin } from "lucide-react"
import { type ComponentProps, memo, useState } from "react"
import { type CommandContext, commandActions, commandIdsOf } from "@/commands"
import { withContextMenu } from "@/hoc/withContextMenu"
import type { PlanPaneProps } from "../plan-pane"
import { FACT_MAX_LENGTH, type FactChange, type FactSource, type PlanFact, sourceUrl } from "./facts-data"

const FACT_COMMAND_IDS = commandIdsOf("planFact")

export type FactCommands = NonNullable<NonNullable<CommandContext["planFact"]>["fact"]>
export type GetFactCommands = (plan_item_id: string) => FactCommands | undefined

type FactHeadProps = ComponentProps<"div"> & {
    plan_item_id: string
    getCommands: GetFactCommands
    isSelected: boolean
}

const factActions = (plan_item_id: string, getCommands: GetFactCommands) =>
    commandActions(FACT_COMMAND_IDS, { planFact: { fact: getCommands(plan_item_id) } })

/** The focusable row of a fact, with its right-click menu. */
const FactHead = withContextMenu(
    ({ plan_item_id, getCommands: _, isSelected, ...props }: FactHeadProps) => (
        <ListRow tabIndex={0} data-fact-id={plan_item_id} selected={isSelected} {...props} />
    ),
    ({ plan_item_id, getCommands }) => factActions(plan_item_id, getCommands),
)

const focusHead = (control: HTMLElement) => control.closest<HTMLElement>("[data-fact-id]")?.focus()

type SourceProps = { source: FactSource; onShowMessage: PlanPaneProps["onShowMessage"] }

const SOURCE_CLASS = cn(buttonVariants({ variant: "ghost", size: "sm" }), "text-fg-tertiary max-md:min-w-touch")

function Source({ source, onShowMessage }: SourceProps) {
    const isMessage = "entry_id" in source
    const name = isMessage ? source.label : source.title
    const url = sourceUrl(source)
    const label = <span className="@max-2xl/main:sr-only max-w-40 truncate">{name}</span>

    if (isMessage && onShowMessage)
        return (
            <button
                type="button"
                title={`Show in chat: ${name}`}
                onClick={() => onShowMessage(source.entry_id, source.session_id)}
                className={SOURCE_CLASS}
            >
                <MessageSquare /> {label}
            </button>
        )
    if (url)
        return (
            <a href={url} target="_blank" rel="noopener noreferrer" title={`Open ${name}`} className={SOURCE_CLASS}>
                <ExternalLink /> {label}
            </a>
        )
    return (
        <span title={name} className="@max-2xl/main:sr-only max-w-40 truncate px-2 text-fg-tertiary text-meta">
            {name}
        </span>
    )
}

type AnswerFieldProps = { maxLength: number; onAnswer: (answer: string) => void; onCancel: () => void }

function AnswerField({ maxLength, onAnswer, onCancel }: AnswerFieldProps) {
    const [typed, setTyped] = useState("")
    const answer = typed.trim()
    const cancel = (control: HTMLElement) => {
        focusHead(control)
        onCancel()
    }

    return (
        <form
            onSubmit={(event) => {
                event.preventDefault()
                if (answer) onAnswer(answer)
            }}
            onKeyDown={(event) => {
                if (event.key !== "Escape" || event.nativeEvent.isComposing) return
                event.stopPropagation()
                cancel(event.currentTarget)
            }}
            className="my-1 flex flex-wrap items-center gap-controls-1.5"
        >
            <Input
                autoFocus
                aria-label="Answer"
                placeholder="Answer"
                value={typed}
                maxLength={maxLength}
                onChange={(event) => setTyped(event.target.value)}
                className="min-w-40 flex-1 bg-panel max-md:basis-full"
            />
            <Button type="submit" size="sm" disabled={!answer}>
                Save
            </Button>
            <Button variant="ghost" size="sm" onClick={(event) => cancel(event.currentTarget)}>
                Cancel
            </Button>
        </form>
    )
}

export type FactRowProps = {
    fact: PlanFact
    isSelected: boolean
    isAnswering: boolean
    onChange: (plan_item_id: string, change: FactChange) => void
    onAnswer: (fact: PlanFact, answer: string) => void
    onAnswerCancel: (plan_item_id: string) => void
    onShowMessage: PlanPaneProps["onShowMessage"]
    getCommands: GetFactCommands
}

export const FactRow = memo(function FactRow({
    fact,
    isSelected,
    isAnswering,
    onChange,
    onAnswer,
    onAnswerCancel,
    onShowMessage,
    getCommands,
}: FactRowProps) {
    const { plan_item_id, kind, text, is_pinned, source } = fact
    const isMobile = useIsMobile()
    const answerButton = kind === "question" && !isAnswering && (
        <Button
            variant="outline"
            size="sm"
            onClick={() => getCommands(plan_item_id)?.answer?.()}
            className="max-md:mb-1 max-md:self-start"
        >
            Answer
        </Button>
    )

    return (
        <FactHead
            plan_item_id={plan_item_id}
            getCommands={getCommands}
            isSelected={isSelected}
            className="h-auto min-h-row items-start gap-2 py-1.5 max-md:min-h-14"
        >
            <div className="flex min-w-0 flex-1 flex-col">
                <EditableText
                    aria-label="Fact"
                    value={text}
                    maxLength={FACT_MAX_LENGTH}
                    onSave={(next) => onChange(plan_item_id, { text: next })}
                    onDone={focusHead}
                    className="-mx-1.5 px-1.5 py-1 max-md:py-2.5"
                />
                {isMobile && answerButton}
                {isAnswering && (
                    <AnswerField
                        maxLength={Math.max(0, FACT_MAX_LENGTH - text.length - 1)}
                        onAnswer={(answer) => onAnswer(fact, answer)}
                        onCancel={() => onAnswerCancel(plan_item_id)}
                    />
                )}
            </div>
            <span className="flex h-7 shrink-0 items-center gap-controls-1 max-md:h-touch">
                {is_pinned && <Pin aria-label="Pinned" className="size-3.5 text-fg-tertiary" />}
                {source && <Source source={source} onShowMessage={onShowMessage} />}
                {!isMobile && answerButton}
                <RowMenu label={`Actions for ${text}`} getActions={() => factActions(plan_item_id, getCommands)} />
            </span>
        </FactHead>
    )
})
