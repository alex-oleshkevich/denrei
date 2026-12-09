import { HttpResponse, http } from "msw"
import { expect, fn } from "storybook/test"
import { sampleProjects } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { sampleEpics } from "./epics-sample"
import { ProjectEpics } from "./ProjectEpics"

const meta = preview.meta({
    title: "Blocks/Epics/Project epics",
    component: ProjectEpics,
    args: {
        workspace: "acme",
        project: sampleProjects[1],
        search: {},
        onSearchChange: fn(),
        isCreating: false,
        onCreatingChange: fn(),
    },
    decorators: [
        (Story) => (
            <div className="@container/panel flex h-[640px] flex-col">
                <Story />
            </div>
        ),
    ],
    beforeEach({ msw }) {
        msw.use(http.get("/api/workspaces/:slug/projects/:projectId/epics", () => HttpResponse.json(sampleEpics)))
    },
})

export const Loaded = meta.story({
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("group", { name: "Epics" })).toBeVisible()
    },
})
