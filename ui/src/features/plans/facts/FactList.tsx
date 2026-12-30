import { EmptyState } from "@denrei/kit/components/app/chrome"
import { GroupBand, List } from "@denrei/kit/components/app/list"
import { PickerList, PickerPopover } from "@denrei/kit/components/app/pickers"
import { Button } from "@denrei/kit/components/ui/button"
import { Lightbulb, ListFilter } from "lucide-react"
import {
    type FocusEvent,
    type KeyboardEvent,
    memo,
    useCallback,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
} from "react"
import { OVERLAY_SELECTOR, usePageCommandContext } from "@/commands"
import type { PlanPaneProps } from "../plan-pane"
import { type FactCommands, FactRow } from "./FactRow"
import { FACT_KIND, FACT_KIND_OPTIONS, FactKindIcon } from "./fact-kinds"
import { type FactChange, type FactKind, groupFacts, type PlanFact, sourceUrl } from "./facts-data"

const rowSelector = (plan_item_id: string) => `[data-fact-id="${plan_item_id}"]`
const rowIds = (list: HTMLElement | null) =>
    [...(list?.querySelectorAll<HTMLElement>("[data-fact-id]") ?? [])].map((row) => row.dataset.factId)
const SELECTION_LABEL_LENGTH = 60
const besideRow = (list: HTMLElement | null, plan_item_id: string) => {
    const ids = rowIds(list)
    const at = ids.indexOf(plan_item_id)
    return ids[at + 1] ?? ids[at - 1]
}
const factIdOf = (target: Element | null) => target?.closest<HTMLElement>("[data-fact-id]")?.dataset.factId

export type FactListProps = Pick<PlanPaneProps, "onSelect" | "onAsk" | "onShowMessage"> & {
    /** The facts that match the search and the filter. */
    facts: readonly PlanFact[]
    isFiltered: boolean
    onClearFilters: () => void
    /** Puts focus in the field that adds a fact. */
    onFocusAdd: () => void
    onChange: (plan_item_id: string, change: FactChange) => void
    onRemove: (plan_item_id: string, onUndo: () => void) => void
}

