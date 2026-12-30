import { delay, HttpResponse, http } from "msw"
import { Route } from "@/routes/$workspace/settings/projects.$key"
import { sampleProjects, sampleUser, sampleWorkspaces } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const projectAt = (key: string, slug = "acme", role = "owner") => {
    const user = {
        ...sampleUser,
        workspaces: sampleWorkspaces.slice(0, 1).map((workspace) => ({ ...workspace, slug, role })),
    }
    return () => <AppAt to={Route.to} params={{ workspace: slug, key }} user={user} />
}

const meta = preview.meta({
    title: "Pages/Projects/Project settings",
    parameters: screen,
})

export const Default = meta.story({
    render: projectAt("MOB"),
})

export const Repositories = meta.story({
    render: projectAt("MOB", "linked"),
    beforeEach({ msw }) {
        const repositories = [{ repository_id: "1", path: "acme/mobile" }]
        msw.use(
            http.get("/api/workspaces/linked/projects", () =>
                HttpResponse.json(
                    sampleProjects.map((project) => ({ ...project, repositories, wake_on_reviews: true })),
                ),
            ),
            http.get("/api/workspaces/linked/github", () =>
                HttpResponse.json({
                    is_configured: true,
                    data: [{ code_host_id: "h", account_name: "acme", state: "active" }],
                }),
            ),
            http.get("/api/workspaces/linked/projects/:project_id/repositories/available", () =>
                HttpResponse.json([{ code_host_id: "h", host_repository_id: 3, path: "acme/web" }]),
            ),
        )
    },
})

export const CloseOnMergeOff = meta.story({
    render: projectAt("MOB", "keeps-open"),
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/keeps-open/projects", () =>
                HttpResponse.json(sampleProjects.map((project) => ({ ...project, close_on_merge: false }))),
            ),
        )
    },
})

export const RequirePassedCriteriaOff = meta.story({
    render: projectAt("MOB", "unchecked"),
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/unchecked/projects", () =>
                HttpResponse.json(sampleProjects.map((project) => ({ ...project, require_passed_criteria: false }))),
            ),
        )
    },
})

export const FixCiErrorsOn = meta.story({
    render: projectAt("MOB", "fixes-ci"),
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/fixes-ci/projects", () =>
                HttpResponse.json(sampleProjects.map((project) => ({ ...project, wake_on_ci_errors: true }))),
            ),
        )
    },
})

export const CalVer = meta.story({
    render: projectAt("MOB", "calver"),
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/calver/projects", () =>
                HttpResponse.json(sampleProjects.map((project) => ({ ...project, version_scheme: "calver" }))),
            ),
        )
    },
})

export const Loading = meta.story({
    render: projectAt("MOB", "loading"),
    beforeEach({ msw }) {
        msw.use(http.get("/api/workspaces/loading/projects", () => delay("infinite")))
    },
})

export const LoadError = meta.story({
    render: projectAt("MOB", "failing"),
    beforeEach({ msw }) {
        msw.use(http.get("/api/workspaces/failing/projects", () => HttpResponse.json({}, { status: 500 })))
    },
})

export const NotFound = meta.story({
    render: projectAt("NOPE"),
})

export const ChangingTheKeyFollowsToTheNewKey = meta.story({
    render: projectAt("MOB"),
    beforeEach({ msw }) {
        msw.use(
            http.patch("/api/workspaces/acme/projects/:project_id", () =>
                HttpResponse.json({
                    project_id: "01900000-0000-7000-8000-0000000000b2",
                    key: "MOBA",
                    name: "Mobile",
                    hue: "purple",
                }),
            ),
        )
    },
})

export const SwitchingProjectsDropsUnsavedEdits = meta.story({
    render: projectAt("MOB"),
})

export const DeletingTheProjectGoesHome = meta.story({
    render: projectAt("MOB"),
    beforeEach({ msw }) {
        msw.use(http.delete("/api/workspaces/acme/projects/:project_id", () => new HttpResponse(null, { status: 204 })))
    },
})

export const DeleteFailureKeepsTheDialog = meta.story({
    render: projectAt("MOB"),
    beforeEach({ msw }) {
        msw.use(
            http.delete("/api/workspaces/acme/projects/:project_id", () =>
                HttpResponse.json({ message: "Could not delete the project." }, { status: 500 }),
            ),
        )
    },
})

export const MembersSeeNoDangerZone = meta.story({
    render: projectAt("MOB", "acme", "member"),
})
