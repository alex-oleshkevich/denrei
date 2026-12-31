import { EmptyState } from "@denrei/kit/components/app/chrome"
import { HueDot } from "@denrei/kit/components/app/pills"
import { RowMenu, type RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { SearchField } from "@denrei/kit/components/app/search-field"
import { SettingsBox, SettingsGroup, SettingsRow, SettingsToolbar } from "@denrei/kit/components/app/settings/layout"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { Button } from "@denrei/kit/components/ui/button"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { cn } from "@denrei/kit/lib/utils"
import { ArrowUpDown, ChevronRight, FolderPlus, ListFilter, Plus, Tag } from "lucide-react"
import { type ComponentProps, useDeferredValue, useMemo, useState } from "react"
import { commandActions, type FocusedIdSetter, useRowFocus } from "@/commands"
import type { WorkspaceLabel } from "@/features/issues"
import { withContextMenu } from "@/hoc/withContextMenu"
import { FocusedLabel } from "./FocusedLabel"

type Sort = "asc" | "desc"

const SORT_OPTIONS: { value: Sort; label: string }[] = [
    { value: "asc", label: "Name A–Z" },
    { value: "desc", label: "Name Z–A" },
]

export type LabelsSectionProps = {
    labels: readonly WorkspaceLabel[]
    onNew: () => void
    onNewGroup: () => void
    onEdit: (label: WorkspaceLabel) => void
    onMerge: (label: WorkspaceLabel) => void
    onArchive: (label_id: string) => void
    onUnarchive: (label_id: string) => void
    onDelete: (label: WorkspaceLabel) => void
}

type LabelActions = Omit<LabelsSectionProps, "labels" | "onNew" | "onNewGroup">

const matchesLabel = (q: string, label: WorkspaceLabel) =>
    !q || [label.name, label.group_name ?? "", label.description].some((text) => text.toLowerCase().includes(q))

export function LabelsSection({
    labels,
    onNew,
    onNewGroup,
    onEdit,
    onMerge,
    onArchive,
    onUnarchive,
    onDelete,
}: LabelsSectionProps) {
    const isMobile = useIsMobile()
    const [query, setQuery] = useState("")
    const [sort, setSort] = useState<Sort>("asc")
    const [isArchivedOpen, setArchivedOpen] = useState(false)
    const [focusedId, setFocusedId] = useState<string>()
    const deferredQuery = useDeferredValue(query.trim().toLowerCase())

    const actions = useMemo<LabelActions>(
        () => ({ onEdit, onMerge, onArchive, onUnarchive, onDelete }),
        [onEdit, onMerge, onArchive, onUnarchive, onDelete],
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
    const focused = labels.find((label) => label.label_id === focusedId)
    const showArchived = isArchivedOpen || deferredQuery !== ""

    const rows = (shown: readonly WorkspaceLabel[]) =>
        shown.map((label) => (
            <LabelRow key={label.label_id} label={label} actions={actions} setFocusedId={setFocusedId} />
        ))

    return (
        <div className="flex flex-col [&>section:first-of-type]:mt-0">
            <SettingsToolbar
                search={
                    <SearchField
                        value={query}
                        onValueChange={setQuery}
                        label="Filter labels"
                        placeholder="Filter by name"
                    />
                }
                tools={
                    <OptionSelect
                        label="Sort labels"
                        value={sort}
                        options={SORT_OPTIONS}
                        onChange={setSort}
                        icon={isMobile ? <ArrowUpDown /> : undefined}
                    />
                }
                actions={
                    <>
                        <Button variant="ghost" onClick={onNewGroup}>
                            <FolderPlus />
                            New group
                        </Button>
                        <Button onClick={onNew}>
                            <Plus />
                            New label
                        </Button>
                    </>
                }
            />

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
                            className="press-shrink flex items-center gap-1.5 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-focus max-md:min-h-touch"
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
            {focused && <FocusedLabel context={liveContext(focused, actions)} />}
        </div>
    )
}

const liveContext = (label: WorkspaceLabel, { onDelete }: LabelActions) => ({
    label: { isTrashed: false, remove: () => onDelete(label), restore: () => undefined },
})

function labelActions(label: WorkspaceLabel, actions: LabelActions): RowMenuAction[] {
    const remove = commandActions(["label-delete"], liveContext(label, actions))
    if (label.archived_at) {
        return [{ id: "unarchive", label: "Unarchive", onSelect: () => actions.onUnarchive(label.label_id) }, ...remove]
    }
    return [
        { id: "edit", label: "Edit…", movesFocus: true, onSelect: () => actions.onEdit(label) },
        { id: "merge", label: "Merge…", movesFocus: true, onSelect: () => actions.onMerge(label) },
        { type: "separator", id: "separator" },
        { id: "archive", label: "Archive", onSelect: () => actions.onArchive(label.label_id) },
        ...remove,
    ]
}

type LabelRowProps = Omit<ComponentProps<"div">, "title"> & {
    label: WorkspaceLabel
    actions: LabelActions
    setFocusedId: FocusedIdSetter
}

function LabelRowView({ label, actions, setFocusedId, ...props }: LabelRowProps) {
    const rowFocus = useRowFocus(label.label_id, setFocusedId)
    const handle = {
        edit() {
            actions.onEdit(label)
        },
    }

    return (
        <SettingsRow
            {...props}
            {...rowFocus}
            data-label-row
            icon={
                <span className={cn("inline-flex", label.archived_at && "grayscale")}>
                    <HueDot hue={label.hue} />
                </span>
            }
            title={
                <button
                    type="button"
                    disabled={Boolean(label.archived_at)}
                    onClick={handle.edit}
                    className={cn(
                        "press-row block max-w-full truncate rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-focus max-md:relative max-md:z-[1] max-md:-my-3 max-md:py-3",
                        label.archived_at && "text-fg-secondary",
                    )}
                >
                    {label.name}
                </button>
            }
            description={
                label.description && (
                    <span className="block truncate" title={label.description}>
                        {label.description}
                    </span>
                )
            }
            menu={<RowMenu label={`Actions for ${label.name}`} getActions={() => labelActions(label, actions)} />}
        />
    )
}

const LabelRow = withContextMenu(LabelRowView, ({ label, actions }) => labelActions(label, actions))
