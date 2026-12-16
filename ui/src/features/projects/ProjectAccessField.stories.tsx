import { useState } from "react"
import { fn } from "storybook/test"
import { sampleProjects } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { type ProjectAccess, ProjectAccessField, type ProjectAccessFieldProps } from "./ProjectAccessField"

const longProjects = sampleProjects.map((project) => ({
    ...project,
    name: `${project.name} with an unusually long project name that must truncate`,
}))

function ProjectAccessDemo({ value: initial, onChange, ...props }: ProjectAccessFieldProps) {
    const [value, setValue] = useState<ProjectAccess>(initial)
    return (
        <div className="w-80">
            <ProjectAccessField
                {...props}
                value={value}
                onChange={(next) => {
                    setValue(next)
                    onChange(next)
                }}
            />
        </div>
    )
}

const meta = preview.meta({
    title: "Blocks/Projects/Project access field",
    component: ProjectAccessDemo,
    parameters: { layout: "padded" },
    args: { projects: sampleProjects, value: null, onChange: fn() },
})

export const AllProjects = meta.story({})

export const ChosenProjects = meta.story({
    args: { value: [sampleProjects[0]?.project_id ?? "", sampleProjects[2]?.project_id ?? ""] },
})

export const NoneChosen = meta.story({
    args: { value: [] },
})

export const PicksProjects = meta.story({})

export const AllProjectsRowResets = meta.story({
    args: { value: [sampleProjects[0]?.project_id ?? ""] },
})

export const LongNames = meta.story({
    args: { projects: longProjects, value: longProjects.map((project) => project.project_id) },
})

export const Loading = meta.story({
    args: { isLoading: true },
})

export const LoadFailed = meta.story({
    args: { projects: [], value: [], error: "Could not load projects. Try again." },
})
