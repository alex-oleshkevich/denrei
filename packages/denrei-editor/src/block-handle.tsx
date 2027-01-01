import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    DropdownMenuTrigger,
} from "@denrei/kit/components/ui/dropdown-menu"
import { copyToClipboard } from "@denrei/kit/lib/clipboard"
import type { ChainedCommands, Editor } from "@tiptap/core"
import { Fragment, type Node as ProseNode } from "@tiptap/pm/model"
import { NodeSelection, TextSelection } from "@tiptap/pm/state"
import { Ellipsis, GripVertical, Plus } from "lucide-react"
import { type DragEvent, type RefObject, useEffect, useRef, useState } from "react"
import { flushSync } from "react-dom"
import { headingAnchor } from "./heading-anchors"
import { TURN_INTO_OPTIONS } from "./slash-items"

const BLOCK_NAMES: Record<string, string> = {
    paragraph: "Paragraph",
    heading: "Heading",
    bulletList: "List",
    orderedList: "List",
    taskList: "Checklist",
    blockquote: "Quote",
    codeBlock: "Code",
    table: "Table",
    horizontalRule: "Divider",
}

const TABLE_ACTIONS = [
    { label: "Add row below", run: (chain: ChainedCommands) => chain.addRowAfter() },
    { label: "Add column right", run: (chain: ChainedCommands) => chain.addColumnAfter() },
    { label: "Delete row", run: (chain: ChainedCommands) => chain.deleteRow() },
    { label: "Delete column", run: (chain: ChainedCommands) => chain.deleteColumn() },
]

/** Follows a top-level block from its start position; the position is null once the block is gone. */
export type TrackBlock = (editor: Editor, start: number) => () => number | null

type BlockHandleProps = {
    editor: Editor
    container: RefObject<HTMLElement | null>
    commit: () => void
    trackBlock?: TrackBlock
}

type Placement = { block: HTMLElement; top: number }

type Block = { pos: number; node: ProseNode; end: number }

function topLevelStart(editor: Editor, pos: number) {
    const $pos = editor.state.doc.resolve(pos)
    return $pos.depth ? $pos.before(1) : pos
}

const positionOf = (editor: Editor, block: HTMLElement) => topLevelStart(editor, editor.view.posAtDOM(block, 0))

export const trackByDom: TrackBlock = (editor, start) => {
    const dom = editor.view.nodeDOM(start)
    return () => (dom instanceof HTMLElement && editor.view.dom.contains(dom) ? positionOf(editor, dom) : null)
}

function swap(editor: Editor, from: number) {
    const { doc, tr } = editor.state
    const first = doc.nodeAt(from) as ProseNode
    const second = doc.nodeAt(from + first.nodeSize) as ProseNode
    editor.view.dispatch(tr.replaceWith(from, from + first.nodeSize + second.nodeSize, Fragment.from([second, first])))
}

