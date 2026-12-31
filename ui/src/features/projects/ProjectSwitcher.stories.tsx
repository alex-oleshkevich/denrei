import { TitleHeader } from "@denrei/kit/components/app/chrome"
import { sampleProjects } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { ProjectSwitcher, type ProjectSwitcherProps } from "./ProjectSwitcher"

const mobile = { viewport: { value: "mobile1", isRotated: false } }
const longProjects = sampleProjects.map((project) => ({
    ...project,
    name: `${project.name} with an extremely long name that cannot fit a phone header`,
}))

const meta = preview.meta({
    component: ProjectSwitcher,
    title: "Blocks/Projects/Project switcher",
    args: { workspace: "acme", project: sampleProjects[1], projects: sampleProjects, sectionId: "issues" },
    parameters: { bare: true },
    globals: mobile,
    render: (args: ProjectSwitcherProps) => <TitleHeader title={<ProjectSwitcher {...args} />} />,
})

export const Closed = meta.story()

export const Open = meta.story({ args: { defaultOpen: true } })

export const LongNames = meta.story({ args: { project: longProjects[1], projects: longProjects } })

export const LongNamesOpen = meta.story({ args: { ...LongNames.input.args, defaultOpen: true } })

export const Dark = meta.story({ args: { defaultOpen: true }, globals: { ...mobile, theme: "dark" } })
