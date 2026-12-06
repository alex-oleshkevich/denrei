import { expect } from "storybook/test"
import { sampleProjects } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { ProjectIssues } from "./ProjectIssues"

const meta = preview.meta({
    title: "Blocks/Issues/Project issues",
    component: ProjectIssues,
    args: { workspace: "acme", project: sampleProjects[1] },
    decorators: [
        (Story) => (
            <div className="@container/panel flex h-[640px] flex-col">
                <Story />
            </div>
        ),
    ],
})

export const Loaded = meta.story({
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("group", { name: "Issues" })).toBeVisible()
    },
})
