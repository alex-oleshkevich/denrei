import { Sheet, SheetContent } from "@denrei/kit/components/ui/sheet"
import { delay, HttpResponse, http } from "msw"
import { useState } from "react"
import { expect, fn, screen, waitFor, within } from "storybook/test"
import type { ProjectData } from "@/features/projects"
import { KeyboardHost } from "@/test/keyboard-host"
import {
    sampleCriteria,
    sampleEpics,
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
        epics: sampleEpics,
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
    play: async () => {
        await screen.findByText(issue.title)
        screen.getByText("Close the peek").click()
        await expect(screen.queryByText("Issue not found")).toBeNull()
        await expect(screen.getByText(issue.title)).toBeInTheDocument()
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
    play: async ({ userEvent }) => {
        await screen.findByText(issue.title)
        await userEvent.keyboard("s")
        await screen.findByRole("option", { name: /Done/ })
        screen.getByText("Next issue").click()
        await waitFor(() => expect(screen.queryByRole("option", { name: /Done/ })).toBeNull())
        await expect(screen.getByText(sampleIssues[1]?.title ?? "")).toBeVisible()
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
        await expect(screen.getByRole("button", { name: "Close peek" })).toBeVisible()
    },
})

export const NotFound = meta.story({
    args: { issueId: "missing" },
    play: async () => {
        await waitFor(() => expect(screen.getByText("Issue not found")).toBeVisible())
        await expect(screen.getByRole("button", { name: "Close peek" })).toBeVisible()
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
        await userEvent.keyboard("{Escape}")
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
                    projectKey="MOB"
                    issueKey="MOB-12"
                    issue={issue}
                    epics={sampleEpics}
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

export const EpicChip = meta.story({
    args: { workspace: "peek-epic" },
    beforeEach({ msw }) {
        msw.use(
            http.patch("/api/workspaces/peek-epic/projects/:projectId/issues/:issueId", async ({ request }) =>
                HttpResponse.json({ ...issue, ...((await request.json()) as object) }),
            ),
        )
    },
    play: async ({ userEvent }) => {
        // GIVEN the peek of an issue with no epic WHEN an epic is picked on the chip THEN the chip shows its title and links to the epic
        const dialog = await screen.findByRole("dialog")
        await userEvent.click(await within(dialog).findByRole("button", { name: "Epic" }))
        await userEvent.click(await screen.findByRole("option", { name: /Offline sync/ }))
        await waitFor(() => expect(within(dialog).getByRole("button", { name: "Offline sync" })).toBeVisible())
        await expect(within(dialog).getByRole("link", { name: "Open epic" })).toHaveAttribute(
            "href",
            "/peek-epic/projects/MOB/epics/e1",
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
    play: async ({ userEvent }) => {
        const dialog = await screen.findByRole("dialog")
        const list = await within(dialog).findByRole("group", { name: "Acceptance criteria" })
        const [first, , , last] = sampleCriteria
        const row = (criterion_id: string | undefined) =>
            list.querySelector<HTMLElement>(`[data-criterion-id="${criterion_id}"]`) as HTMLElement

        await userEvent.click(within(row(first?.criterion_id)).getByRole("button", { name: "Criterion actions" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: /^Mark criterion failed/ }))
        await waitFor(() => expect(onCriterionPatch).toHaveBeenCalledWith({ status: "failed" }))

        await userEvent.click(within(row(last?.criterion_id)).getByRole("button", { name: "Mark passed" }))
        await waitFor(() => expect(onCriterionPatch).toHaveBeenCalledWith({ status: "passed" }))
    },
})
