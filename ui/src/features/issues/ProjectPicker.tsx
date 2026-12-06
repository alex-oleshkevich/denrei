import { InitialMark } from "@denrei/kit/components/app/initial-mark"
import {
    type PickerBaseProps,
    PickerList,
    type PickerOption,
    PickerPopover,
    usePickerOpen,
} from "@denrei/kit/components/app/pickers"
import { memo, useMemo } from "react"
import type { ProjectData } from "@/features/projects"

export type ProjectPickerProps = PickerBaseProps & {
    projects: readonly ProjectData[]
    value: string
    onChange: (projectId: string) => void
}

export const ProjectPicker = memo(function ProjectPicker({
    projects,
    value,
    onChange,
    children,
    open,
    onOpenChange,
    align,
    side,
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
    return (
        <PickerPopover trigger={children} open={isOpen} onOpenChange={setOpen} align={align} side={side}>
            <PickerList
                options={options}
                isSelected={(projectId) => projectId === value}
                onSelect={(projectId) => {
                    setOpen(false)
                    if (projectId !== value) onChange(projectId)
                }}
                placeholder="Move to project…"
            />
        </PickerPopover>
    )
})
