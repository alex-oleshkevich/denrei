import { expect, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ProjectTree } from "./ProjectTree"
import type { ProjectData } from "./projects-data"

const project: ProjectData = { project_id: "p-mobile", key: "MOB", name: "Mobile app", hue: "purple" }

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

export const Collapsed = meta.story({
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("button", { name: "Mobile app" })).toHaveAttribute(
            "aria-expanded",
            "false",
        )
    },
})

export const Expanded = meta.story({
    args: { revealed: true },
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByRole("link", { name: "Settings" })).toBeVisible())
    },
})

export const LongName = meta.story({
    args: {
        revealed: true,
        project: { ...project, name: "An extremely long project name that cannot fit the sidebar" },
    },
})
