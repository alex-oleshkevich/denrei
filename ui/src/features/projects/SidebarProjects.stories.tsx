import { expect, fn } from "storybook/test"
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

export const Default = meta.story({
    play: async ({ canvas }) => {
        for (const name of ["API", "Mobile app", "Payments"]) {
            await expect(await canvas.findByRole("link", { name })).toBeVisible()
        }
    },
})

export const Empty = meta.story({
    args: { projects: [] },
    play: async ({ args, canvas, userEvent }) => {
        await expect(canvas.queryAllByRole("link")).toHaveLength(0)
        await userEvent.click(await canvas.findByRole("button", { name: "New project" }))
        await expect(args.onNewProject).toHaveBeenCalled()
    },
})

export const LongNames = meta.story({
    args: {
        projects: [
            {
                project_id: "p-long",
                key: "LONG",
                name: "An extremely long project name that cannot fit the sidebar",
                hue: "pink",
            },
            ...sampleProjects,
        ],
    },
})
