import preview from "../../../.storybook/preview"
import { ProjectTabs } from "./ProjectTabs"

const meta = preview.meta({
    component: ProjectTabs,
    title: "Blocks/Projects/Project tabs",
    args: { workspace: "acme", projectKey: "MOB", sectionId: "issues" },
    parameters: { bare: true },
})

export const Default = meta.story({})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Narrow = meta.story({
    decorators: [
        (Story) => (
            <div className="w-[480px]">
                <Story />
            </div>
        ),
    ],
})
