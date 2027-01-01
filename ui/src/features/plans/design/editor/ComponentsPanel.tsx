import { EmptyState } from "@denrei/kit/components/app/chrome"
import { SearchField } from "@denrei/kit/components/app/search-field"
import { Button } from "@denrei/kit/components/ui/button"
import { cn } from "@denrei/kit/lib/utils"
import { Pencil, SearchX } from "lucide-react"
import { type KeyboardEvent, memo, useMemo, useRef, useState } from "react"
import type { Mockup } from "../design-types"
import { CHOICE_GROUPS, type ComponentChoice, componentChoices, searchChoices } from "./component-search"
import { dragPart } from "./DragParts"
import { useEditor, useEditorState } from "./editor-state"

export type ComponentsPanelProps = {
    /** The components that the project made. */
    components: readonly Mockup[]
    onAdd: (type: string) => void
    onEditComponent: (component: Mockup) => void
}

const ITEM_SELECTOR = "[data-choice]"

/** The nearest item in the direction of the arrow. The items make a grid with groups of any length. */
function nextItem(items: readonly HTMLElement[], from: HTMLElement, key: string) {
    const index = items.indexOf(from)
    if (key === "ArrowRight") return items[index + 1]
    if (key === "ArrowLeft") return items[index - 1]
    const { left, top } = from.getBoundingClientRect()
    const isBelow = key === "ArrowDown"
    const others = isBelow ? items.slice(index + 1) : items.slice(0, index).reverse()
    const row = others.find((item) => item.getBoundingClientRect().top !== top)?.getBoundingClientRect().top
    const inRow = others.filter((item) => item.getBoundingClientRect().top === row)
    return inRow.find((item) => item.getBoundingClientRect().left <= left) ?? inRow[0]
}

export const ComponentsPanel = memo(function ComponentsPanel({
    components,
    onAdd,
    onEditComponent,
}: ComponentsPanelProps) {
    const [search, setSearch] = useState("")
    const list = useRef<HTMLDivElement>(null)
    const field = useRef<HTMLInputElement>(null)
    const choices = useMemo(() => componentChoices(components), [components])
    const found = useMemo(() => searchChoices(choices, search), [choices, search])
    const groups = useMemo(() => {
        const all = search.trim()
            ? [{ name: "Results", shown: found }]
            : CHOICE_GROUPS.map((name) => ({ name, shown: found.filter(({ group }) => group === name) }))
        return all.filter(({ shown }) => shown.length > 0)
    }, [found, search])

    const items = () => [...(list.current?.querySelectorAll<HTMLElement>(ITEM_SELECTOR) ?? [])]
    const moveFocus = (event: KeyboardEvent) => {
        const from = (event.target as HTMLElement).closest<HTMLElement>(ITEM_SELECTOR)
        if (!from || !event.key.startsWith("Arrow")) return
        event.preventDefault()
        const next = nextItem(items(), from, event.key)
        if (next) next.focus()
        else if (event.key === "ArrowUp") field.current?.focus()
    }

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <div className="p-2">
                <SearchField
                    ref={field}
                    label="Search components"
                    placeholder="Search components"
                    value={search}
                    onValueChange={setSearch}
                    onKeyDownCapture={(event) => {
                        if (event.nativeEvent.isComposing) return
                        if (event.key === "ArrowDown") {
                            event.preventDefault()
                            items()[0]?.focus()
                        }
                        if (event.key === "Enter" && search.trim() && found[0]) onAdd(found[0].type)
                    }}
                />
            </div>
            {/* biome-ignore lint/a11y/noStaticElementInteractions: the arrow keys go from one of its buttons to another */}
            <div ref={list} onKeyDown={moveFocus} className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
                {groups.map(({ name, shown }, index) => (
                    <section key={name} aria-label={name}>
                        <h3 className="px-1.5 pt-2 pb-1 text-fg-tertiary text-meta">{name}</h3>
                        <div className="grid grid-cols-[repeat(auto-fill,minmax(6.75rem,1fr))] gap-0.5">
                            {shown.map((choice, position) => (
                                <ChoiceButton
                                    key={choice.type}
                                    choice={choice}
                                    isFirst={index === 0 && position === 0}
                                    onAdd={onAdd}
                                    onEditComponent={onEditComponent}
                                />
                            ))}
                        </div>
                    </section>
                ))}
                {found.length === 0 && (
                    <EmptyState icon={<SearchX />} title="No component found" description="Try another word." />
                )}
            </div>
        </div>
    )
})

type ChoiceButtonProps = {
    choice: ComponentChoice
    /** Tab stops at one item. The arrows go to the others. */
    isFirst: boolean
    onAdd: (type: string) => void
    onEditComponent: (component: Mockup) => void
}

function ChoiceButton({ choice, isFirst, onAdd, onEditComponent }: ChoiceButtonProps) {
    const { type, label, icon: Icon, own } = choice
    const editor = useEditor()
    const isDragging = useEditorState(({ drag }) => drag?.source === type)

    return (
        <div className={cn("group relative min-w-0", own && "col-span-full")}>
            <button
                type="button"
                data-choice={type}
                tabIndex={isFirst ? 0 : -1}
                title={own?.source_path ?? undefined}
                onClick={() => onAdd(type)}
                onPointerDown={(event) => dragPart(editor, event, { kind: "new", type, label, source: type })}
                className={cn(
                    "press-row flex min-h-8 w-full min-w-0 cursor-grab touch-manipulation select-none items-center gap-2 rounded-md px-1.5 text-left text-fg-secondary text-ui outline-none hover:bg-hover hover:text-fg-primary focus-visible:ring-2 focus-visible:ring-focus max-md:min-h-touch",
                    own && "pr-9",
                    isDragging && "opacity-50",
                )}
            >
                <Icon aria-hidden className={cn("size-3.5 shrink-0", own ? "text-primary" : "text-fg-tertiary")} />
                <span className="flex min-w-0 flex-col">
                    <span className="truncate">{label}</span>
                    {own?.source_path && (
                        <span className="truncate pb-0.5 text-fg-tertiary text-meta">{own.source_path}</span>
                    )}
                </span>
            </button>
            {own && (
                <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Edit ${label}`}
                    title="Edit component"
                    onClick={() => onEditComponent(own)}
                    className="absolute top-1/2 right-0.5 -translate-y-1/2 opacity-0 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100"
                >
                    <Pencil />
                </Button>
            )}
        </div>
    )
}
