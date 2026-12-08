import { Sheet, SheetContent } from "@denrei/kit/components/ui/sheet"
import { delay, HttpResponse, http } from "msw"
import { expect, fn, screen, waitFor, within } from "storybook/test"
import type { ProjectData } from "@/features/projects"
import {
    sampleIssue,
    sampleIssues,
    sampleLabels,
    sampleMembers,
    sampleProjects,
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
        onClose: fn(),
    },
    parameters: { layout: "fullscreen" },
})

export const Open = meta.story({
    play: async ({ userEvent }) => {
        await waitFor(() => expect(screen.getByText(issue.title)).toBeVisible())
        await expect(screen.getByRole("button", { name: "Open issue" })).toBeVisible()
        await userEvent.keyboard("{Escape}")
    },
})

export const ClosesOnEscape = meta.story({
    play: async ({ args, userEvent }) => {
        await screen.findByText(issue.title)
        await userEvent.keyboard("{Escape}")
        await expect(args.onClose).toHaveBeenCalled()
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
    play: async ({ userEvent }) => {
        await screen.findByText(issue.title)
        await userEvent.keyboard("s")
        await userEvent.click(await screen.findByRole("option", { name: /Done/ }))
        await waitFor(() => expect(screen.getByRole("button", { name: /Done/ })).toBeVisible())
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
    play: async () => {
        await waitFor(() => expect(screen.getByRole("status", { name: "Loading issue" })).toBeVisible())
    },
})

export const NotFound = meta.story({
    args: { issueId: "missing" },
    play: async () => {
        await waitFor(() => expect(screen.getByText("Issue not found")).toBeVisible())
    },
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
    play: async ({ userEvent }) => {
        await screen.findByText(issue.title)
        await userEvent.keyboard("l")
        await userEvent.click(await screen.findByRole("option", { name: "Bug" }))
        await waitFor(() => expect(screen.getByRole("button", { name: "Bug" })).toBeVisible())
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
    play: async () => {
        const peek = await screen.findByRole("dialog")
        await waitFor(() => expect(within(peek).getByText(`@${sampleMembers[1]?.name}`)).toBeVisible())
        await expect(within(peek).getByRole("link", { name: sampleIssues[1]?.title })).toHaveAttribute(
            "href",
            "/peek-rich/issue/MOB-11",
        )
        await expect(peek).not.toHaveTextContent("[[")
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
                    issueKey="MOB-12"
                    issue={issue}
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
    play: async () => {
        await waitFor(() => expect(screen.getByRole("button", { name: "Open issue" })).toBeVisible())
    },
})
