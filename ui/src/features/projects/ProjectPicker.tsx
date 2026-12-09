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

export type ProjectPickerProps = PickerBaseProps & { projects: readonly ProjectData[] } & (
        | { multiple?: false; value: string; onChange: (projectId: string) => void }
        | { multiple: true; value: readonly string[]; onChange: (projectIds: string[]) => void }
    )

export const ProjectPicker = memo(function ProjectPicker({
    projects,
    children,
    open,
    onOpenChange,
    align,
    side,
    ...selection
}: ProjectPickerProps) {
    const [isOpen, setOpen] = usePickerOpen(open, onOpenChange)
    const options = useMemo<PickerOption[]>(
        () =>
            projects.map((project) => ({
                value: project.project_id,
                label: project.name,
                keywords: [project.key],
                icon: <InitialMark name={project.name} hue={project.hue} />,
            })),
        [projects],
    )
    const isSelected = (projectId: string) =>
        selection.multiple ? selection.value.includes(projectId) : projectId === selection.value
    const onSelect = (projectId: string) => {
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
