import { HttpResponse, http } from "msw"
import { expect, within } from "storybook/test"
import { Route } from "@/routes/$workspace/projects.$key.$section"
import { sampleProjects, sampleUser } from "@/test/sample-data"
import { AppAt, screen, settled } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const overview = {
    page_id: "01900000-0000-7000-8000-000000000001",
    project_id: sampleProjects[1]?.project_id ?? null,
    home: "MOB",
    is_index: true,
    title: "Overview",
    icon: null,
    version: 1,
    author_id: sampleUser.user_id,
    created_at: "2026-12-01T09:00:00Z",
    updated_at: "2026-12-01T09:00:00Z",
    deleted_at: null,
    body: "",
    discardable: false,
    epics: [],
}

const sectionAt = (key: string, section: string) => () => (
    <AppAt to={Route.to} params={{ workspace: "acme", key, section }} user={sampleUser} />
)

const meta = preview.meta({
    title: "Pages/Projects/Project section",
    parameters: screen,
})

export const Default = meta.story({
    render: sectionAt("MOB", "pages"),
    beforeEach: ({ msw }) => msw.use(http.get("/api/workspaces/acme/pages/index", () => HttpResponse.json(overview))),
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("link", { name: "All pages" })).toBeVisible()
        await expect(await context.canvas.findByRole("textbox", { name: "Page title" })).toBeVisible()
        await expect(context.canvas.getByRole("button", { name: "Mobile app" })).toHaveAttribute(
            "aria-expanded",
            "true",
        )
        await expect(context.canvas.getByRole("link", { name: "Pages" })).toHaveAttribute("data-status", "active")
    },
})

export const Mobile = meta.story({
    render: sectionAt("MOB", "issues"),
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const UnknownKey = meta.story({
    render: sectionAt("NOPE", "issues"),
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("Page not found")).toBeVisible()
    },
})

export const UnknownSection = meta.story({
    render: sectionAt("MOB", "roadmap"),
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("Page not found")).toBeVisible()
    },
})

export const CreatingAProjectStaysOnThePage = meta.story({
    render: () => <AppAt to="/$workspace/inbox" params={{ workspace: "acme" }} user={sampleUser} />,
    beforeEach({ msw }) {
        msw.use(
            http.post("/api/workspaces/acme/projects", () =>
                HttpResponse.json({ project_id: "p-new", key: "NEW", name: "Newbie", hue: "indigo" }),
            ),
        )
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await userEvent.click(await canvas.findByRole("button", { name: "New project" }))
        await userEvent.type(await within(document.body).findByLabelText("Name"), "Newbie")
        await userEvent.click(within(document.body).getByRole("button", { name: "Create project" }))

        await expect(await canvas.findByRole("button", { name: "Newbie" })).toHaveAttribute("aria-expanded", "true")
        await expect(canvas.getByRole("link", { name: "Issues" })).toBeVisible()
        await expect(canvas.getByText("Notifications that need your attention will show up here.")).toBeVisible()
        await expect(canvas.getByRole("link", { name: "Inbox" })).toHaveAttribute("data-status", "active")
        await expect(canvas.queryByRole("link", { name: "Back to app" })).toBeNull()
    },
})
