import { HttpResponse, http } from "msw"
import { expect, screen } from "storybook/test"
import { openOverlay } from "@/commands"
import { sampleIssues, sampleProjects } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { CreateIssueHost } from "./CreateIssueHost"

const meta = preview.meta({
    title: "Blocks/Issues/Create issue host",
    component: CreateIssueHost,
    args: { workspace: "acme", projects: sampleProjects, routeProjectKey: "MOB" },
})

export const OpensOnRequest = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.post("/api/workspaces/acme/projects/:projectId/issues", () =>
                HttpResponse.json(sampleIssues[0], { status: 201 }),
            ),
        )
    },
    play: async ({ userEvent }) => {
        openOverlay("createIssue")
        await userEvent.type(await screen.findByLabelText("Issue title"), "From the host")
        await expect(await screen.findByRole("button", { name: "Mobile app" })).toBeVisible()
    },
})
