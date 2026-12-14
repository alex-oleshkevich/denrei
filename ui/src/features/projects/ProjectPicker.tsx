import { InitialMark } from "@denrei/kit/components/app/initial-mark"
import {
    type PickerBaseProps,
    PickerList,
    type PickerOption,
    PickerPopover,
    usePickerOpen,
} from "@denrei/kit/components/app/pickers"
import { memo, useMemo } from "react"
import type { ProjectData } from "./projects-data"

const ALL_PROJECTS_VALUE = "__all_projects"

export type AllProjectsRow = { selected: boolean; onPick: () => void }

export type ProjectPickerProps = PickerBaseProps & {
    projects: readonly ProjectData[]
    allProjects?: AllProjectsRow
} & (
        | { multiple?: false; value: string; onChange: (projectId: string) => void }
        | { multiple: true; value: readonly string[]; onChange: (projectIds: string[]) => void }
    )

export const ProjectPicker = memo(function ProjectPicker({
    projects,
    allProjects,
    children,
    open,
    onOpenChange,
    align,
    side,
    ...selection
}: ProjectPickerProps) {
    const [isOpen, setOpen] = usePickerOpen(open, onOpenChange)
    const hasAllProjectsRow = allProjects !== undefined
    const options = useMemo<PickerOption[]>(
        () => [
            ...(hasAllProjectsRow
                ? [{ value: ALL_PROJECTS_VALUE, label: "All projects, including new ones", hideOnSearch: true }]
                : []),
            ...projects.map((project) => ({
                value: project.project_id,
                label: project.name,
                keywords: [project.key],
                icon: <InitialMark name={project.name} hue={project.hue} />,
            })),
        ],
        [projects, hasAllProjectsRow],
    )
    const isSelected = (projectId: string) =>
        projectId === ALL_PROJECTS_VALUE
            ? Boolean(allProjects?.selected)
            : selection.multiple
              ? selection.value.includes(projectId)
              : projectId === selection.value
    const onSelect = (projectId: string) => {
        if (projectId === ALL_PROJECTS_VALUE) {
            allProjects?.onPick()
            setOpen(false)
            return
        }
        if (selection.multiple) {
            const { value, onChange } = selection
            onChange(value.includes(projectId) ? value.filter((id) => id !== projectId) : [...value, projectId])
            return
        }
        setOpen(false)
        if (projectId !== selection.value) selection.onChange(projectId)
    }
    return (
        <PickerPopover trigger={children} open={isOpen} onOpenChange={setOpen} align={align} side={side}>
            <PickerList
                options={options}
                isSelected={isSelected}
                onSelect={onSelect}
                placeholder={selection.multiple ? "Choose projects…" : "Move to project…"}
            />
        </PickerPopover>
    )
})
