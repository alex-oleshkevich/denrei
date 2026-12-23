import { delay, HttpResponse, http } from "msw"
import { closeOverlay, openOverlay } from "@/commands"
import { sampleProjects } from "@/test/sample-data"
import { ScreenAt } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { CreateReleaseHost } from "./CreateReleaseHost"

const withScheme = (version_scheme: "semver" | "calver") =>
    http.get("/api/workspaces/:slug/projects", () =>
        HttpResponse.json(sampleProjects.map((project) => ({ ...project, version_scheme }))),
    )

const projects = sampleProjects.map((project) => ({ ...project, version_scheme: "semver" as const }))

let workspaceNumber = 0

const meta = preview.meta({
    title: "Blocks/Releases/Create release host",
    component: CreateReleaseHost,
    args: { workspace: "acme", projects, routeProjectKey: "MOB" },
    render: (args) => {
        workspaceNumber += 1
        return (
            <ScreenAt path="/">
                <CreateReleaseHost {...args} workspace={`story-new-release-${workspaceNumber}`} />
            </ScreenAt>
        )
    },
    beforeEach: () => {
        openOverlay("createRelease")
        return () => closeOverlay()
    },
})

export const Suggested = meta.story({
    beforeEach({ msw }) {
        msw.use(withScheme("semver"))
    },
})
export const WaitingForSuggestion = meta.story({
    beforeEach({ msw }) {
        msw.use(
            withScheme("semver"),
            http.get("/api/workspaces/:slug/projects/:project_id/releases/suggestion", () => delay("infinite")),
        )
    },
})
export const WithoutScheme = meta.story({ args: { projects: sampleProjects } })
