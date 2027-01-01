import { GroupBand } from "@denrei/kit/components/app/list"
import { RowMenu, type RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { SettingsBox, SettingsGroup, SettingsRow } from "@denrei/kit/components/app/settings/layout"
import { Button } from "@denrei/kit/components/ui/button"
import { cn } from "@denrei/kit/lib/utils"
import {
    type Announcements,
    closestCenter,
    DndContext,
    type DragEndEvent,
    KeyboardSensor,
    PointerSensor,
    type UniqueIdentifier,
    useSensor,
    useSensors,
} from "@dnd-kit/core"
import {
    SortableContext,
    sortableKeyboardCoordinates,
    useSortable,
    verticalListSortingStrategy,
} from "@dnd-kit/sortable"
import { GripVertical, Plus } from "lucide-react"
import { type ComponentProps, type KeyboardEvent, memo, type ReactNode, type Ref, useMemo, useState } from "react"
import { withContextMenu } from "@/hoc/withContextMenu"
import { DeleteStatusDialog, StatusNameDialog } from "./status-dialogs"

const DRAG_DISTANCE_PX = 5
const DRAG_KEYS = new Set(["ArrowUp", "ArrowDown", "Escape"])

// Base UI dialogs stop arrow keys before dnd-kit's document listener and close on Escape; they read `key`, dnd-kit reads `code`.
function forwardToDrag(event: KeyboardEvent) {
    if (!DRAG_KEYS.has(event.code)) return
    event.preventDefault()
    event.stopPropagation()
    document.dispatchEvent(new window.KeyboardEvent("keydown", { code: event.code }))
}

export type EditableStatus = {
    id: string
    name: string
    icon: ReactNode
    /** The status can be renamed, but not moved or deleted. */
    isFixed?: boolean
}

export type StatusCategoryData = {
    category: string
    title: string
    note?: string
    canAdd: boolean
    statuses: readonly EditableStatus[]
}

export type StatusListEditorProps = {
    title?: string
    /** What holds a status, such as "releases". */
    itemsName: string
    categories: readonly StatusCategoryData[]
    /** The category whose "New status" dialog is open. */
    addingTo: string | undefined
    onAddingToChange: (category: string | undefined) => void
    onAdd: (category: string, name: string) => Promise<unknown>
    onRename: (id: string, name: string) => Promise<unknown>
    /** `position` counts from zero inside the category. */
    onMove: (id: string, position: number) => void
    onDelete: (id: string, move_to?: string) => Promise<unknown>
}

type OpenDialog = { kind: "rename" | "delete"; status: EditableStatus }

const movableIn = (category: StatusCategoryData) => category.statuses.filter(({ isFixed }) => !isFixed)

export function StatusListEditor({
    title,
    itemsName,
    categories,
    addingTo,
    onAddingToChange,
    onAdd,
    onRename,
    onMove,
    onDelete,
}: StatusListEditorProps) {
    const [dialog, setDialog] = useState<OpenDialog>()
    const close = () => setDialog(undefined)
    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: DRAG_DISTANCE_PX } }),
        useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates, scrollBehavior: "auto" }),
    )
    const takenNames = categories.flatMap(({ statuses }) => statuses.map(({ name }) => name))
    const adding = categories.find(({ category }) => category === addingTo)

    return (
        <SettingsGroup title={title}>
            <SettingsBox>
                {categories.map((category) => {
                    const movable = movableIn(category)
                    const drop = ({ active, over }: DragEndEvent) => {
                        if (!over || over.id === active.id) return
                        onMove(
                            String(active.id),
                            category.statuses.findIndex(({ id }) => id === over.id),
                        )
                    }
                    const nameOf = (id: UniqueIdentifier) => category.statuses.find((status) => status.id === id)?.name
                    const announcements: Announcements = {
                        onDragStart: ({ active }) => `Picked up ${nameOf(active.id)}.`,
                        onDragOver: ({ active, over }) =>
                            over ? `${nameOf(active.id)} is over ${nameOf(over.id)}.` : undefined,
                        onDragEnd: ({ active, over }) =>
                            over ? `Dropped ${nameOf(active.id)} at ${nameOf(over.id)}.` : undefined,
                        onDragCancel: ({ active }) => `Moving ${nameOf(active.id)} was canceled.`,
                    }
                    return (
                        <section
                            key={category.category}
                            aria-label={category.title}
                            className="[&>*+*]:border-settings-line [&>*+*]:border-t"
                        >
                            <GroupBand
                                label={
                                    <>
                                        {category.title}
                                        {category.note && (
                                            <span className="ml-2 font-normal text-fg-tertiary text-meta">
                                                {category.note}
                                            </span>
                                        )}
                                    </>
                                }
                                actionsVisible
                                actions={
                                    category.canAdd && (
                                        <Button
                                            variant="ghost"
                                            size="icon-sm"
                                            aria-label={`Add a status to ${category.title}`}
                                            title={`Add a status to ${category.title}`}
                                            className="text-fg-tertiary"
                                            onClick={() => onAddingToChange(category.category)}
                                        >
                                            <Plus />
                                        </Button>
                                    )
                                }
                            />
                            <DndContext
                                sensors={sensors}
                                collisionDetection={closestCenter}
                                onDragEnd={drop}
                                accessibility={{ announcements }}
                            >
                                <SortableContext
                                    items={movable.map(({ id }) => id)}
                                    strategy={verticalListSortingStrategy}
                                >
                                    {category.statuses.map((status) => (
                                        <SortableStatus
                                            key={status.id}
                                            status={status}
                                            canMove={!status.isFixed && movable.length > 1}
                                            onOpenDialog={setDialog}
                                        />
                                    ))}
                                </SortableContext>
                            </DndContext>
                        </section>
                    )
                })}
            </SettingsBox>
            {adding && (
                <StatusNameDialog
                    title={`New ${adding.title} status`}
                    submitLabel="Create status"
                    takenNames={takenNames}
                    onSubmit={(name) => onAdd(adding.category, name)}
                    onClose={() => onAddingToChange(undefined)}
                />
            )}
            {dialog?.kind === "rename" && (
                <StatusNameDialog
                    title="Rename status"
                    submitLabel="Save"
                    name={dialog.status.name}
                    takenNames={takenNames}
                    onSubmit={(name) => onRename(dialog.status.id, name)}
                    onClose={close}
                />
            )}
            {dialog?.kind === "delete" && (
                <DeleteStatusDialog
                    name={dialog.status.name}
                    itemsName={itemsName}
                    replacements={categories
                        .filter(({ statuses }) => statuses.some(({ id }) => id === dialog.status.id))
                        .flatMap(movableIn)
                        .filter(({ id }) => id !== dialog.status.id)}
                    onDelete={(move_to) => onDelete(dialog.status.id, move_to)}
                    onClose={close}
                />
            )}
        </SettingsGroup>
    )
}