export const FactList = memo(function FactList({
    facts,
    isFiltered,
    onClearFilters,
    onFocusAdd,
    onChange,
    onRemove,
    onSelect,
    onAsk,
    onShowMessage,
}: FactListProps) {
    const root = useRef<HTMLDivElement>(null)
    /** What gets focus after a change: the first of these rows that is still there. */
    const focusNext = useRef<(string | undefined)[]>(undefined)
    const [focused, setFocused] = useState<{ plan_item_id: string; isInside: boolean }>()
    // A new object on each focus, so a fact that the person took out of the message can be put back.
    const [selected, setSelected] = useState<{ plan_item_id: string }>()
    const [answering, setAnswering] = useState<ReadonlySet<string>>(new Set())
    const [changingKindId, setChangingKindId] = useState<string>()
    const latest = useRef({ facts, onChange, onRemove, onAsk, onShowMessage, onFocusAdd })
    latest.current = { facts, onChange, onRemove, onAsk, onShowMessage, onFocusAdd }

    const selectedText = facts.find(({ plan_item_id }) => plan_item_id === selected?.plan_item_id)?.text
    useEffect(() => {
        // A fact that a search hides must not come back to the message with the end of the search.
        if (selected && !selectedText) return setSelected(undefined)
        onSelect(
            selected && selectedText
                ? [{ item_id: selected.plan_item_id, label: selectedText.slice(0, SELECTION_LABEL_LENGTH) }]
                : [],
        )
    }, [selected, selectedText, onSelect])

    // A row that moves to another kind loses focus while the browser puts it in its new place.
    // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the changed facts are on the page
    useLayoutEffect(() => {
        if (!focusNext.current) return
        const rows = focusNext.current.map((id) => id && root.current?.querySelector<HTMLElement>(rowSelector(id)))
        const row = rows.find(Boolean)
        if (row) row.focus()
        else onFocusAdd()
        focusNext.current = undefined
    }, [facts])

    const change = useCallback((plan_item_id: string, next: FactChange) => {
        latest.current.onChange(plan_item_id, next)
    }, [])

    const changeAndFocus = useCallback(
        (plan_item_id: string, next: FactChange) => {
            focusNext.current = [plan_item_id, besideRow(root.current, plan_item_id)]
            change(plan_item_id, next)
        },
        [change],
    )

    const setAnsweringOf = useCallback((plan_item_id: string, isAnswering: boolean) => {
        setAnswering((before) => {
            const next = new Set(before)
            if (isAnswering) next.add(plan_item_id)
            else next.delete(plan_item_id)
            return next
        })
    }, [])
    const answer = useCallback(
        ({ plan_item_id, text }: PlanFact, answered: string) => {
            setAnsweringOf(plan_item_id, false)
            changeAndFocus(plan_item_id, { kind: "decision", text: `${text} ${answered}` })
        },
        [changeAndFocus, setAnsweringOf],
    )
    const cancelAnswer = useCallback((plan_item_id: string) => setAnsweringOf(plan_item_id, false), [setAnsweringOf])

    const getCommands = useCallback(
        (plan_item_id: string): FactCommands | undefined => {
            const { facts, onRemove, onAsk, onShowMessage } = latest.current
            const fact = facts.find((candidate) => candidate.plan_item_id === plan_item_id)
            if (!fact) return undefined
            const { kind, text, source } = fact
            const url = sourceUrl(source)

            return {
                isPinned: fact.is_pinned,
                // An open menu makes the page inert, so focus waits until it closes.
                edit: () =>
                    void setTimeout(() => {
                        const field = root.current?.querySelector<HTMLTextAreaElement>(
                            `${rowSelector(plan_item_id)} textarea`,
                        )
                        field?.focus()
                        field?.select()
                    }),
                answer: kind === "question" ? () => setAnsweringOf(plan_item_id, true) : undefined,
                changeKind: () => setChangingKindId(plan_item_id),
                setPinned: (is_pinned) => changeAndFocus(plan_item_id, { is_pinned }),
                showMessage:
                    source && "entry_id" in source && onShowMessage
                        ? () => onShowMessage(source.entry_id, source.session_id)
                        : undefined,
                openPage: url ? () => window.open(url, "_blank", "noopener,noreferrer") : undefined,
                ask: onAsk && (() => onAsk(`About the ${FACT_KIND[kind].name.toLowerCase()} “${text}”: `)),
                remove: () => {
                    focusNext.current = [besideRow(root.current, plan_item_id)]
                    onRemove(plan_item_id, () => {
                        focusNext.current = [plan_item_id]
                    })
                },
            }
        },
        [changeAndFocus, setAnsweringOf],
    )

    const moveCursor = (step: 1 | -1) => {
        const active = document.activeElement
        // The keys of the chat stay in the chat.
        if (active?.closest("[data-keys-pass]")) return
        const ids = rowIds(root.current)
        const at = ids.indexOf(factIdOf(active))
        const next = at < 0 && step < 0 ? ids.at(-1) : ids[at + step]
        if (next) root.current?.querySelector<HTMLElement>(rowSelector(next))?.focus()
    }

    const focusedCommands = focused && getCommands(focused.plan_item_id)
    usePageCommandContext({
        planFact: {
            list: { add: onFocusAdd, moveCursor },
            fact: focusedCommands && { ...focusedCommands, isFocusInside: focused.isInside },
        },
    })

    const trackFocus = ({ target }: FocusEvent<HTMLElement>) => {
        const plan_item_id = factIdOf(target)
        setFocused(plan_item_id ? { plan_item_id, isInside: !target.matches("[data-fact-id]") } : undefined)
        if (plan_item_id) setSelected({ plan_item_id })
    }
    const trackBlur = (event: FocusEvent<HTMLElement>) => {
        // A menu, a picker or ⌘K keeps the row that opened it.
        if (!event.relatedTarget?.closest(OVERLAY_SELECTOR)) setFocused(undefined)
    }
    const clearSelection = (event: KeyboardEvent) => event.key === "Escape" && setSelected(undefined)

    if (facts.length === 0)
        return isFiltered ? (
            <EmptyState
                icon={<ListFilter />}
                title="No facts match"
                description="Try another word or clear the filters."
                action={
                    <Button
                        variant="outline"
                        onClick={() => {
                            onClearFilters()
                            onFocusAdd()
                        }}
                    >
                        Clear filters
                    </Button>
                }
            />
        ) : (
            <EmptyState
                icon={<Lightbulb />}
                title="No facts yet"
                description="Add what this plan rests on. The agent adds what it finds in the chat and on the web."
            />
        )

    const changingKind = facts.find(({ plan_item_id }) => plan_item_id === changingKindId)

    return (
        <div ref={root}>
            {/* One flat keyed list, so a row that changes its kind keeps its state. */}
            <List aria-label="Facts" onFocus={trackFocus} onBlur={trackBlur} onKeyDown={clearSelection}>
                {groupFacts(facts).flatMap((group) => [
                    <GroupBand
                        key={group.kind}
                        icon={<FactKindIcon kind={group.kind} />}
                        label={FACT_KIND[group.kind].heading}
                    />,
                    ...group.facts.map((fact) => (
                        <FactRow
                            key={fact.plan_item_id}
                            fact={fact}
                            isSelected={fact.plan_item_id === selected?.plan_item_id}
                            isAnswering={answering.has(fact.plan_item_id)}
                            onChange={change}
                            onAnswer={answer}
                            onAnswerCancel={cancelAnswer}
                            onShowMessage={onShowMessage}
                            getCommands={getCommands}
                        />
                    )),
                ])}
            </List>
            <PickerPopover
                trigger={
                    <button
                        type="button"
                        tabIndex={-1}
                        aria-label="Change kind"
                        className="absolute size-0 overflow-hidden"
                    />
                }
                open={changingKind !== undefined}
                title="Kind"
                onOpenChange={(isOpen) => {
                    if (isOpen || !changingKindId) return
                    setChangingKindId(undefined)
                    // The menu item or ⌘K that opened the list is gone.
                    setTimeout(() => root.current?.querySelector<HTMLElement>(rowSelector(changingKindId))?.focus())
                }}
            >
                <PickerList
                    searchable={false}
                    options={FACT_KIND_OPTIONS}
                    isSelected={(kind) => kind === changingKind?.kind}
                    onSelect={(kind) => {
                        setChangingKindId(undefined)
                        if (changingKind && kind !== changingKind.kind)
                            changeAndFocus(changingKind.plan_item_id, { kind: kind as FactKind })
                    }}
                    placeholder="Change kind…"
                />
            </PickerPopover>
        </div>
    )
})
