import { expect, fn, waitFor } from "storybook/test"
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
            await expect(await canvas.findByRole("button", { name })).toHaveAttribute("aria-expanded", "false")
        }
        await expect(canvas.queryAllByRole("link")).toHaveLength(0)
    },
})

export const Expanded = meta.story({
    args: { revealedProjectId: "01900000-0000-7000-8000-0000000000b2" },
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("button", { name: "Mobile app" })).toHaveAttribute("aria-expanded", "true")
        const links = await canvas.findAllByRole("link")
        await expect(links.map((link) => link.textContent)).toEqual([
            "Issues",
            "Epics",
            "Pages",
            "Sessions",
            "Settings",
        ])
    },
})

export const ExpandsOnClick = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(await canvas.findByRole("button", { name: "Payments" }))
        await waitFor(() => expect(canvas.getByRole("link", { name: "Pages" })).toBeVisible())
        await userEvent.click(canvas.getByRole("button", { name: "Payments" }))
        await expect(canvas.queryAllByRole("link")).toHaveLength(0)
    },
})

export const Empty = meta.story({
    args: { projects: [] },
    play: async ({ args, canvas, userEvent }) => {
        await expect(canvas.getAllByRole("button")).toHaveLength(1)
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
