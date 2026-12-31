import { PickerList, PickerPopover } from "@denrei/kit/components/app/pickers"
import { epicOptions, useEpicsOfProjects } from "@/features/issues"
import { useWorkspaceProjects } from "@/features/projects"

export type ExistingEpicPickerProps = {
    workspace: string
    open: boolean
    onOpenChange: (isOpen: boolean) => void
    /** Nothing offers the epics of every project. */
    projectId: string | undefined
    usedIds: ReadonlySet<string>
    onPick: (epic_id: string) => void
}

export function ExistingEpicPicker({ open, onOpenChange, ...props }: ExistingEpicPickerProps) {
    return (
        <PickerPopover open={open} onOpenChange={onOpenChange} title="Existing epic">
            <EpicList {...props} />
        </PickerPopover>
    )
}

function EpicList({ workspace, projectId, usedIds, onPick }: Omit<ExistingEpicPickerProps, "open" | "onOpenChange">) {
    const { projects, isLoading, error } = useWorkspaceProjects(workspace)
    const everyProject = isLoading ? undefined : projects.map(({ project_id }) => project_id)
    const { epics, isError } = useEpicsOfProjects(workspace, projectId ? [projectId] : everyProject)
    const free = epics?.filter(({ epic_id }) => !usedIds.has(epic_id)) ?? []
    const options = projectId
        ? epicOptions(free)
        : projects.flatMap(({ project_id, name }) =>
              epicOptions(free.filter((epic) => epic.project_id === project_id)).map((option) => ({
                  ...option,
                  group: name,
              })),
          )
    const emptyText =
        isError || (!projectId && error)
            ? "Could not load epics. Try again."
            : !epics
              ? "Loading epics…"
              : options.length === 0
                ? "No epics to use"
                : "No epics match"

    return (
        <PickerList
            options={options}
            isSelected={() => false}
            onSelect={onPick}
            placeholder="Find an epic…"
            emptyText={emptyText}
        />
    )
}
