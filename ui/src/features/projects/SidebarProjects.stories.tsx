import { fn } from "storybook/test"
import { sampleProjects } from "@/test/sample-data"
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

export const Expanded = meta.story({
    args: { revealedProjectId: "01900000-0000-7000-8000-0000000000b2" },
})

export const ExpandsOnClick = meta.story({})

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