type StatusActionsProps = {
    status: EditableStatus
    canMove: boolean
    onOpenDialog: (dialog: OpenDialog) => void
}

const SortableStatus = memo(function SortableStatus({ status, canMove, onOpenDialog }: StatusActionsProps) {
    const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
        id: status.id,
        disabled: !canMove,
    })
    const offset = transform?.y
    const style = useMemo(
        () => ({ transform: offset === undefined ? undefined : `translateY(${offset}px)`, transition }),
        [offset, transition],
    )
    const handle = useMemo(
        () =>
            canMove ? (
                <button
                    {...attributes}
                    {...listeners}
                    {...(isDragging && { onKeyDown: forwardToDrag })}
                    ref={setActivatorNodeRef}
                    type="button"
                    aria-label={`Reorder ${status.name}`}
                    className="grid h-control w-4 cursor-grab touch-none place-items-center rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-focus max-md:-mx-3.5 max-md:size-touch"
                >
                    <GripVertical />
                </button>
            ) : (
                <span className="w-4" />
            ),
        [canMove, attributes, listeners, isDragging, setActivatorNodeRef, status.name],
    )
    return (
        <StatusRow
            ref={setNodeRef}
            status={status}
            canMove={canMove}
            onOpenDialog={onOpenDialog}
            className={cn("min-h-11 py-1.5", isDragging && "relative z-[1] bg-band")}
            style={style}
            handle={handle}
        />
    )
})

type StatusRowProps = Omit<ComponentProps<"div">, "title" | "children"> &
    StatusActionsProps & { handle: ReactNode; ref: Ref<HTMLDivElement> }

const statusActions = ({ status, canMove, onOpenDialog }: StatusActionsProps): RowMenuAction[] => [
    { id: "rename", label: "Rename…", movesFocus: true, onSelect: () => onOpenDialog({ kind: "rename", status }) },
    ...(status.isFixed
        ? []
        : [
              {
                  id: "delete",
                  label: canMove ? "Delete…" : "Delete (last in its category)",
                  destructive: true,
                  disabled: !canMove,
                  movesFocus: true,
                  onSelect: () => onOpenDialog({ kind: "delete", status }),
              },
          ]),
]

function StatusRowView({ status, canMove, onOpenDialog, handle, ...props }: StatusRowProps) {
    return (
        <SettingsRow
            {...props}
            icon={
                <span className="flex items-center gap-2.5">
                    {handle}
                    {status.icon}
                </span>
            }
            title={
                <button
                    type="button"
                    onClick={() => onOpenDialog({ kind: "rename", status })}
                    className="press-row wrap-anywhere rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-focus max-md:relative max-md:z-[1] max-md:-my-3 max-md:py-3"
                >
                    {status.name}
                </button>
            }
            menu={
                <RowMenu
                    label={`Actions for ${status.name}`}
                    getActions={() => statusActions({ status, canMove, onOpenDialog })}
                />
            }
        />
    )
}

const StatusRow = withContextMenu(StatusRowView, statusActions)
