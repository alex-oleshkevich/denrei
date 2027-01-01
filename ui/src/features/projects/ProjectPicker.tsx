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
const NO_PROJECT_VALUE = "__no_project"

export type AllProjectsRow = { selected: boolean; onPick: () => void }

export type ProjectPickerProps = Omit<PickerBaseProps, "children"> & {
    /** The trigger. Left out for a picker that a command opens. */
    children?: PickerBaseProps["children"]
    projects: readonly ProjectData[]
    allProjects?: AllProjectsRow
    /** Offers a first row that picks no project, as the project id "". */
    noneLabel?: string
} & (
        | { multiple?: false; value: string; onChange: (projectId: string) => void }
        | { multiple: true; value: readonly string[]; onChange: (projectIds: string[]) => void }
    )

export const ProjectPicker = memo(function ProjectPicker({
    projects,
    allProjects,
    noneLabel,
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
            ...(hasAllProjectsRow ? [{ value: ALL_PROJECTS_VALUE, label: "All projects", hideOnSearch: true }] : []),
            ...(noneLabel ? [{ value: NO_PROJECT_VALUE, label: noneLabel, hideOnSearch: true }] : []),
            ...projects.map((project) => ({
                value: project.project_id,
                label: project.name,
                keywords: [project.key],
                icon: <InitialMark name={project.name} hue={project.hue} />,
            })),
        ],
        [projects, hasAllProjectsRow, noneLabel],
    )
    const isSelected = (option: string) => {
        const projectId = option === NO_PROJECT_VALUE ? "" : option
        return projectId === ALL_PROJECTS_VALUE
            ? Boolean(allProjects?.selected)
            : selection.multiple
              ? selection.value.includes(projectId)
              : projectId === selection.value
    }
    const onSelect = (option: string) => {
        const projectId = option === NO_PROJECT_VALUE ? "" : option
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
        <PickerPopover
            trigger={children}
            open={isOpen}
            onOpenChange={setOpen}
            align={align}
            side={side}
            title={selection.multiple ? "Projects" : "Project"}
        >
            <PickerList
                options={options}
                isSelected={isSelected}
                onSelect={onSelect}
                placeholder={selection.multiple ? "Choose projects…" : "Choose project…"}
            />
        </PickerPopover>
    )
})
