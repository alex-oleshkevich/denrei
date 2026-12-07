import {
    DndContext,
    type DragEndEvent,
    type KeyboardCoordinateGetter,
    KeyboardSensor,
    useDraggable,
    useSensor,
    useSensors,
} from "@dnd-kit/core"
import { CircleDot, Plus } from "lucide-react"
import { useState } from "react"
import { expect, fn, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Button } from "../ui/button"
import { BoardColumn } from "./board-column"

const COLUMN_STEP = 340

const jumpColumn: KeyboardCoordinateGetter = (event, { currentCoordinates }) => {
    if (event.code !== "ArrowRight") return undefined
    event.preventDefault()
    return { ...currentCoordinates, x: currentCoordinates.x + COLUMN_STEP }
}

const titles = ["Rotate refresh tokens", "Show a clear message on expired links", "End sessions on sign-out"]
const longTitle =
    "Make the importer resumable so a failed run on a very large workspace picks up where it stopped instead of starting over from the first record"

type DemoCardProps = { id: string; title: string }

function DemoCard({ id, title }: DemoCardProps) {
    const { setNodeRef, attributes, listeners, isDragging } = useDraggable({ id })
    return (
        <div
            ref={setNodeRef}
            {...attributes}
            {...listeners}
            className={`rounded-lg bg-panel px-3 py-2.5 text-fg-primary text-ui shadow-card outline-none focus-visible:ring-2 focus-visible:ring-focus ${isDragging ? "opacity-60" : ""}`}
        >
            <span className="line-clamp-2">{title}</span>
        </div>
    )
}

const cards = (items: readonly string[]) => items.map((title) => <DemoCard key={title} id={title} title={title} />)

const meta = preview.meta({
    title: "Components/Board column",
    tags: ["autodocs"],
    component: BoardColumn,
    args: { id: "todo", title: "Todo", icon: <CircleDot className="size-4 text-fg-tertiary" /> },
    parameters: { layout: "padded" },
    decorators: [
        (Story) => (
            <DndContext>
                <div className="flex h-96 items-stretch gap-3">
                    <Story />
                </div>
            </DndContext>
        ),
    ],
})

export const WithCards = meta.story({
    args: {
        actions: (
            <Button variant="ghost" size="icon-sm" aria-label="New card">
                <Plus />
            </Button>
        ),
        children: cards(titles),
    },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("heading", { name: "Todo" })).toBeVisible()
        await expect(canvas.getByRole("heading", { name: "Todo" }).parentElement).not.toHaveTextContent(/\d/)
    },
})

export const WithCardsDark = meta.story({ ...WithCards.input, globals: { theme: "dark" } })

export const Empty = meta.story({
    args: { empty: "Nothing here yet" },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Nothing here yet")).toBeVisible()
    },
})

export const EmptyDark = meta.story({ ...Empty.input, globals: { theme: "dark" } })

export const LongTitles = meta.story({
    args: { title: "A column title long enough that it has to truncate", children: cards([longTitle, ...titles]) },
})

export const Collapsed = meta.story({
    args: { collapsed: true, onCollapsedChange: fn() },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Show Todo" }))
        await expect(args.onCollapsedChange).toHaveBeenCalledWith(false)
    },
})

export const CollapsedDark = meta.story({ ...Collapsed.input, globals: { theme: "dark" } })

export const Collapsible = meta.story({
    args: { children: cards(titles), onCollapsedChange: fn() },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Hide Todo" }))
        await expect(args.onCollapsedChange).toHaveBeenCalledWith(true)
    },
})

export const DragWithKeyboard = meta.story({
    args: { id: "todo", children: undefined },
    render: function Render() {
        const sensors = useSensors(useSensor(KeyboardSensor, { coordinateGetter: jumpColumn }))
        const [column, setColumn] = useState("todo")
        const onDragEnd = ({ over }: DragEndEvent) => over && setColumn(String(over.id))
        return (
            <DndContext sensors={sensors} onDragEnd={onDragEnd}>
                <div data-testid="column" data-column={column} className="flex h-96 items-stretch gap-3">
                    <BoardColumn id="todo" title="Todo">
                        {column === "todo" && <DemoCard id="card" title="Rotate refresh tokens" />}
                    </BoardColumn>
                    <BoardColumn id="done" title="Done">
                        {column === "done" && <DemoCard id="card" title="Rotate refresh tokens" />}
                    </BoardColumn>
                </div>
            </DndContext>
        )
    },
    play: async ({ canvas, userEvent }) => {
        await userEvent.tab()
        await userEvent.keyboard(" ")
        await userEvent.keyboard("{ArrowRight}")
        await userEvent.keyboard(" ")
        await waitFor(() => expect(canvas.getByTestId("column")).toHaveAttribute("data-column", "done"))
    },
})
