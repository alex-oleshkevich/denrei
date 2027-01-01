import { BlockState } from "@denrei/kit/components/app/block-state"
import { EmptyState } from "@denrei/kit/components/app/chrome"
import { HueDot } from "@denrei/kit/components/app/pills"
import type { RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { SearchField } from "@denrei/kit/components/app/search-field"
import { SettingsBox, SettingsRow, SettingsToolbar } from "@denrei/kit/components/app/settings/layout"
import { Button } from "@denrei/kit/components/ui/button"
import { ListFilter } from "lucide-react"
import { type ComponentProps, useDeferredValue, useMemo, useState } from "react"
import { commandActions, usePageCommandContext } from "@/commands"
import type { WorkspaceLabel } from "@/features/issues"
import { type FocusedIdSetter, TrashEmpty, useRowFocus } from "@/features/trash"
import { withContextMenu } from "@/hoc/withContextMenu"
import { formatDate } from "@/lib/dates"

export type TrashedLabelsProps = {
    labels: readonly WorkspaceLabel[]
    isLoading?: boolean
    error?: string
    onRetry: () => void
    onRestore: (label: WorkspaceLabel) => void
}

export function TrashedLabels({ labels, isLoading, error, onRetry, onRestore }: TrashedLabelsProps) {
    const [query, setQuery] = useState("")
    const [focusedId, setFocusedId] = useState<string>()
    const needle = useDeferredValue(query.trim().toLowerCase())
    const shown = useMemo(() => labels.filter((label) => label.name.toLowerCase().includes(needle)), [labels, needle])
    const focused = shown.find((label) => label.label_id === focusedId)

    return (
        <BlockState
            error={error}
            errorTitle="Could not load the trash"
            onRetry={onRetry}
            isLoading={isLoading}
            loadingLabel="Loading the trash"
            empty={labels.length === 0 && <TrashEmpty />}
        >
            <SettingsToolbar
                search={
                    <SearchField
                        value={query}
                        onValueChange={setQuery}
                        label="Filter labels"
                        placeholder="Filter by name"
                    />
                }
            />
            {shown.length > 0 ? (
                <SettingsBox>
                    {shown.map((label) => (
                        <TrashedLabelRow
                            key={label.label_id}
                            label={label}
                            onRestore={onRestore}
                            setFocusedId={setFocusedId}
                        />
                    ))}
                </SettingsBox>
            ) : (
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
            {focused && <FocusedLabel label={focused} onRestore={onRestore} />}
        </BlockState>
    )
}

type RestoreProps = { label: WorkspaceLabel; onRestore: (label: WorkspaceLabel) => void }

const trashedContext = ({ label, onRestore }: RestoreProps) => ({
    label: { isTrashed: true, remove: () => undefined, restore: () => onRestore(label) },
})

const restoreActions = (props: RestoreProps): RowMenuAction[] =>
    commandActions(["label-restore"], trashedContext(props))

function FocusedLabel(props: RestoreProps) {
    usePageCommandContext(trashedContext(props))
    return null
}

type TrashedLabelRowProps = Omit<ComponentProps<"div">, "title"> & RestoreProps & { setFocusedId: FocusedIdSetter }

function TrashedLabelRowView({ label, onRestore, setFocusedId, ...props }: TrashedLabelRowProps) {
    const rowFocus = useRowFocus(label.label_id, setFocusedId)

    return (
        <SettingsRow
            {...props}
            {...rowFocus}
            icon={<HueDot hue={label.hue} />}
            title={<span className="block truncate">{label.name}</span>}
            description={label.deleted_at && `Deleted ${formatDate(label.deleted_at)}`}
            menu={
                <Button variant="ghost" size="sm" aria-label={`Restore ${label.name}`} onClick={() => onRestore(label)}>
                    Restore
                </Button>
            }
        />
    )
}

const TrashedLabelRow = withContextMenu(TrashedLabelRowView, restoreActions)
