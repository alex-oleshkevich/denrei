import { EmptyState } from "@denrei/kit/components/app/chrome"
import { HueDot } from "@denrei/kit/components/app/pills"
import { RowColumn } from "@denrei/kit/components/app/responsive"
import { RowMenu, type RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { SearchField } from "@denrei/kit/components/app/search-field"
import { inputClass } from "@denrei/kit/components/app/settings/controls"
import { SettingsBox, SettingsGroup } from "@denrei/kit/components/app/settings/layout"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { Button } from "@denrei/kit/components/ui/button"
import { cn } from "@denrei/kit/lib/utils"
import { ChevronRight, FolderPlus, ListFilter, Plus, Tag } from "lucide-react"
import {
    type ChangeEvent,
    type ComponentProps,
    type FocusEvent,
    type KeyboardEvent,
    useDeferredValue,
    useId,
    useMemo,
    useRef,
    useState,
} from "react"
import type { WorkspaceLabel } from "@/features/issues"
import { withContextMenu } from "@/hoc/withContextMenu"
import { apiErrorMessage } from "@/lib/api"

const MAX_NAME_LENGTH = 64

type Sort = "asc" | "desc"

const SORT_OPTIONS: { value: Sort; label: string }[] = [
    { value: "asc", label: "Name A–Z" },
    { value: "desc", label: "Name Z–A" },
]

export type LabelsSectionProps = {
    labels: readonly WorkspaceLabel[]
    onNew: () => void
    onNewGroup: () => void
    /** Rejects with the server's error, which shows under the rename field. */
    onRename: (label_id: string, name: string) => Promise<unknown>
    onEdit: (label: WorkspaceLabel) => void
    onMerge: (label: WorkspaceLabel) => void
    onArchive: (label_id: string) => void
    onUnarchive: (label_id: string) => void
}

type LabelActions = Omit<LabelsSectionProps, "labels" | "onNew" | "onNewGroup"> & {
    startRename: (label_id: string) => void
    stopRename: () => void
}

const matchesLabel = (q: string, label: WorkspaceLabel) =>
    !q || [label.name, label.group_name ?? "", label.description].some((text) => text.toLowerCase().includes(q))

export function LabelsSection({
    labels,
    onNew,
    onNewGroup,
    onRename,
    onEdit,
    onMerge,
    onArchive,
    onUnarchive,
}: LabelsSectionProps) {
    const [query, setQuery] = useState("")
    const [sort, setSort] = useState<Sort>("asc")
    const [renamingLabelId, setRenamingLabelId] = useState<string>()
    const [isArchivedOpen, setArchivedOpen] = useState(false)
    const deferredQuery = useDeferredValue(query.trim().toLowerCase())

    const actions = useMemo<LabelActions>(
        () => ({
            onRename,
            onEdit,
            onMerge,
            onArchive,
            onUnarchive,
            startRename: setRenamingLabelId,
            stopRename: () => setRenamingLabelId(undefined),
        }),
        [onRename, onEdit, onMerge, onArchive, onUnarchive],
    )

    const { groups, archived } = useMemo(() => {
        const direction = sort === "asc" ? 1 : -1
        const shown = labels
            .filter((label) => matchesLabel(deferredQuery, label))
            .sort((a, b) => direction * a.name.localeCompare(b.name))
        const byGroup = new Map<string, WorkspaceLabel[]>()
        const archived: WorkspaceLabel[] = []
        for (const label of shown) {
            if (label.archived_at) {
                archived.push(label)
                continue
            }
            const group_name = label.group_name ?? ""
            const groupLabels = byGroup.get(group_name)
            if (groupLabels) groupLabels.push(label)
            else byGroup.set(group_name, [label])
        }
        const groups = [...byGroup].sort(([a], [b]) => a.localeCompare(b))
        return { groups, archived }
    }, [labels, deferredQuery, sort])

    const handle = {
        archivedToggle() {
            setArchivedOpen((open) => !open)
        },
    }
    const hasActiveLabels = labels.some((label) => !label.archived_at)
    const showArchived = isArchivedOpen || deferredQuery !== ""

    const rows = (shown: readonly WorkspaceLabel[]) =>
        shown.map((label) => (
            <LabelRow
                key={label.label_id}
                label={label}
                isRenaming={label.label_id === renamingLabelId}
                actions={actions}
            />
        ))

    return (
        <div className="flex flex-col [&>section:first-of-type]:mt-0">
            <div className="mb-6 flex flex-wrap items-center gap-2">
                <SearchField
                    value={query}
                    onValueChange={setQuery}
                    label="Filter labels"
                    placeholder="Filter by name"
                    className="w-[28ch] @max-md/panel:w-full"
                />
                <OptionSelect label="Sort labels" value={sort} options={SORT_OPTIONS} onChange={setSort} />
                <span className="ml-auto flex gap-2">
                    <Button variant="ghost" onClick={onNewGroup}>
                        <FolderPlus />
                        New group
                    </Button>
                    <Button onClick={onNew}>
                        <Plus />
                        New label
                    </Button>
                </span>
            </div>

            {!hasActiveLabels && (
                <EmptyState
                    icon={<Tag />}
                    title="No labels yet"
                    description="Create the first label for this workspace."
                    action={
                        <Button onClick={onNew}>
                            <Plus /> New label
                        </Button>
                    }
                />
            )}
            {labels.length > 0 && hasActiveLabels && groups.length + archived.length === 0 && (
                <EmptyState
                    icon={<ListFilter />}
                    title="No labels match"
                    description="Try another name or clear the filters."
                    action={
                        <Button variant="outline" onClick={() => setQuery("")}>
                            Clear filters
                        </Button>
                    }
                />
            )}
            {groups.map(([group_name, groupLabels]) => (
                <SettingsGroup key={group_name} title={group_name}>
                    <SettingsBox>{rows(groupLabels)}</SettingsBox>
                </SettingsGroup>
            ))}
            {archived.length > 0 && (
                <SettingsGroup
                    title={
                        <button
                            type="button"
                            aria-expanded={showArchived}
                            onClick={handle.archivedToggle}
                            className="flex items-center gap-1.5 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-focus"
                        >
                            Archived
                            <ChevronRight
                                aria-hidden
                                className={cn(
                                    "size-3.5 text-fg-tertiary transition-transform duration-150",
                                    showArchived && "rotate-90",
                                )}
                            />
                        </button>
                    }
                >
                    {showArchived && <SettingsBox>{rows(archived)}</SettingsBox>}
                </SettingsGroup>
            )}
        </div>
    )
}

function labelActions(label: WorkspaceLabel, actions: LabelActions): RowMenuAction[] {
    if (label.archived_at) {
        return [{ id: "unarchive", label: "Unarchive", onSelect: () => actions.onUnarchive(label.label_id) }]
    }
    return [
        { id: "rename", label: "Rename", movesFocus: true, onSelect: () => actions.startRename(label.label_id) },
        { id: "edit", label: "Edit…", movesFocus: true, onSelect: () => actions.onEdit(label) },
        { id: "merge", label: "Merge…", movesFocus: true, onSelect: () => actions.onMerge(label) },
        { type: "separator", id: "separator" },
        { id: "archive", label: "Archive", destructive: true, onSelect: () => actions.onArchive(label.label_id) },
    ]
}

type LabelRowProps = ComponentProps<"div"> & {
    label: WorkspaceLabel
    isRenaming: boolean
    actions: LabelActions
}

function LabelRowView({ label, isRenaming, actions, className, ...props }: LabelRowProps) {
    const handle = {
        edit() {
            actions.onEdit(label)
        },
    }

    return (
        <div {...props} data-label-row className={cn("flex min-h-row items-center gap-3 px-4 py-1", className)}>
            <span className={cn("inline-flex", label.archived_at && "grayscale")}>
                <HueDot hue={label.hue} />
            </span>
            <span className="w-[190px] min-w-0 shrink text-ui @max-md/panel:flex-1">
                {isRenaming ? (
                    <RenameInput label={label} onRename={actions.onRename} onDone={actions.stopRename} />
                ) : (
                    <button
                        type="button"
                        disabled={Boolean(label.archived_at)}
                        onClick={handle.edit}
                        className={cn(
                            "block max-w-full truncate rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-focus",
                            label.archived_at ? "text-fg-secondary" : "text-fg-primary",
                        )}
                    >
                        {label.name}
                    </button>
                )}
            </span>
            <RowColumn priority={1}>
                <span className="min-w-0 flex-1 truncate text-fg-tertiary text-ui" title={label.description}>
                    {label.description}
                </span>
            </RowColumn>
            <span className="ml-auto shrink-0">
                <RowMenu label={`Actions for ${label.name}`} getActions={() => labelActions(label, actions)} />
            </span>
        </div>
    )
}

const LabelRow = withContextMenu(LabelRowView, ({ label, actions }) => labelActions(label, actions))

type RenameInputProps = {
    label: WorkspaceLabel
    onRename: LabelsSectionProps["onRename"]
    onDone: () => void
}

function RenameInput({ label, onRename, onDone }: RenameInputProps) {
    const [name, setName] = useState(label.name)
    const [error, setError] = useState<string>()
    const isClosing = useRef(false)
    const errorId = useId()

    const close = (input: HTMLInputElement, returnFocus: boolean) => {
        const trigger = input
            .closest("[data-label-row]")
            ?.querySelector<HTMLElement>("[data-slot=dropdown-menu-trigger]")
        isClosing.current = true
        onDone()
        if (returnFocus) trigger?.focus()
    }

    const save = async (input: HTMLInputElement, returnFocus: boolean) => {
        if (isClosing.current) return
        const next = name.trim()
        if (next && next !== label.name) {
            isClosing.current = true
            try {
                await onRename(label.label_id, next)
            } catch (failure) {
                isClosing.current = false
                setError(apiErrorMessage(failure, "name"))
                return
            }
        }
        close(input, returnFocus)
    }

    const handle = {
        change(event: ChangeEvent<HTMLInputElement>) {
            setName(event.target.value)
        },
        keyDown(event: KeyboardEvent<HTMLInputElement>) {
            if (event.key === "Enter") save(event.currentTarget, true)
            if (event.key === "Escape" && !isClosing.current) close(event.currentTarget, true)
        },
        blur(event: FocusEvent<HTMLInputElement>) {
            save(event.currentTarget, event.relatedTarget === null)
        },
        focus(event: FocusEvent<HTMLInputElement>) {
            event.currentTarget.select()
        },
    }

    return (
        <span className="flex flex-col gap-1">
            <input
                // biome-ignore lint/a11y/noAutofocus: the person asked to rename this row
                autoFocus
                aria-label={`Rename ${label.name}`}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? errorId : undefined}
                maxLength={MAX_NAME_LENGTH}
                value={name}
                onChange={handle.change}
                onKeyDown={handle.keyDown}
                onBlur={handle.blur}
                onFocus={handle.focus}
                className={inputClass}
            />
            {error && (
                <span id={errorId} role="alert" className="text-error text-meta">
                    {error}
                </span>
            )}
        </span>
    )
}
