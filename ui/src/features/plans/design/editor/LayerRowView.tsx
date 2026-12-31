import { RowMenu, type RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { cn } from "@denrei/kit/lib/utils"
import { ChevronRight, CircleHelp, Component as ComponentIcon, CornerDownRight } from "lucide-react"
import type { PointerEvent } from "react"
import type { Mockup } from "../design-types"
import { DeviceIcon } from "../mockups/mockup-parts"
import { ownIdOf } from "../own-components"
import { dragPart } from "./DragParts"
import { useEditor, useEditorState } from "./editor-state"
import { iconOf, type LayerRow, type RowSide } from "./layer-rows"
import { partLabel, partText, typeName } from "./part-text"
import { usePartText } from "./TextEditor"

const INDENT_PX = 12

export type LayerRowViewProps = {
    row: LayerRow
    components: readonly Mockup[]
    isSelected: boolean
    dropAt: RowSide | undefined
    /** The text that a person types in the row. */
    editedOption: string | undefined
    getActions: () => readonly RowMenuAction[]
    onSelect: () => void
    onEdit: () => void
    onExpandedChange: (isExpanded: boolean) => void
    onHover: (isHovered: boolean) => void
}

export function LayerRowView({
    row,
    components,
    isSelected,
    dropAt,
    editedOption,
    getActions,
    onSelect,
    onEdit,
    onExpandedChange,
    onHover,
}: LayerRowViewProps) {
    const editor = useEditor()
    const isDragging = useEditorState(({ drag }) => drag?.source === row.id)
    const drag = (event: PointerEvent) => {
        if (row.kind !== "part" || editedOption !== undefined) return
        const { id: source, mockup_id, part_id } = row
        dragPart(editor, event, { kind: "part", mockup_id, part_id, source, label: partLabel(row.part, components) })
    }
    const canExpand = row.kind === "screen" ? row.mockup.content.parts !== null : row.kind === "part" && row.hasChildren
    const isExpanded = row.kind !== "slot" && row.isExpanded

    return (
        // biome-ignore lint/a11y/useKeyWithClickEvents: the tree around the rows has the focus and takes the keys
        // biome-ignore lint/a11y/useFocusableInteractive: the tree points at the active row
        <div
            id={`layer-${row.id}`}
            role="treeitem"
            aria-level={row.level}
            aria-selected={isSelected}
            aria-expanded={canExpand ? isExpanded : undefined}
            data-row={row.id}
            data-row-mockup={row.mockup_id}
            data-row-part={
                row.kind === "part" ? row.part_id : row.kind === "slot" ? (row.slot.parent ?? undefined) : undefined
            }
            data-row-slot={row.kind === "slot" ? row.slot.slot : undefined}
            onClick={onSelect}
            onDoubleClick={onEdit}
            onPointerDown={drag}
            onPointerEnter={() => onHover(true)}
            onPointerLeave={() => onHover(false)}
            className={cn(
                "press-row relative flex h-full touch-manipulation select-none items-center gap-1.5 rounded-md pr-1 text-fg-secondary text-ui",
                isSelected
                    ? "bg-selected text-fg-primary group-focus-visible/tree:ring-2 group-focus-visible/tree:ring-focus group-focus-visible/tree:ring-inset"
                    : "hover:bg-hover",
                row.kind === "slot" && "text-fg-tertiary text-meta",
                row.kind === "screen" && "font-medium text-fg-primary",
                isDragging && "opacity-50",
                dropAt === "inside" && "bg-brand/15 outline-2 outline-brand -outline-offset-2",
            )}
            style={{ paddingLeft: (row.level - 1) * INDENT_PX }}
        >
            {canExpand ? (
                <button
                    type="button"
                    tabIndex={-1}
                    aria-label={isExpanded ? "Collapse" : "Expand"}
                    onClick={(event) => {
                        event.stopPropagation()
                        onExpandedChange(!isExpanded)
                    }}
                    onDoubleClick={(event) => event.stopPropagation()}
                    className="press-shrink relative grid h-full w-5 shrink-0 place-items-center text-fg-tertiary after:absolute after:inset-y-0 hover:text-fg-primary max-md:after:-inset-x-3"
                >
                    <ChevronRight className={cn("size-3 transition-transform", isExpanded && "rotate-90")} />
                </button>
            ) : (
                <span className="w-5 shrink-0" />
            )}
            <LayerIcon row={row} />
            {row.kind === "part" && editedOption !== undefined ? (
                <LayerTextField row={row} option={editedOption} components={components} />
            ) : (
                <LayerName row={row} components={components} />
            )}
            {isSelected && editedOption === undefined && (
                <RowMenu label="Actions for this layer" className="ml-auto size-6 shrink-0" getActions={getActions} />
            )}
            {(dropAt === "before" || dropAt === "after") && (
                <span
                    className={cn(
                        "pointer-events-none absolute right-0 z-10 h-0.5 rounded-full bg-brand",
                        dropAt === "before" ? "-top-px" : "-bottom-px",
                    )}
                    style={{ left: row.level * INDENT_PX }}
                />
            )}
        </div>
    )
}

type LayerIconProps = { row: LayerRow }

function LayerIcon({ row }: LayerIconProps) {
    if (row.kind === "screen" && row.mockup.kind === "screen") return <DeviceIcon device={row.mockup.device} />
    const isOwn = row.kind === "screen" || (row.kind === "part" && ownIdOf(row.part.type) !== undefined)
    const Icon = isOwn ? ComponentIcon : row.kind === "slot" ? CornerDownRight : (iconOf(row.part) ?? CircleHelp)
    return <Icon aria-hidden className={cn("size-3.5 shrink-0", isOwn ? "text-primary" : "text-fg-tertiary")} />
}

type LayerNameProps = { row: LayerRow; components: readonly Mockup[] }

function LayerName({ row, components }: LayerNameProps) {
    if (row.kind === "slot") return <span className="truncate">{row.label}</span>
    if (row.kind === "screen") return <span className="truncate">{row.mockup.name}</span>
    const text = partText(row.part, components)
    return (
        <span className="min-w-0 truncate">
            {typeName(row.part.type, components)}
            {text && <span className="ml-1.5 text-fg-tertiary">{text}</span>}
        </span>
    )
}

type LayerTextFieldProps = { row: Extract<LayerRow, { kind: "part" }>; option: string; components: readonly Mockup[] }

function LayerTextField({ row: { mockup_id, part_id, part }, option, components }: LayerTextFieldProps) {
    const text = usePartText({
        mockup_id,
        part_id,
        part,
        option,
        components,
        onDone: (row) => row.closest<HTMLElement>("[role=tree]")?.focus({ preventScroll: true }),
    })
    return (
        <input
            {...text}
            // biome-ignore lint/a11y/noAutofocus: the field opens because a person asked to type in it
            autoFocus
            onFocus={(event) => event.target.select()}
            onClick={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
            className="h-6 min-w-0 flex-1 rounded-sm bg-panel px-1 text-fg-primary text-ui outline-2 outline-brand"
        />
    )
}
