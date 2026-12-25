import { Sheet, SheetContent } from "@denrei/kit/components/ui/sheet"
import { Toaster } from "@denrei/kit/components/ui/toast"
import { delay, HttpResponse, http } from "msw"
import { useState } from "react"
import { fn } from "storybook/test"
import type { ProjectData } from "@/features/projects"
import { KeyboardHost } from "@/test/keyboard-host"
import {
    sampleApps,
    sampleCriteria,
    sampleEpics,
    sampleIssue,
    sampleIssues,
    sampleLabels,
    sampleMembers,
    sampleProjects,
    sampleReleaseViews,
    sampleRichDescription,
    sampleStatuses,
} from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { IssuePeek } from "./IssuePeek"
import { IssuePeekBody } from "./IssuePeekBody"

const issue = sampleIssue
const project = sampleProjects[1] as ProjectData

const meta = preview.meta({
    title: "Blocks/Issues/Issue peek",
    component: IssuePeek,
    args: {
        workspace: "acme",
        project,
        issueId: issue.issue_id,
        epics: sampleEpics,
        releases: sampleReleaseViews,
        reloadRelease: fn(),
        apps: sampleApps,
        onClose: fn(),
    },
    parameters: { layout: "fullscreen" },
    decorators: [
        (Story) => (
            <>
                <KeyboardHost />
                <Story />
            </>
        ),
    ],
})

export const Open = meta.story({})

export const ClosesOnEscape = meta.story({})

export const KeepsItsContentWhileClosing = meta.story({
    render: (args) => {
        const [issueId, setIssueId] = useState<string | undefined>(args.issueId)
        return (
            <>
                <button type="button" onClick={() => setIssueId(undefined)}>
                    Close the peek
                </button>
                <IssuePeek {...args} issueId={issueId} />
            </>
        )
    },
})

export const SwitchingIssueClosesPickers = meta.story({
    render: (args) => {
        const [issueId, setIssueId] = useState<string | undefined>(args.issueId)
        return (
            <>
                <button type="button" onClick={() => setIssueId(sampleIssues[1]?.issue_id)}>
                    Next issue
                </button>
                <IssuePeek {...args} issueId={issueId} />
            </>
        )
    },
})

export const ChangesStatusWithTheKey = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.patch("/api/workspaces/acme/projects/:projectId/issues/:issueId", async ({ request }) =>
                HttpResponse.json({ ...issue, ...((await request.json()) as object) }),
            ),
        )
    },
})

export const Loading = meta.story({
    args: { project: { ...project, project_id: "loading-project" } },
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/:slug/projects/:projectId/issues", async () => {
                await delay("infinite")
                return HttpResponse.json([])
            }),
        )
    },
})

export const NotFound = meta.story({
    args: { issueId: "missing" },
})

export const LongTitle = meta.story({
    args: { project: { ...project, project_id: "long-title-project" } },
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/:slug/projects/:projectId/issues", () =>
                HttpResponse.json([
                    {
                        ...issue,
                        title: "Checkout fails when the cart holds more than twenty items and the shipping address includes a very long second line that wraps",
                        description: "A".repeat(600),
                    },
                ]),
            ),
        )
    },
})

export const LabelsWithTheHotkey = meta.story({
    args: { workspace: "peek-labels" },
    beforeEach({ msw }) {
        msw.use(
            http.put("/api/workspaces/peek-labels/projects/:projectId/issues/:issueId/labels", async ({ request }) =>
                HttpResponse.json({ ...issue, ...((await request.json()) as object) }),
            ),
        )
    },
})

export const DescriptionShowsChips = meta.story({
    args: { workspace: "peek-rich" },
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/:slug/projects/:projectId/issues", () =>
                HttpResponse.json([{ ...issue, description: sampleRichDescription }, ...sampleIssues.slice(1)]),
            ),
        )
    },
})

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const Dark = meta.story({ globals: { theme: "dark" } })

const peopleSample = sampleMembers.map((member) => ({ id: member.user_id, name: member.name, hue: "indigo" as const }))

export const Body = meta.story({
    render: () => (
        <Sheet open>
            <SheetContent side="right" showCloseButton={false} className="p-0">
                <IssuePeekBody
                    workspace="acme"
                    projectKey="MOB"
                    issueKey="MOB-12"
                    issue={issue}
                    epics={sampleEpics}
                    releases={sampleReleaseViews}
                    apps={sampleApps}
                    statuses={sampleStatuses}
                    people={peopleSample}
                    assignable={peopleSample}
                    agents={[{ id: "agent-1", name: "Builder", hue: "indigo" }]}
                    labels={sampleLabels}
                    onChange={fn()}
                    onExpand={fn()}
                />
            </SheetContent>
        </Sheet>
    ),
})

export const EpicChip = meta.story({
    args: { workspace: "peek-epic" },
    beforeEach({ msw }) {
        msw.use(
            http.patch("/api/workspaces/peek-epic/projects/:projectId/issues/:issueId", async ({ request }) =>
                HttpResponse.json({ ...issue, ...((await request.json()) as object) }),
            ),
        )
    },
})

export const EpicChipDark = meta.story({
    args: { workspace: "peek-epic-dark" },
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/:slug/projects/:projectId/issues", () =>
                HttpResponse.json([{ ...issue, epic_id: "e3" }, ...sampleIssues.slice(1)]),
            ),
        )
    },
    globals: { theme: "dark" },
})

const onCriterionPatch = fn()

// GIVEN the peek of an issue with criteria
// WHEN "Mark criterion failed" is chosen in a row menu and a glyph is clicked
// THEN the PATCH bodies are {"status": "failed"} and {"status": "passed"}
export const PeekShowsCriteria = meta.story({
    args: { workspace: "peek-criteria" },
    beforeEach({ msw }) {
        onCriterionPatch.mockClear()
        msw.use(
            http.get("/api/workspaces/peek-criteria/projects/:projectId/issues/:issueId/criteria", ({ params }) =>
                HttpResponse.json({ issue_id: params.issueId, criteria: sampleCriteria }),
            ),
            http.patch(
                "/api/workspaces/peek-criteria/projects/:projectId/issues/:issueId/criteria/:criterionId",
                async ({ params, request }) => {
                    onCriterionPatch(await request.json())
                    return HttpResponse.json({ issue_id: params.issueId, criteria: sampleCriteria })
                },
            ),
        )
    },
})

const released = { ...issue, release_id: "r1", app_ids: sampleApps.slice(0, 3).map((app) => app.app_id) }

export const ReleaseAndAppChips = meta.story({
    args: { workspace: "peek-release" },
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/peek-release/projects/:projectId/issues", () => HttpResponse.json([released])),
            http.patch("/api/workspaces/peek-release/projects/:projectId/issues/:issueId", async ({ request }) =>
                HttpResponse.json({ ...released, ...((await request.json()) as object) }),
            ),
        )
    },
})

export const ReleaseAndAppChipsDark = meta.story({ ...ReleaseAndAppChips.input, globals: { theme: "dark" } })

// Choose any release to see the server's refusal.
export const ReleaseRefused = meta.story({
    args: { workspace: "peek-release-refused" },
    decorators: [
        (Story) => (
            <Toaster>
                <Story />
            </Toaster>
        ),
    ],
    beforeEach({ msw }) {
        msw.use(
            http.patch("/api/workspaces/peek-release-refused/projects/:projectId/issues/:issueId", () =>
                HttpResponse.json(
                    { message: "Release 3.2 is released.", errors: { release_id: ["Release 3.2 is released."] } },
                    { status: 422 },
                ),
            ),
        )
    },
})
