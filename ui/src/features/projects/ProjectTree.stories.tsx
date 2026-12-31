import preview from "../../../.storybook/preview"
import { ProjectTree } from "./ProjectTree"
import type { ProjectData } from "./projects-data"

const project: ProjectData = {
    project_id: "p-mobile",
    key: "MOB",
    name: "Mobile app",
    hue: "purple",
    close_on_merge: true,
    require_passed_criteria: true,
    wake_on_ci_errors: false,
    wake_on_reviews: false,
    repositories: [],
    version_scheme: "none",
    calver_format: "YYYYMMDD.PATCH",
}

const meta = preview.meta({
    component: ProjectTree,
    title: "Blocks/Projects/Project tree",
    args: { workspace: "acme", project },
    decorators: [
        (Story) => (
            <div className="w-[212px] bg-frame p-2">
                <Story />
            </div>
        ),
    ],
})

export const Collapsed = meta.story({})

export const Expanded = meta.story({
    args: { revealed: true },
})

export const LongName = meta.story({
    args: {
        revealed: true,
        project: { ...project, name: "An extremely long project name that cannot fit the sidebar" },
    },
})
