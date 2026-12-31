import { fn } from "storybook/test"
import { sampleProjects, tenProjects } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { SidebarProjects } from "./SidebarProjects"

const meta = preview.meta({
    component: SidebarProjects,
    title: "Blocks/Projects/Sidebar section",
    args: { workspace: "acme", projects: sampleProjects, onNewProject: fn() },
    decorators: [
        (Story) => (
            <div className="w-[212px] bg-frame p-2">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const TenProjects = meta.story({
    args: { projects: tenProjects },
})

export const Empty = meta.story({
    args: { projects: [] },
})

export const LongNames = meta.story({
    args: {
        projects: [
            {
                project_id: "p-long",
                key: "LONG",
                name: "An extremely long project name that cannot fit the sidebar",
                hue: "pink",
                close_on_merge: true,
                require_passed_criteria: true,
                wake_on_ci_errors: false,
                wake_on_reviews: false,
                repositories: [],
                version_scheme: "none",
                calver_format: "YYYYMMDD.PATCH",
            },
            ...sampleProjects,
        ],
    },
})
