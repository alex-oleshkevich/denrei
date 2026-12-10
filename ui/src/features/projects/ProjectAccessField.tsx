import { OptionSelect, selectTriggerClass } from "@denrei/kit/components/app/settings/select"
import { FieldError } from "@denrei/kit/components/ui/field"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { cn } from "@denrei/kit/lib/utils"
import { ChevronDown } from "lucide-react"
import { ProjectPicker } from "./ProjectPicker"
import type { ProjectData } from "./projects-data"

type AccessKind = "all" | "chosen"

const ACCESS_OPTIONS: { value: AccessKind; label: string; description?: string }[] = [
    { value: "all", label: "All projects", description: "Includes projects created later." },
    { value: "chosen", label: "Chosen projects" },
]

export type ProjectAccess = readonly string[] | null

export type ProjectAccessFieldProps = {
    projects: readonly ProjectData[]
    value: ProjectAccess
    onChange: (value: ProjectAccess) => void
    isLoading?: boolean
    error?: string
}

export function ProjectAccessField({ projects, value, onChange, isLoading = false, error }: ProjectAccessFieldProps) {
    if (isLoading) return <Skeleton className="h-8 w-full" />

    const chosenNames = projects
        .filter((project) => value?.includes(project.project_id))
        .map((project) => project.name)
        .join(", ")

    return (
        <div className="flex flex-col gap-1.5">
            <OptionSelect
                label="Projects"
                value={value === null ? "all" : "chosen"}
                options={ACCESS_OPTIONS}
                onChange={(kind) => onChange(kind === "all" ? null : [])}
                className="w-full"
            />
            {value !== null && (
                <ProjectPicker multiple projects={projects} value={value} onChange={onChange}>
                    <button type="button" className={cn(selectTriggerClass, "w-full")}>
                        <span className="sr-only">Chosen projects: </span>
                        <span title={chosenNames} className="truncate">
                            {chosenNames || "Choose projects"}
                        </span>
                        <ChevronDown aria-hidden className="ml-auto size-3 shrink-0 text-fg-tertiary" />
                    </button>
                </ProjectPicker>
            )}
            {value?.length === 0 && <p className="text-fg-tertiary text-meta">Choose at least one project.</p>}
            {error && <FieldError>{error}</FieldError>}
        </div>
    )
}
