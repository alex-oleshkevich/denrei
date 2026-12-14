import { useState } from "react"
import { expect, fn, screen } from "storybook/test"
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

export const AllProjects = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Projects: All projects" })).toBeVisible()
        await expect(canvas.queryByText("Choose at least one project.")).toBeNull()
    },
})

export const ChosenProjects = meta.story({
    args: { value: [sampleProjects[0]?.project_id ?? "", sampleProjects[2]?.project_id ?? ""] },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("API, Payments")).toBeVisible()
    },
})

export const NoneChosen = meta.story({
    args: { value: [] },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Choose at least one project.")).toBeVisible()
    },
})

export const PicksProjects = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Projects: All projects" }))
        await userEvent.click(await screen.findByRole("option", { name: "Payments" }))
        await expect(args.onChange).toHaveBeenCalledWith([sampleProjects[2]?.project_id])
    },
})

export const AllProjectsRowResets = meta.story({
    args: { value: [sampleProjects[0]?.project_id ?? ""] },
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: /^Projects: / }))
        await userEvent.click(await screen.findByRole("option", { name: "All projects, including new ones" }))
        await expect(args.onChange).toHaveBeenCalledWith(null)
        await expect(canvas.getByText("All projects")).toBeVisible()
    },
})

export const LongNames = meta.story({
    args: { projects: longProjects, value: longProjects.map((project) => project.project_id) },
    play: async ({ canvas }) => {
        const names = longProjects.map((project) => project.name).join(", ")
        await expect(canvas.getByText(names)).toHaveAttribute("title", names)
    },
})

export const Loading = meta.story({
    args: { isLoading: true },
})

export const LoadFailed = meta.story({
    args: { projects: [], value: [], error: "Could not load projects. Try again." },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Could not load projects. Try again.")).toBeVisible()
    },
})
