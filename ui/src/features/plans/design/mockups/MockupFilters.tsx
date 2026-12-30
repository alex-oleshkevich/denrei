import { OptionRow, OptionsPopover } from "@denrei/kit/components/app/options-popover"
import { OptionSelect, type SelectOption } from "@denrei/kit/components/app/settings/select"
import { ListFilter } from "lucide-react"
import { memo, useMemo } from "react"
import type { ProjectData } from "@/features/projects"
import { DEVICE_SIZE, type Device } from "../design-types"
import { DEVICES, hasMockupFilters, type MockupApproval, type MockupsSearch, NO_PROJECT } from "./mockups-search"

const ALL = "all"

const DEVICE_OPTIONS: readonly SelectOption<Device | typeof ALL>[] = [
    { value: ALL, label: "All" },
    ...DEVICES.map((value) => ({ value, label: DEVICE_SIZE[value].label })),
]
const APPROVAL_OPTIONS: readonly SelectOption<MockupApproval | typeof ALL>[] = [
    { value: ALL, label: "All" },
    { value: "approved", label: "Approved" },
    { value: "changed", label: "Changed since approval" },
    { value: "open", label: "Not approved" },
]

export type MockupFiltersProps = {
    search: MockupsSearch
    onSearchChange: (next: MockupsSearch) => void
    projects: readonly Pick<ProjectData, "project_id" | "name">[]
}

export const MockupFilters = memo(function MockupFilters({ search, onSearchChange, projects }: MockupFiltersProps) {
    const projectOptions = useMemo(
        () => [
            { value: ALL, label: "All" },
            { value: NO_PROJECT, label: "No project" },
            ...projects.map(({ project_id, name }) => ({ value: project_id, label: name })),
        ],
        [projects],
    )
    const chosen = <Value extends string>(value: Value | typeof ALL) => (value === ALL ? undefined : value)

    return (
        <OptionsPopover
            label="Filters"
            icon={<ListFilter className={hasMockupFilters(search) ? "text-brand" : undefined} />}
        >
            <OptionRow label="Project">
                <OptionSelect
                    label="Project"
                    value={search.project ?? ALL}
                    options={projectOptions}
                    onChange={(project) => onSearchChange({ ...search, project: chosen(project) })}
                />
            </OptionRow>
            <OptionRow label="Device">
                <OptionSelect
                    label="Device"
                    value={search.device ?? ALL}
                    options={DEVICE_OPTIONS}
                    onChange={(device) => onSearchChange({ ...search, device: chosen(device) })}
                />
            </OptionRow>
            <OptionRow label="Approval">
                <OptionSelect
                    label="Approval"
                    value={search.approval ?? ALL}
                    options={APPROVAL_OPTIONS}
                    onChange={(approval) => onSearchChange({ ...search, approval: chosen(approval) })}
                />
            </OptionRow>
        </OptionsPopover>
    )
})
