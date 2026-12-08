import { expect, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ProjectNavLink } from "./ProjectNavLink"
import type { ProjectData } from "./projects-data"

const project: ProjectData = { project_id: "p-mobile", key: "MOB", name: "Mobile app", hue: "purple" }

const meta = preview.meta({
    component: ProjectNavLink,
    title: "Blocks/Projects/Nav link",
    args: { workspace: "acme", project },
    decorators: [
        (Story) => (
            <div className="w-[212px] bg-frame p-2">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByRole("link", { name: "Mobile app" })).toBeVisible())
    },
})

export const LongName = meta.story({
    args: { project: { ...project, name: "An extremely long project name that cannot fit the sidebar" } },
})
