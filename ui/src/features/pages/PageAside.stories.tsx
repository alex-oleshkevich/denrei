import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PageAside } from "./PageAside"
import { sampleAuthor, samplePageDetail } from "./pages-sample"

const meta = preview.meta({
    title: "Blocks/Pages/PageAside",
    component: PageAside,
    args: { page: samplePageDetail(), author: sampleAuthor, workspace: "acme" },
    decorators: [
        (Story) => (
            <div className="w-72 p-4">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Created")).toBeVisible()
        await expect(canvas.getByText("Edited")).toBeVisible()
        await expect(canvas.getByText("Ana Kim")).toBeVisible()
        await expect(canvas.queryByText("Epics")).toBeNull()
    },
})

export const WithEpics = meta.story({
    args: {
        page: samplePageDetail({
            epics: [
                { epic_id: "e1", project_id: "p1", home: "MOB", title: "Offline sync", hue: "indigo" },
                { epic_id: "e2", project_id: "p1", home: "MOB", title: "Store review", hue: "indigo" },
            ],
        }),
    },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("link", { name: "Offline sync" })).toHaveAttribute(
            "href",
            "/acme/projects/MOB/epics/e1",
        )
    },
})

export const AuthorLeft = meta.story({
    args: { author: undefined },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Someone")).toBeVisible()
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const WithLinkedFrom = meta.story({
    args: {
        linkedFrom: {
            pages: [{ page_id: "11111111-1111-4111-8111-111111111111", title: "Roadmap", icon: "🗺️", home: "wiki" }],
            issues: [{ issue_id: "i1", key: "MOB-1", title: "Checkout fails" }],
            epics: [{ epic_id: "e1", title: "Offline sync", home: "MOB" }],
        },
    },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Linked from")).toBeVisible()
        await expect(canvas.getByRole("link", { name: /Roadmap/ })).toHaveAttribute(
            "href",
            "/acme/pages/roadmap-11111111-1111-4111-8111-111111111111",
        )
        await expect(canvas.getByRole("link", { name: /MOB-1/ })).toHaveAttribute("href", "/acme/issue/MOB-1")
        await expect(canvas.getByRole("link", { name: "Offline sync" })).toHaveAttribute(
            "href",
            "/acme/projects/MOB/epics/e1",
        )
    },
})
