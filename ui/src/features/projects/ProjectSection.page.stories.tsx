import type { RouterHistory } from "@tanstack/react-router"
import { HttpResponse, http } from "msw"
import { Route } from "@/routes/$workspace/projects.$key.$section"
import { sampleProjects, sampleUser, tenProjects } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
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
})

export const Mobile = meta.story({
    render: sectionAt("MOB", "issues"),
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

const longName = "An extremely long project name that cannot fit a phone header or the sidebar"

export const TenProjects = meta.story({
    render: sectionAt("MOB", "issues"),
    beforeEach: ({ msw }) => msw.use(http.get("/api/workspaces/acme/projects", () => HttpResponse.json(tenProjects))),
})

export const LongProjectName = meta.story({
    render: sectionAt("MOB", "issues"),
    globals: { viewport: { value: "mobile1", isRotated: false } },
    beforeEach: ({ msw }) =>
        msw.use(
            http.get("/api/workspaces/acme/projects", () =>
                HttpResponse.json(
                    sampleProjects.map((project) => ({ ...project, name: `${project.key} ${longName}` })),
                ),
            ),
        ),
})

export const UnknownKey = meta.story({
    render: sectionAt("NOPE", "issues"),
})

export const UnknownSection = meta.story({
    render: sectionAt("MOB", "roadmap"),
})

export const CreatingAProjectStaysOnThePage = meta.story({
    render: () => <AppAt to="/$workspace/" params={{ workspace: "acme" }} user={sampleUser} />,
    beforeEach({ msw }) {
        msw.use(
            http.post("/api/workspaces/acme/projects", () =>
                HttpResponse.json({ project_id: "p-new", key: "NEW", name: "Newbie", hue: "indigo" }),
            ),
        )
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

export const DeletedProjectIssuesLeaveToHome = meta.story({
    render: deletedAt("/$workspace/projects/$key/$section"),
})

export const DeletedProjectEpicsLeaveToHome = meta.story({
    render: deletedAt("/$workspace/projects/$key/epics/"),
})

export const DeletedProjectPagesLeaveToHome = meta.story({
    render: deletedAt("/$workspace/projects/$key/pages/"),
})

export const LowercaseKeyResolves = meta.story({
    render: sectionAt("mob", "issues"),
})

export const RenamedProjectKeyRedirects = meta.story({
    render: deletedAt("/$workspace/projects/$key/$section"),
})
