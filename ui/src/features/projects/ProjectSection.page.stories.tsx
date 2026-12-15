import type { RouterHistory } from "@tanstack/react-router"
import { HttpResponse, http } from "msw"
import { expect, waitFor, within } from "storybook/test"
import { queryClient } from "@/lib/query-client"
import { Route } from "@/routes/$workspace/projects.$key.$section"
import { sampleProjects, sampleUser } from "@/test/sample-data"
import { AppAt, screen, settled } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const history: { current?: RouterHistory } = {}
const deletion = { isDeleted: false, renamedKey: undefined as string | undefined }

const sectionAt = (key: string, section: string) => () => (
    <AppAt to={Route.to} params={{ workspace: "acme", key, section }} user={sampleUser} />
)

const meta = preview.meta({
    title: "Pages/Projects/Project section",
    parameters: screen,
    beforeEach: ({ msw }) => {
        deletion.isDeleted = false
        deletion.renamedKey = undefined
        msw.use(
            http.get("/api/workspaces/acme/projects", () =>
                HttpResponse.json(
                    deletion.isDeleted
                        ? sampleProjects.filter((project) => project.key !== "MOB")
                        : sampleProjects.map((project) =>
                              project.key === "MOB" && deletion.renamedKey
                                  ? { ...project, key: deletion.renamedKey }
                                  : project,
                          ),
                ),
            ),
        )
    },
})

export const Default = meta.story({
    render: sectionAt("MOB", "pages"),
    beforeEach: ({ msw }) => msw.use(http.get("/api/workspaces/acme/pages", () => HttpResponse.json([]))),
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("button", { name: "New page" })).toBeVisible()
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

const deletedAt = (to: string) => () => (
    <AppAt
        to={to}
        params={{ workspace: "acme", key: "MOB", section: "issues" }}
        historyRef={history}
        user={sampleUser}
    />
)
const leavesToHome = async (context: Parameters<typeof settled>[0] & { canvas: ReturnType<typeof within> }) => {
    await settled(context)
    await expect(await context.canvas.findByRole("button", { name: "Mobile app" })).toBeVisible()
    deletion.isDeleted = true
    await queryClient.invalidateQueries({ queryKey: ["workspaces", "acme"] })
    await waitFor(() => expect(history.current?.location.pathname).toBe("/acme"))
    await expect(await context.canvas.findByText("Home has no content yet")).toBeVisible()
}

export const DeletedProjectIssuesLeaveToHome = meta.story({
    render: deletedAt("/$workspace/projects/$key/$section"),
    play: leavesToHome,
})

export const DeletedProjectEpicsLeaveToHome = meta.story({
    render: deletedAt("/$workspace/projects/$key/epics/"),
    play: leavesToHome,
})

export const DeletedProjectPagesLeaveToHome = meta.story({
    render: deletedAt("/$workspace/projects/$key/pages/"),
    play: leavesToHome,
})

export const LowercaseKeyResolves = meta.story({
    render: sectionAt("mob", "issues"),
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("button", { name: "Mobile app" })).toBeVisible()
        await expect(context.canvas.queryByText("Page not found")).toBeNull()
    },
})

export const RenamedProjectKeyRedirects = meta.story({
    render: deletedAt("/$workspace/projects/$key/$section"),
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("button", { name: "Mobile app" })).toBeVisible()
        deletion.renamedKey = "MOBX"
        await queryClient.invalidateQueries({ queryKey: ["workspaces", "acme"] })
        await waitFor(() => expect(history.current?.location.pathname).toBe("/acme/projects/MOBX/issues"))
        await expect(context.canvas.queryByText("Page not found")).toBeNull()
    },
})
