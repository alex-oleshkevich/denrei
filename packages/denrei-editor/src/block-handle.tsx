import { Button } from "@denrei/kit/components/ui/button"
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
import type { Editor } from "@tiptap/core"
import { Fragment, type Node as ProseNode } from "@tiptap/pm/model"
import { NodeSelection, TextSelection } from "@tiptap/pm/state"
import { GripVertical } from "lucide-react"
import { type DragEvent, type RefObject, useEffect, useRef, useState } from "react"
import { TURN_INTO_OPTIONS } from "./slash-items"

const BLOCK_NAMES: Record<string, string> = {
    paragraph: "Paragraph",
    heading: "Heading",
    bulletList: "List",
    orderedList: "List",
    taskList: "Checklist",
    blockquote: "Quote",
    codeBlock: "Code",
    horizontalRule: "Divider",
}

type BlockHandleProps = { editor: Editor; container: RefObject<HTMLElement | null>; commit: () => void }

type Placement = { pos: number; top: number }

function topLevelStart(editor: Editor, pos: number) {
    const $pos = editor.state.doc.resolve(pos)
    return $pos.depth ? $pos.before(1) : pos
}

function swap(editor: Editor, from: number) {
    const { doc, tr } = editor.state
    const first = doc.nodeAt(from) as ProseNode
    const second = doc.nodeAt(from + first.nodeSize) as ProseNode
    editor.view.dispatch(tr.replaceWith(from, from + first.nodeSize + second.nodeSize, Fragment.from([second, first])))
}

export default function BlockHandle({ editor, container, commit }: BlockHandleProps) {
    const [placement, setPlacement] = useState<Placement | undefined>()
    const [isOpen, setIsOpen] = useState(false)
    const hovered = useRef<Node | undefined>(undefined)
    const frame = useRef(0)
    const trigger = useRef<HTMLButtonElement>(null)

    useEffect(() => {
        const wrapper = container.current
        if (!wrapper) return
        const host = wrapper

        function measure() {
            frame.current = 0
            if (isOpen || !editor.isInitialized) return
            const { view } = editor
            let pos: number | undefined
            if (editor.isEditable) {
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
            setPlacement((current) => (current?.pos === pos && current.top === top ? current : { pos, top }))
        }

        function schedule() {
            if (!frame.current) frame.current = requestAnimationFrame(measure)
        }

        function onPointerMove(event: PointerEvent) {
            if (!editor.isInitialized || !(event.target instanceof Node) || event.target === editor.view.dom) return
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
            measure()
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
        }
    }, [editor, container, isOpen])

    if (!placement) return null

    const { doc } = editor.state
    const node = doc.nodeAt(placement.pos)
    if (!node) return null
    const { pos } = placement
    const end = pos + node.nodeSize
    const previous = placement.pos > 0 ? doc.resolve(placement.pos).nodeBefore : null
    const next = doc.nodeAt(end)
    const name = BLOCK_NAMES[node.type.name] ?? "Block"

    function onDragStart(event: DragEvent<HTMLButtonElement>) {
        const { view } = editor
        view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)))
        view.dragging = { slice: view.state.selection.content(), move: true }
        event.dataTransfer.effectAllowed = "move"
        event.dataTransfer.setData("text/plain", "")
        const block = view.nodeDOM(pos)
        if (block instanceof HTMLElement) event.dataTransfer.setDragImage(block, 0, 0)
    }

    return (
        <DropdownMenu open={isOpen} onOpenChange={setIsOpen}>
            <DropdownMenuTrigger
                render={
                    <Button
                        ref={trigger}
                        variant="ghost"
                        size="icon-sm"
                        draggable
                        aria-label={`${name} actions`}
                        onDragStart={onDragStart}
                        onDragEnd={() => {
                            editor.view.dragging = null
                        }}
                        className="absolute -left-6 size-5 cursor-grab text-fg-tertiary opacity-0 hover:bg-band hover:text-fg-primary focus-visible:opacity-100 aria-expanded:opacity-100 group-focus-within/editor:opacity-100 group-hover/editor:opacity-100 pointer-coarse:opacity-100"
                        style={{ top: placement.top }}
                    />
                }
            >
                <GripVertical />
            </DropdownMenuTrigger>
            {isOpen && (
                <DropdownMenuContent align="start" className="w-auto min-w-44">
                    <DropdownMenuSub>
                        <DropdownMenuSubTrigger>Turn into…</DropdownMenuSubTrigger>
                        <DropdownMenuSubContent>
                            {TURN_INTO_OPTIONS.map((option) => (
                                <DropdownMenuItem
                                    key={option.id}
                                    onClick={() => {
                                        const chain = editor
                                            .chain()
                                            .focus()
                                            .command(({ tr }) => {
                                                tr.setSelection(TextSelection.near(tr.doc.resolve(placement.pos + 1)))
                                                return true
                                            })
                                        option.apply(chain).run()
                                        commit()
                                    }}
                                >
                                    {option.label}
                                </DropdownMenuItem>
                            ))}
                        </DropdownMenuSubContent>
                    </DropdownMenuSub>
                    <DropdownMenuItem
                        onClick={() => {
                            editor.view.dispatch(editor.state.tr.insert(end, node))
                            commit()
                        }}
                    >
                        Duplicate
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        disabled={!previous}
                        onClick={() => {
                            swap(editor, placement.pos - (previous as ProseNode).nodeSize)
                            commit()
                        }}
                    >
                        Move up
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        disabled={!next}
                        onClick={() => {
                            swap(editor, placement.pos)
                            commit()
                        }}
                    >
                        Move down
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                        variant="destructive"
                        onClick={() => {
                            editor.view.dispatch(editor.state.tr.delete(placement.pos, end))
                            commit()
                        }}
                    >
                        Delete block
                    </DropdownMenuItem>
                </DropdownMenuContent>
            )}
        </DropdownMenu>
    )
}
