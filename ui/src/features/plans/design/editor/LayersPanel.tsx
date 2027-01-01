import type { RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { MOBILE_QUERY } from "@denrei/kit/hooks/use-is-mobile"
import { cn } from "@denrei/kit/lib/utils"
import { useVirtualizer } from "@tanstack/react-virtual"
import { type ComponentProps, type KeyboardEvent, type MouseEvent, useEffect, useMemo, useRef, useState } from "react"
import { withContextMenu } from "@/hoc/withContextMenu"
import type { Mockup } from "../design-types"
import { LAYERS_FRAME, useEditor, useEditorState } from "./editor-state"
import { LayerRowView } from "./LayerRowView"
import { type LayerRow, layerRows, rowIdOf } from "./layer-rows"
import { pathTo } from "./part-tree"

const ROW_PX = 28
const PHONE_ROW_PX = 44
const OVERSCAN = 8

type TreeProps = ComponentProps<"div"> & { getActions: () => readonly RowMenuAction[] }

function Tree({ getActions: _, ...props }: TreeProps) {
    return <div role="tree" {...props} />
}

const TreeWithMenu = withContextMenu(Tree, ({ getActions }) => getActions())

export type LayersPanelProps = {
    mockups: readonly Mockup[]
    components: readonly Mockup[]
    getActions: () => readonly RowMenuAction[]
    /** Types the text of the selected part, or opens the name of the selected screen. */
    onEdit: () => void
}

export function LayersPanel({ mockups, components, getActions, onEdit }: LayersPanelProps) {
    const editor = useEditor()
    const selected = useEditorState((state) => state.selected)
    const drop = useEditorState(({ layerDrop }) => layerDrop)
    const editing = useEditorState(({ text }) => (text?.frame_id === LAYERS_FRAME ? text : null))
    const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
    const [closed_id, setClosedId] = useState<string>()
    const scroller = useRef<HTMLDivElement>(null)

    const active_id = selected?.mockup_id ?? mockups[0]?.mockup_id
    const open_id = active_id === closed_id && !selected?.part_id ? undefined : active_id
    const selected_id = selected?.part_id ?? null
    // The selected part is always in the list: what is collapsed around it opens, and stays open.
    const above = selected?.part_id ? pathTo(editor.partsOf(selected.mockup_id), selected.part_id).slice(0, -1) : []
    const [revealed, setRevealed] = useState("")
    if (above.join() !== revealed) {
        setRevealed(above.join())
        setCollapsed(new Set([...collapsed].filter((part_id) => !above.includes(part_id))))
    }
    const rows = useMemo(() => layerRows({ mockups, open_id, collapsed }), [mockups, open_id, collapsed])
    const selectedRowId = selected && rowIdOf(selected.mockup_id, selected.part_id)
    const activeIndex = rows.findIndex(({ id }) => id === selectedRowId)
    const [rowHeight] = useState(() => (matchMedia(MOBILE_QUERY).matches ? PHONE_ROW_PX : ROW_PX))
    const virtualizer = useVirtualizer({
        count: rows.length,
        getScrollElement: () => scroller.current,
        estimateSize: () => rowHeight,
        getItemKey: (index) => rows[index]?.id ?? index,
        overscan: OVERSCAN,
    })

    useEffect(() => {
        if (activeIndex >= 0) virtualizer.scrollToIndex(activeIndex)
    }, [activeIndex, virtualizer])

    const selectRow = (row: LayerRow | undefined) => {
        if (!row) return
        editor.select({
            mockup_id: row.mockup_id,
            part_id: row.kind === "screen" ? null : row.kind === "part" ? row.part_id : row.slot.parent,
        })
    }

    const setExpanded = (row: LayerRow, isExpanded: boolean) => {
        if (row.kind === "screen") {
            setClosedId(isExpanded ? undefined : row.mockup_id)
            if (isExpanded || selected?.part_id) editor.select({ mockup_id: row.mockup_id, part_id: null })
        }
        if (row.kind !== "part") return
        const next = new Set(collapsed)
        if (isExpanded) next.delete(row.part_id)
        else next.add(row.part_id)
        setCollapsed(next)
        const isAroundSelected = selected_id && pathTo(editor.partsOf(row.mockup_id), selected_id).includes(row.part_id)
        if (!isExpanded && isAroundSelected) selectRow(row)
    }

    const isRowExpanded = (row: LayerRow) =>
        row.kind === "screen" ? row.isExpanded : row.kind === "part" && row.hasChildren && row.isExpanded

    const step = (by: 1 | -1) => {
        let index = activeIndex + by
        while (rows[index]?.kind === "slot") index += by
        selectRow(rows[index] ?? (activeIndex === -1 ? rows[0] : undefined))
    }

    const handleKeys = (event: KeyboardEvent) => {
        if (event.target !== event.currentTarget || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey)
            return
        const row = rows[activeIndex]
        const actions: Record<string, () => void> = {
            ArrowDown: () => step(1),
            ArrowUp: () => step(-1),
            Home: () => selectRow(rows[0]),
            End: () => selectRow([...rows].reverse().find(({ kind }) => kind !== "slot")),
            ArrowRight: () => {
                if (!row) return
                if (isRowExpanded(row)) return step(1)
                if (row.kind === "screen" || (row.kind === "part" && row.hasChildren)) setExpanded(row, true)
            },
            ArrowLeft: () => {
                if (!row) return
                if (isRowExpanded(row)) return setExpanded(row, false)
                if (row.kind !== "part") return
                editor.select({ mockup_id: row.mockup_id, part_id: row.part.place.parent })
            },
            Enter: onEdit,
        }
        const action = actions[event.key]
        if (!action) return
        event.preventDefault()
        action()
    }

    const rowOf = (event: MouseEvent) => {
        const id = (event.target as HTMLElement).closest<HTMLElement>("[data-row]")?.dataset.row
        return rows.find((row) => row.id === id)
    }

    return (
        <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto p-1.5">
            <TreeWithMenu
                aria-label="Layers"
                data-keys="layers"
                tabIndex={0}
                aria-activedescendant={activeIndex >= 0 ? `layer-${selectedRowId}` : undefined}
                getActions={getActions}
                onKeyDown={handleKeys}
                onContextMenu={(event) => selectRow(rowOf(event))}
                className={cn(
                    "group/tree relative min-h-full rounded-md outline-none",
                    // The selected row shows the focus, so the tree does so only without one.
                    activeIndex === -1 && "focus-visible:ring-2 focus-visible:ring-focus",
                )}
                style={{ height: virtualizer.getTotalSize() }}
            >
                {virtualizer.getVirtualItems().map(({ index, key, start }) => {
                    const row = rows[index]
                    if (!row) return null
                    return (
                        <div
                            key={key}
                            className="absolute inset-x-0 top-0"
                            style={{ transform: `translateY(${start}px)`, height: rowHeight }}
                        >
                            <LayerRowView
                                row={row}
                                components={components}
                                isSelected={row.id === selectedRowId}
                                dropAt={drop?.row_id === row.id ? drop.at : undefined}
                                editedOption={
                                    row.kind === "part" &&
                                    editing?.part_id === row.part_id &&
                                    selected?.mockup_id === row.mockup_id
                                        ? editing.option
                                        : undefined
                                }
                                getActions={getActions}
                                onSelect={() => selectRow(row)}
                                onEdit={onEdit}
                                onExpandedChange={(isExpanded) => setExpanded(row, isExpanded)}
                                onHover={(isHovered) =>
                                    editor.set({
                                        hovered:
                                            isHovered && row.kind === "part"
                                                ? { mockup_id: row.mockup_id, part_id: row.part_id }
                                                : null,
                                    })
                                }
                            />
                        </div>
                    )
                })}
            </TreeWithMenu>
        </div>
    )
}
