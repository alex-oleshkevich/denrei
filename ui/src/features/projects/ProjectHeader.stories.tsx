import { Button } from "@denrei/kit/components/ui/button"
import { Plus } from "lucide-react"
import { delay, HttpResponse, http } from "msw"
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

export const Project = meta.story({})

export const ProjectLoading = meta.story({
    args: { workspace: "loading" },
    beforeEach: ({ msw }) => msw.use(http.get("/api/workspaces/loading/projects", () => delay("infinite"))),
})

export const Wiki = meta.story({
    args: { projectKey: undefined, crumbs: [{ label: "Pages" }] },
})

export const UnknownProject = meta.story({
    args: { projectKey: "NOPE", crumbs: [] },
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
