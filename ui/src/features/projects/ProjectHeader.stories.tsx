import { Button } from "@denrei/kit/components/ui/button"
import { Plus } from "lucide-react"
import { delay, HttpResponse, http } from "msw"
import { expect } from "storybook/test"
import { PanelFrame } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { ProjectHeader } from "./ProjectHeader"

const newAction = (
    <Button variant="ghost" size="sm">
        <Plus />
        New issue
    </Button>
)

const meta = preview.meta({
    component: ProjectHeader,
    title: "Blocks/Projects/ProjectHeader",
    args: { workspace: "acme", projectKey: "MOB", crumbs: [{ label: "Issues" }], actions: newAction },
    parameters: { bare: true },
    decorators: [
        (Story) => (
            <PanelFrame>
                <Story />
            </PanelFrame>
        ),
    ],
})

export const Project = meta.story({
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("link", { name: "Mobile app" })).toHaveAttribute(
            "href",
            "/acme/projects/MOB/issues",
        )
        await expect(canvas.getByRole("navigation", { name: "Breadcrumb" })).toBeVisible()
        await expect(canvas.getByRole("button", { name: "New issue" })).toBeVisible()
    },
})

export const ProjectLoading = meta.story({
    args: { workspace: "loading" },
    beforeEach: ({ msw }) => msw.use(http.get("/api/workspaces/loading/projects", () => delay("infinite"))),
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("link", { name: "MOB" })).toBeVisible()
    },
})

export const Wiki = meta.story({
    args: { projectKey: undefined, crumbs: [{ label: "Pages" }] },
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("link", { name: "Wiki" })).toHaveAttribute("href", "/acme/wiki")
    },
})

export const UnknownProject = meta.story({
    args: { projectKey: "NOPE", crumbs: [] },
    play: async ({ canvas }) => {
        await canvas.findByRole("banner")
        await expect(canvas.queryByText("NOPE")).toBeNull()
    },
})

export const LongName = meta.story({
    args: { workspace: "long", crumbs: [{ label: "A very long section title that cannot fit the header" }] },
    beforeEach: ({ msw }) =>
        msw.use(
            http.get("/api/workspaces/long/projects", () =>
                HttpResponse.json([
                    {
                        project_id: "p-long",
                        key: "MOB",
                        name: "An extremely long project name that cannot fit the header",
                        hue: "purple",
                    },
                ]),
            ),
        ),
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
