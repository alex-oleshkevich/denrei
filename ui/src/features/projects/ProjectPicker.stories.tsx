import { Chip } from "@denrei/kit/components/app/pills"
import { fn } from "storybook/test"
import { sampleProjects } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { ProjectPicker } from "./ProjectPicker"

const meta = preview.meta({
    title: "Blocks/Projects/Project picker",
    component: ProjectPicker,
    args: {
        projects: sampleProjects,
        value: sampleProjects[1]?.project_id ?? "",
        onChange: fn(),
        children: <Chip label="Mobile app" />,
    },
})

export const Closed = meta.story({})

export const Open = meta.story({
    args: { open: true },
})

export const ChoosesSeveralProjects = meta.story({
    args: { multiple: true, value: [sampleProjects[0]?.project_id ?? ""], onChange: fn() },
})

export const DropsAChosenProject = meta.story({
    args: { multiple: true, value: sampleProjects.map((project) => project.project_id), onChange: fn() },
})

export const PicksAProject = meta.story({})