export default function BlockHandle({ editor, container, commit, trackBlock = trackByDom }: BlockHandleProps) {
    const [placement, setPlacement] = useState<Placement | undefined>()
    const [isOpen, setIsOpen] = useState(false)
    const hovered = useRef<Node | undefined>(undefined)
    const frame = useRef(0)
    const trigger = useRef<HTMLDivElement>(null)
    const opened = useRef<(() => number | null) | undefined>(undefined)
    const stopFollowingDrag = useRef<() => void>(undefined)

    useEffect(() => () => stopFollowingDrag.current?.(), [])

    useEffect(() => {
        const wrapper = container.current
        if (!wrapper) return
        const host = wrapper
        const coarse = window.matchMedia("(pointer: coarse)")

        function measure() {
            frame.current = 0
            if (!editor.isInitialized) return
            const { view } = editor
            let pos: number | undefined
            if (isOpen) {
                pos = opened.current?.() ?? undefined
                if (pos === undefined) return setIsOpen(false)
            } else if (editor.isEditable) {
                const hover = hovered.current && view.dom.contains(hovered.current) ? hovered.current : undefined
                const anchor = hover ?? view.domAtPos(view.state.selection.from).node
                pos = topLevelStart(editor, view.posAtDOM(anchor, 0))
            }
            const block = pos === undefined ? null : view.nodeDOM(pos)
            if (pos === undefined || !(block instanceof HTMLElement)) {
                setPlacement(undefined)
                return
            }
            const wrapperTop = host.getBoundingClientRect().top
            const top = block.getBoundingClientRect().top - wrapperTop
            setPlacement((current) => (current?.block === block && current.top === top ? current : { block, top }))
        }

        function schedule() {
            if (!frame.current) frame.current = requestAnimationFrame(measure)
        }

        function onPointerMove(event: PointerEvent) {
            if (
                coarse.matches ||
                !editor.isInitialized ||
                !(event.target instanceof Node) ||
                event.target === editor.view.dom
            )
                return
            if (editor.view.dom.contains(event.target)) hovered.current = event.target
            schedule()
        }

        function onPointerLeave() {
            hovered.current = undefined
            schedule()
        }

        function onKeyDown(event: KeyboardEvent) {
            if (event.code !== "KeyM" || !event.altKey || !(event.ctrlKey || event.metaKey)) return
            event.preventDefault()
            hovered.current = undefined
            flushSync(measure)
            trigger.current?.focus()
        }

        editor.on("create", schedule)
        editor.on("transaction", schedule)
        wrapper.addEventListener("pointermove", onPointerMove)
        wrapper.addEventListener("pointerleave", onPointerLeave)
        wrapper.addEventListener("keydown", onKeyDown)
        schedule()
        return () => {
            editor.off("create", schedule)
            editor.off("transaction", schedule)
            wrapper.removeEventListener("pointermove", onPointerMove)
            wrapper.removeEventListener("pointerleave", onPointerLeave)
            wrapper.removeEventListener("keydown", onKeyDown)
            cancelAnimationFrame(frame.current)
            frame.current = 0
        }
    }, [editor, container, isOpen])

    if (!placement || !editor.view.dom.contains(placement.block)) return null

    const { doc } = editor.state
    const pos = (isOpen ? opened.current?.() : undefined) ?? positionOf(editor, placement.block)
    const node = doc.nodeAt(pos)
    if (!node) return null
    const previous = pos > 0 ? doc.resolve(pos).nodeBefore : null
    const next = doc.nodeAt(pos + node.nodeSize)
    const name = BLOCK_NAMES[node.type.name] ?? "Block"
    const anchor = node.type.name === "heading" ? headingAnchor(editor.state, pos) : undefined
    const block = placement.block

    function onOpenChange(open: boolean) {
        if (open) opened.current = trackBlock(editor, positionOf(editor, block))
        setIsOpen(open)
    }

    // Others may have changed the document since the menu opened, so each action finds its block when it runs.
    function onBlock(run: (current: Block) => void) {
        return () => {
            const at = opened.current?.() ?? null
            const current = at === null ? null : editor.state.doc.nodeAt(at)
            if (at === null || !current) return setIsOpen(false)
            run({ pos: at, node: current, end: at + current.nodeSize })
            commit()
        }
    }

    function onDragStart(event: DragEvent<HTMLDivElement>) {
        stopFollowingDrag.current?.()
        const { view } = editor
        const pos = positionOf(editor, block)
        const follow = trackBlock(editor, pos)
        const take = (at: number) => {
            view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, at)))
            view.dragging = { slice: view.state.selection.content(), move: true }
        }
        // Others may change or delete the block while it is dragged, so the drop takes it as it is then.
        // A deleted block takes its handle and the handle's dragend along, so the drop itself stops following.
        const onDrop = (drop: Event) => {
            stopFollowingDrag.current?.()
            const at = follow()
            if (at !== null) return take(at)
            drop.preventDefault()
            drop.stopImmediatePropagation()
            view.dragging = null
        }
        setIsOpen(false)
        take(pos)
        view.dom.addEventListener("drop", onDrop, { capture: true })
        stopFollowingDrag.current = () => view.dom.removeEventListener("drop", onDrop, { capture: true })
        event.dataTransfer.effectAllowed = "move"
        event.dataTransfer.setData("text/plain", "")
        const dom = view.nodeDOM(pos)
        if (dom instanceof HTMLElement) event.dataTransfer.setDragImage(dom, 0, 0)
    }

    function addBelow() {
        const start = positionOf(editor, block)
        const node = editor.state.doc.nodeAt(start)
        if (!node) return
        editor
            .chain()
            .focus()
            .insertContentAt(start + node.nodeSize, { type: "paragraph", content: [{ type: "text", text: "/" }] })
            .run()
    }

    return (
        <>
            <button
                type="button"
                tabIndex={-1}
                aria-label="Add block below"
                onClick={addBelow}
                className="absolute -left-10 grid h-5 w-4 place-items-center rounded-md text-fg-tertiary opacity-0 outline-none hover:bg-band hover:text-fg-primary focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-ring/50 group-focus-within/editor:opacity-100 group-hover/editor:opacity-100 pointer-coarse:hidden @max-2xl/main:hidden [&_svg]:size-3.5"
                style={{ top: placement.top }}
            >
                <Plus />
            </button>
            <DropdownMenu open={isOpen} onOpenChange={onOpenChange}>
                <DropdownMenuTrigger
                    nativeButton={false}
                    render={
                        // biome-ignore lint/a11y/useSemanticElements: Firefox can't start a native drag from a <button>
                        <div
                            ref={trigger}
                            role="button"
                            tabIndex={0}
                            draggable
                            aria-label={`${name} actions`}
                            onDragStart={onDragStart}
                            onDragEnd={() => {
                                stopFollowingDrag.current?.()
                                editor.view.dragging = null
                            }}
                            className="press-shrink absolute -left-6 grid size-5 cursor-grab place-items-center rounded-md text-fg-tertiary opacity-0 outline-none hover:bg-band hover:text-fg-primary focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-ring/50 [&_svg]:size-4 aria-expanded:opacity-100 group-focus-within/editor:opacity-100 group-hover/editor:opacity-100 md:pointer-coarse:left-0 md:pointer-coarse:opacity-100 max-md:pointer-events-none max-md:-right-4 max-md:left-auto max-md:-mt-2.5 max-md:size-touch max-md:justify-end max-md:group-focus-within/editor:pointer-events-auto max-md:aria-expanded:pointer-events-auto"
                            style={{ top: placement.top }}
                        />
                    }
                >
                    <GripVertical className="max-md:hidden" />
                    <Ellipsis className="md:hidden" />
                </DropdownMenuTrigger>
                {isOpen && (
                    <DropdownMenuContent align="start" sheetTitle={name} className="w-auto min-w-44">
                        <DropdownMenuSub>
                            <DropdownMenuSubTrigger>Turn into…</DropdownMenuSubTrigger>
                            <DropdownMenuSubContent>
                                {TURN_INTO_OPTIONS.map((option) => (
                                    <DropdownMenuItem
                                        key={option.id}
                                        onClick={onBlock(({ pos }) => {
                                            const chain = editor
                                                .chain()
                                                .focus()
                                                .command(({ tr }) => {
                                                    tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1)))
                                                    return true
                                                })
                                            option.apply(chain).run()
                                        })}
                                    >
                                        {option.label}
                                    </DropdownMenuItem>
                                ))}
                            </DropdownMenuSubContent>
                        </DropdownMenuSub>
                        {node.type.name === "table" &&
                            TABLE_ACTIONS.map((action) => (
                                <DropdownMenuItem
                                    key={action.label}
                                    onClick={onBlock(({ pos, end }) => {
                                        const { from } = editor.state.selection
                                        const isInside = from > pos && from < end
                                        const chain = editor.chain().focus()
                                        if (!isInside) chain.setTextSelection(pos + 3)
                                        action.run(chain).run()
                                    })}
                                >
                                    {action.label}
                                </DropdownMenuItem>
                            ))}
                        {anchor && (
                            <DropdownMenuItem
                                onClick={() =>
                                    copyToClipboard(
                                        `${location.origin}${location.pathname}${location.search}#${encodeURIComponent(anchor)}`,
                                        "link",
                                    )
                                }
                            >
                                Copy link
                            </DropdownMenuItem>
                        )}
                        <DropdownMenuItem
                            onClick={onBlock(({ node, end }) =>
                                editor.view.dispatch(editor.state.tr.insert(end, node)),
                            )}
                        >
                            Duplicate
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            disabled={!previous}
                            onClick={onBlock(({ pos }) => {
                                const above = editor.state.doc.resolve(pos).nodeBefore
                                if (above) swap(editor, pos - above.nodeSize)
                            })}
                        >
                            Move up
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            disabled={!next}
                            onClick={onBlock(({ pos, end }) => {
                                if (editor.state.doc.nodeAt(end)) swap(editor, pos)
                            })}
                        >
                            Move down
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            variant="destructive"
                            onClick={onBlock(({ pos, end }) => editor.view.dispatch(editor.state.tr.delete(pos, end)))}
                        >
                            Delete block
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                )}
            </DropdownMenu>
        </>
    )
}
