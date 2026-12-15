import type { StoryContext } from "@storybook/react-vite"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { delay, HttpResponse, http, ws } from "msw"
import { type ReactNode, useState } from "react"
import { expect, fn, screen, waitFor, within } from "storybook/test"
import { closeOverlay } from "@/commands"
import { Route } from "@/routes/$workspace/issue.$key"
import {
    sampleComments,
    sampleCriteria,
    sampleEpics,
    sampleIssue,
    sampleIssues,
    sampleLabels,
    sampleMembers,
    sampleProjects,
    sampleRichDescription,
    sampleStatuses,
    sampleUser,
} from "@/test/sample-data"
import { AppAt, expectCurrentCrumbVisible, PanelFrame, screen as screenParameters, settled } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import type { CriterionData } from "./IssueCriteria"
import { IssuePage } from "./IssuePage"
import type { IssueData } from "./issues-data"

type PlayContext = StoryContext
const MERMAID_LOAD_MS = 10_000
const COMMIT_WAIT_MS = 1500
const issue = sampleIssue
const richIssues = () => [{ ...issue, description: sampleRichDescription }, ...sampleIssues.slice(1)]
const pastCommitDelay = () => new Promise((resolve) => setTimeout(resolve, COMMIT_WAIT_MS))
const savesEcho = () =>
    http.patch("/api/workspaces/:slug/projects/:projectId/issues/:issueId", async ({ request }) =>
        HttpResponse.json({ ...issue, ...((await request.json()) as object) }),
    )
const mobile = sampleProjects[1]
const liveSocket = ws.link("ws://*/api/workspaces/*/ws")
const SLOW_SAVE_MS = 500

const issueAt = (slug: string, key: string) => () => (
    <AppAt
        to={Route.to}
        params={{ workspace: slug, key }}
        user={{
            ...sampleUser,
            workspaces: [{ workspace_id: `ws-${slug}`, name: slug, slug, role: "owner" }],
        }}
    />
)

function WithQueryClient({ children }: { children: ReactNode }) {
    const [queryClient] = useState(() => new QueryClient())
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}

const onPatch = fn()

async function openProperties({ canvas, userEvent }: Pick<PlayContext, "canvas" | "userEvent">) {
    const toggle = await canvas.findByRole("button", { name: /^Properties/, expanded: false }).catch(() => null)
    if (toggle?.offsetParent) await userEvent.click(toggle)
}

const meta = preview.meta({
    title: "Pages/Issues/Issue",
    parameters: screenParameters,
    beforeEach: () => closeOverlay,
})

export const ShortcutSheetOnTheIssue = meta.story({
    render: issueAt("issue-shortcuts", "MOB-12"),
    play: async (context) => {
        await settled(context)
        await context.canvas.findByRole("textbox", { name: "Issue title" })
        await context.userEvent.keyboard("?")
        const sheet = await screen.findByRole("dialog", { name: "Keyboard shortcuts" })
        for (const title of ["Change status…", "Change labels…", "New issue"])
            await expect(within(sheet).getAllByText(title)).toHaveLength(1)
        await expect(within(sheet).queryByText("Next row")).toBeNull()
    },
})

export const Default = meta.story({
    render: issueAt("issue-default", "MOB-12"),
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("textbox", { name: "Issue title" })).toHaveValue(issue.title)
        await openProperties(context)
        await expect(context.canvas.getByRole("heading", { name: "Properties" })).toBeVisible()
        await expect(context.canvas.getByRole("link", { name: "Mobile app" })).toBeVisible()
    },
})

export const EditsSaveOnBlur = meta.story({
    render: issueAt("issue-edit", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(
            http.patch("/api/workspaces/issue-edit/projects/:projectId/issues/:issueId", async ({ request }) =>
                HttpResponse.json({ ...issue, ...((await request.json()) as object) }),
            ),
        )
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        const title = await canvas.findByRole("textbox", { name: "Issue title" })
        await userEvent.clear(title)
        await userEvent.type(title, "Renamed from the page")
        await userEvent.tab()
        await waitFor(() => expect(canvas.getByDisplayValue("Renamed from the page")).toBeVisible())

        await openProperties(context)
        await userEvent.click(canvas.getByRole("button", { name: /^Backlog/ }))
        await userEvent.click(await screen.findByRole("option", { name: /Done/ }))
        await waitFor(() => expect(canvas.getByRole("button", { name: /^Done/ })).toBeVisible())
    },
})

export const SavesPropertyRequest = meta.story({
    render: issueAt("issue-request", "MOB-12"),
    beforeEach({ msw }) {
        onPatch.mockClear()
        msw.use(
            http.patch("/api/workspaces/issue-request/projects/:projectId/issues/:issueId", async ({ request }) => {
                const body = await request.json()
                onPatch(body)
                return HttpResponse.json({ ...issue, ...(body as object) })
            }),
        )
    },
    play: async (context) => {
        await settled(context)
        await openProperties(context)
        const row = (await context.canvas.findAllByRole("button", { name: /^No priority/ })).find(
            (button) => button.offsetParent,
        )
        if (row) await context.userEvent.click(row)
        await context.userEvent.click(await screen.findByRole("option", { name: /Urgent/ }))
        await expect(await context.canvas.findByRole("button", { name: /^Urgent/ })).toBeVisible()
        await waitFor(() => expect(onPatch).toHaveBeenCalledWith({ priority: 1 }))
    },
})

const savesPatchesTo = (workspace: string) => ({
    beforeEach({ msw }: Pick<PlayContext, "msw">) {
        onPatch.mockClear()
        msw.use(
            http.patch(`/api/workspaces/${workspace}/projects/:projectId/issues/:issueId`, async ({ request }) => {
                const body = await request.json()
                onPatch(body)
                return HttpResponse.json({ ...issue, ...(body as object) })
            }),
        )
    },
})

export const ChangesStatusFromCommandMenu = meta.story({
    render: issueAt("issue-command-status", "MOB-12"),
    ...savesPatchesTo("issue-command-status"),
    play: async (context) => {
        await settled(context)
        await openProperties(context)
        await context.userEvent.keyboard("{Control>}k{/Control}")
        await context.userEvent.type(await screen.findByRole("combobox"), "status")
        await context.userEvent.keyboard("{Enter}")
        await context.userEvent.click(await screen.findByRole("option", { name: /Done/ }))
        await waitFor(() => expect(onPatch).toHaveBeenCalledWith({ status_id: sampleStatuses[3]?.status_id }))
    },
})

// GIVEN the issue page WHEN the command menu opens THEN it offers every global "New" command
export const NewCommandsOnTheIssuePage = meta.story({
    render: issueAt("issue-new-commands", "MOB-12"),
    play: async (context) => {
        await settled(context)
        await context.canvas.findByRole("textbox", { name: "Issue title" })
        await context.userEvent.keyboard("{Control>}k{/Control}")
        for (const title of ["New issue", "New epic", "New page", "New project", "New label", "Invite members"])
            await expect(await screen.findByRole("option", { name: new RegExp(`^${title}`) })).toBeVisible()
    },
})

export const CommandMenuListsIssueCommands = meta.story({
    render: issueAt("issue-command-list", "MOB-12"),
    play: async (context) => {
        await settled(context)
        await context.canvas.findByRole("textbox", { name: "Issue title" })
        await context.userEvent.keyboard("{Control>}k{/Control}")
        await expect((await screen.findAllByText("Issue", { selector: "[cmdk-group-heading]" }))[0]).toBe(
            document.querySelector("[cmdk-group-heading]"),
        )
        for (const title of [
            "Change status…",
            "Change priority…",
            "Change type…",
            "Change assignee…",
            "Change delegate…",
            "Change reporter…",
            "Change labels…",
            "Set parent…",
            "Set epic…",
            "Add blocker…",
            "Add blocked issue…",
            "Add related issue…",
            "Mark as duplicate…",
            "Copy ID",
            "Copy link",
            "Add sub-issue",
            "Delete",
        ])
            await expect(
                (await screen.findByRole("option", { name: new RegExp(`^${title}`) })).querySelector(
                    "svg:not(.lucide-check)",
                ),
            ).toBeNull()
    },
})

export const ShortcutSheetListsPropertyKeys = meta.story({
    render: issueAt("issue-shortcuts", "MOB-12"),
    play: async (context) => {
        await settled(context)
        await context.canvas.findByRole("textbox", { name: "Issue title" })
        await context.userEvent.keyboard("?")
        const sheet = await screen.findByRole("dialog", { name: "Keyboard shortcuts" })
        for (const title of [
            "Change status…",
            "Change priority…",
            "Change type…",
            "Change assignee…",
            "Change delegate…",
            "Change reporter…",
            "Change labels…",
        ])
            await expect(within(sheet).getAllByText(title)).toHaveLength(1)
    },
})

export const StatusKeyOpensOnePicker = meta.story({
    render: issueAt("issue-status-key", "MOB-12"),
    play: async (context) => {
        await settled(context)
        await context.canvas.findByRole("textbox", { name: "Issue title" })
        await openProperties(context)
        await context.userEvent.keyboard("s")
        await screen.findByRole("option", { name: /Done/ })
        await expect(screen.getAllByRole("listbox")).toHaveLength(1)
    },
})

export const StatusKeyOnMobileOpensCentered = meta.story({
    render: issueAt("issue-status-key-mobile", "MOB-12"),
    beforeEach() {
        localStorage.removeItem("denrei.issue.properties")
    },
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: async (context) => {
        // GIVEN an issue on a phone-width screen with the Properties band closed
        await settled(context)
        await context.canvas.findByRole("textbox", { name: "Issue title" })
        // WHEN S is pressed
        await context.userEvent.keyboard("s")
        // THEN the Done option is inside the window in the centered dialog and the band stays closed
        const done = await screen.findByRole("option", { name: /Done/ })
        await expect(done.closest('[data-slot="dialog-content"]')).not.toBeNull()
        const { top, bottom } = done.getBoundingClientRect()
        await expect(top).toBeGreaterThanOrEqual(0)
        await expect(bottom).toBeLessThanOrEqual(window.innerHeight)
        await expect(
            context.canvas.getByRole("button", { name: /Properties/, expanded: false, hidden: true }),
        ).toHaveAttribute("aria-expanded", "false")
    },
})

// GIVEN a comment draft with an @mention and focus on the status button after its picker closed
// WHEN Control+K is pressed THEN the command menu opens
export const CommandMenuOpensWithAMentionDraft = meta.story({
    render: issueAt("issue-menu-mention-draft", "MOB-12"),
    play: async (context) => {
        await settled(context)
        const editor = await context.canvas.findByRole("textbox", { name: "Comment" }, { timeout: 5000 })
        await context.userEvent.type(editor, "Ping @Gra{Enter} ")
        await openProperties(context)
        const status = await context.canvas.findByRole("button", { name: /^Backlog/ }, { timeout: 5000 })
        await context.userEvent.click(status)
        await screen.findByRole("option", { name: /Done/ }, { timeout: 5000 })
        await context.userEvent.keyboard("{Escape}")
        await waitFor(() => expect(screen.queryByRole("option", { name: /Done/ })).toBeNull())
        await expect(status).toHaveFocus()
        for (let attempt = 0; attempt < 4; attempt++) {
            await context.userEvent.keyboard("{Control>}k{/Control}")
            await expect(await screen.findByRole("combobox", {}, { timeout: 5000 })).toBeVisible()
            await context.userEvent.keyboard("{Escape}")
            await waitFor(() => expect(screen.queryByRole("combobox")).toBeNull())
        }
    },
})

export const KeyRightAfterClosingAPickerStillWorks = meta.story({
    render: issueAt("issue-key-after-close", "MOB-12"),
    play: async (context) => {
        await settled(context)
        await context.canvas.findByRole("textbox", { name: "Issue title" })
        await openProperties(context)
        const slowExit = document.head.appendChild(document.createElement("style"))
        slowExit.textContent = '[data-slot="popover-content"][data-closed] { animation-duration: 600ms !important; }'
        await context.userEvent.keyboard("p")
        await screen.findByRole("option", { name: /Urgent/ })
        await context.userEvent.keyboard("{Escape}l")
        await screen.findByPlaceholderText("Change labels…")
        slowExit.remove()
    },
})

export const HeaderMenuRunsCommands = meta.story({
    render: issueAt("issue-header-menu", "MOB-12"),
    ...savesPatchesTo("issue-header-menu"),
    play: async (context) => {
        await settled(context)
        await openProperties(context)
        await context.userEvent.click(await context.canvas.findByRole("button", { name: "Issue actions" }))
        const status = await screen.findByRole("menuitem", { name: /Change status/ })
        await expect(status).toHaveTextContent("S")
        await context.userEvent.click(status)
        await context.userEvent.click(await screen.findByRole("option", { name: /Done/ }, { timeout: 5000 }))
        await waitFor(() => expect(onPatch).toHaveBeenCalledWith({ status_id: sampleStatuses[3]?.status_id }))
    },
})

export const HeaderMenuSeparatesDeleteAndGroups = meta.story({
    render: issueAt("issue-header-menu-groups", "MOB-12"),
    play: async (context) => {
        await settled(context)
        await context.userEvent.click(await context.canvas.findByRole("button", { name: "Issue actions" }))
        await screen.findByRole("menuitem", { name: /Change status/ })
        const entries = [...screen.getByRole("menu").children].map((entry) =>
            entry.getAttribute("role") === "separator" ? "|" : entry.textContent?.replace(/\s?[A-Z]?$/, ""),
        )
        await expect(entries.at(-1)).toBe("Delete")
        await expect(entries.at(-2)).toBe("|")
        await expect(entries.filter((entry) => entry === "|")).toHaveLength(4)
    },
})

export const HeaderMenuSeparatesNeighborsWithoutPrevious = meta.story({
    render: issueAt("issue-header-menu-first", "MOB-4"),
    play: async (context) => {
        await settled(context)
        await context.userEvent.click(await context.canvas.findByRole("button", { name: "Issue actions" }))
        await screen.findByRole("menuitem", { name: /Next issue/ })
        const entries = [...screen.getByRole("menu").children].map((entry) =>
            entry.getAttribute("role") === "separator" ? "|" : entry.textContent,
        )
        const next = entries.findIndex((entry) => entry?.startsWith("Next issue"))
        await expect(entries[next - 1]).toBe("|")
    },
})

export const DescriptionSavesOncePerBlur = meta.story({
    render: issueAt("issue-description", "MOB-12"),
    beforeEach({ msw }) {
        onPatch.mockClear()
        msw.use(
            http.patch("/api/workspaces/issue-description/projects/:projectId/issues/:issueId", async ({ request }) => {
                const body = await request.json()
                onPatch(body)
                return HttpResponse.json({ ...issue, ...(body as object) })
            }),
        )
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await userEvent.type(await canvas.findByRole("textbox", { name: "Description" }), "Steps to reproduce")
        await userEvent.tab()

        await waitFor(() => expect(onPatch).toHaveBeenCalledWith({ description: "Steps to reproduce" }))
        await pastCommitDelay()
        await expect(onPatch).toHaveBeenCalledTimes(1)
    },
})

export const DescriptionKeepsTheTextWhenTheSaveFails = meta.story({
    render: issueAt("issue-description-invalid", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(
            http.patch("/api/workspaces/issue-description-invalid/projects/:projectId/issues/:issueId", () =>
                HttpResponse.json({ message: "The description is too long." }, { status: 422 }),
            ),
        )
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        const description = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.type(description, "A draft that fails")
        await userEvent.tab()

        await expect(await screen.findByText("The description is too long.")).toBeVisible()
        await expect(description).toHaveTextContent("A draft that fails")
    },
})

export const TypingInTheDescriptionOpensNoPicker = meta.story({
    render: issueAt("issue-description-keys", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(savesEcho())
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        const description = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.type(description, "spatrl")

        await expect(description).toHaveTextContent("spatrl")
        for (const placeholder of ["Change status…", "Change priority…", "Change type…", "Change labels…"])
            await expect(screen.queryByPlaceholderText(placeholder)).toBeNull()
    },
})

export const EscapeClosesOnlyTheMentionPicker = meta.story({
    render: issueAt("issue-description-escape", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(savesEcho())
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        const description = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.type(description, "@gra")
        await waitFor(() => expect(screen.getByRole("option", { name: /Grace Hopper/ })).toBeVisible())

        await userEvent.keyboard("{Escape}")
        await waitFor(() => expect(screen.queryByRole("listbox", { name: "Mention someone" })).toBeNull())
        await expect(description).toHaveFocus()
        await expect(canvas.getByRole("textbox", { name: "Issue title" })).toBeVisible()
    },
})

export const RichDescription = meta.story({
    render: issueAt("issue-rich", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(http.get("/api/workspaces/:slug/projects/:projectId/issues", () => HttpResponse.json(richIssues())))
    },
    play: async (context) => {
        await settled(context)
        const description = await context.canvas.findByRole("textbox", { name: "Description" })
        await waitFor(() => {
            expect(description).toHaveTextContent(`@${sampleMembers[1]?.name}`)
            expect(description).toHaveTextContent(`${sampleIssues[1]?.title}`)
        })
        await expect(description).not.toHaveTextContent("[[")
    },
})

const DIAGRAM_DESCRIPTION =
    "Retry flow:\n\n```mermaid\nflowchart LR\n    A[Open checkout] --> B{Saved card?}\n    B -->|yes| C[Retry once]\n    B -->|no| D[Ask for card]\n```\n"

export const DiagramDescription = meta.story({
    render: issueAt("issue-diagram", "MOB-12"),
    globals: { theme: "dark" },
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/:slug/projects/:projectId/issues", () =>
                HttpResponse.json([{ ...issue, description: DIAGRAM_DESCRIPTION }, ...sampleIssues.slice(1)]),
            ),
        )
    },
    play: async (context) => {
        await settled(context)
        const description = await context.canvas.findByRole("textbox", { name: "Description" })
        await waitFor(() => expect(description.querySelector("[role=img] svg")).toBeTruthy(), {
            timeout: MERMAID_LOAD_MS,
        })
    },
})

const PAGE_ID = "01900000-0000-7000-8000-000000000099"
const EPIC_ID = "01900000-0000-7000-8000-0000000000e1"

export const PageLinkInDescription = meta.story({
    render: issueAt("issue-page-link", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/:slug/projects/:projectId/issues", () =>
                HttpResponse.json([
                    { ...issue, description: `see [[page:${PAGE_ID}]] and [[epic:${EPIC_ID}]] here` },
                    ...sampleIssues.slice(1),
                ]),
            ),
            http.get("/api/workspaces/:slug/link-targets", () =>
                HttpResponse.json([
                    { id: PAGE_ID, kind: "page", title: "Runbook", home: "wiki", state: "live" },
                    { id: EPIC_ID, kind: "epic", title: "Offline sync", home: "MOB", state: "live" },
                ]),
            ),
        )
    },
    play: async (context) => {
        await settled(context)
        const description = await context.canvas.findByRole("textbox", { name: "Description" })
        await expect(await within(description).findByRole("link", { name: "Runbook" })).toHaveAttribute(
            "href",
            `/issue-page-link/pages/runbook-${PAGE_ID}`,
        )
        await expect(within(description).getByRole("link", { name: "Offline sync" })).toHaveAttribute(
            "href",
            expect.stringMatching(new RegExp(`/projects/MOB/epics/${EPIC_ID}$`)),
        )
        await expect(description).not.toHaveTextContent("Unknown")
    },
})

const formerMember = {
    user_id: "01900000-0000-7000-8000-0000000000a4",
    name: "Ada Lovelace",
    email: "ada@example.com",
    role: "member",
    status: "disabled",
    joined_at: "2026-01-04T00:00:00Z",
}

export const MentionsOfferOnlyActiveMembers = meta.story({
    render: issueAt("issue-mentions", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(
            savesEcho(),
            http.get("/api/workspaces/:slug/members", () =>
                HttpResponse.json({ members: [...sampleMembers, formerMember], invitations: [] }),
            ),
            http.get("/api/workspaces/:slug/projects/:projectId/issues", () =>
                HttpResponse.json([
                    { ...issue, description: `Asked [[user:${formerMember.user_id}]] first.` },
                    ...sampleIssues.slice(1),
                ]),
            ),
        )
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        const description = await canvas.findByRole("textbox", { name: "Description" })
        await waitFor(() => expect(description).toHaveTextContent("@Ada Lovelace"))

        await userEvent.type(description, " @")
        await waitFor(() => expect(screen.getByRole("option", { name: /Grace Hopper/ })).toBeVisible())
        await expect(screen.queryByRole("option", { name: /Ada Lovelace/ })).toBeNull()
        await userEvent.keyboard("{Escape}")
    },
})

const onSaved = fn()

export const NewerDescriptionWinsOverASlowSave = meta.story({
    render: issueAt("issue-description-order", "MOB-12"),
    beforeEach({ msw }) {
        onSaved.mockClear()
        let isFirst = true
        msw.use(
            http.patch(
                "/api/workspaces/issue-description-order/projects/:projectId/issues/:issueId",
                async ({ request }) => {
                    const body = (await request.json()) as { description: string }
                    if (isFirst) {
                        isFirst = false
                        await delay(SLOW_SAVE_MS)
                    }
                    onSaved(body.description)
                    return HttpResponse.json({ ...issue, ...body })
                },
            ),
        )
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        const description = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.type(description, "First.")
        await userEvent.tab()
        await userEvent.type(description, " Second.")
        await userEvent.tab()

        await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(2), { timeout: 3000 })
        await expect(onSaved).toHaveBeenLastCalledWith("First. Second.")
        await expect(description).toHaveTextContent("First. Second.")
    },
})

let liveClient: { send: (data: string) => void } | undefined

const pushDescription = (sync_id: number, description: string) =>
    liveClient?.send(
        JSON.stringify({
            v: 1,
            type: "delta",
            sync_id,
            changes: [{ model: "issues", id: issue.issue_id, action: "U", data: { ...issue, description } }],
        }),
    )

export const LiveUpdateWaitsForTheDraft = meta.story({
    render: issueAt("issue-description-live", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(
            savesEcho(),
            liveSocket.addEventListener("connection", ({ client }) => {
                liveClient = client
            }),
        )
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        const description = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.type(description, "Draft.")
        pushDescription(1, "Changed in another tab")
        await userEvent.keyboard("!")
        await expect(description).toHaveTextContent("Draft.!")
        await expect(description).not.toHaveTextContent("Changed in another tab")

        await userEvent.tab()
        pushDescription(2, "Changed again in another tab")
        await waitFor(() => expect(canvas.getByText("Changed again in another tab")).toBeVisible())
    },
})

export const FailedSaveStaysWithItsIssue = meta.story({
    render: issueAt("issue-description-switch", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(
            http.patch("/api/workspaces/issue-description-switch/projects/:projectId/issues/:issueId", async () => {
                await delay(SLOW_SAVE_MS)
                return HttpResponse.json({ message: "The description is too long." }, { status: 422 })
            }),
        )
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await userEvent.type(await canvas.findByRole("textbox", { name: "Description" }), "A draft that fails")
        await userEvent.click(canvas.getByRole("link", { name: "Next issue" }))
        await expect(await canvas.findByRole("link", { name: "Previous issue" })).toHaveAttribute(
            "href",
            "/issue-description-switch/issue/MOB-12",
        )

        await delay(SLOW_SAVE_MS * 2)
        await expect(canvas.queryByRole("alert")).toBeNull()
    },
})

const [bug, , frontend] = sampleLabels
const LABELS_URL = "/api/workspaces/:slug/projects/:projectId/issues/:issueId/labels"

export const LabelsPickedWithTheHotkeyShowOnTheList = meta.story({
    render: issueAt("issue-labels", "MOB-12"),
    beforeEach({ msw }) {
        let label_ids: string[] = []
        const withLabels = () => [{ ...issue, label_ids }, ...sampleIssues.slice(1)]
        msw.use(
            http.get("/api/workspaces/:slug/projects/:projectId/issues", () => HttpResponse.json(withLabels())),
            http.put(LABELS_URL, async ({ request }) => {
                label_ids = ((await request.json()) as { label_ids: string[] }).label_ids
                return HttpResponse.json({ ...issue, label_ids })
            }),
        )
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await canvas.findByRole("textbox", { name: "Issue title" })
        await openProperties(context)
        await userEvent.keyboard("l")
        await userEvent.click(await screen.findByRole("option", { name: bug?.name }))
        await userEvent.click(screen.getByRole("option", { name: frontend?.name }))
        await userEvent.keyboard("{Escape}")

        const labels = await canvas.findByRole("button", { name: /^Labels:/ })
        await expect(labels).toHaveTextContent(`${bug?.name}`)
        await expect(labels).toHaveTextContent(`${frontend?.name}`)

        await userEvent.click(canvas.getByRole("link", { name: "Mobile app" }))
        await userEvent.click(await canvas.findByRole("tab", { name: "All issues" }))
        const links = await canvas.findAllByRole("link", { name: issue.title })
        const row = links.find((link) => link.getAttribute("href")?.endsWith("/MOB-12"))?.closest("[data-list-row]")
        await waitFor(() => expect(row).toHaveTextContent(`${bug?.name}${frontend?.name}`))
    },
})

export const WithLabels = meta.story({
    render: issueAt("issue-with-labels", "MOB-12"),
    beforeEach({ msw }) {
        const label_ids = sampleLabels.map((label) => label.label_id)
        msw.use(
            http.get("/api/workspaces/:slug/projects/:projectId/issues", () =>
                HttpResponse.json([{ ...issue, label_ids }, ...sampleIssues.slice(1)]),
            ),
        )
    },
})

// GIVEN an issue
// WHEN the add label button is clicked and a hotkey letter is typed at once
// THEN the letter lands in the label search
export const TypingRightAfterAddLabelGoesToTheSearch = meta.story({
    render: issueAt("issue-label-typing", "MOB-12"),
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await openProperties(context)
        await userEvent.click(await canvas.findByRole("button", { name: "Add label" }))
        await userEvent.keyboard("lx")
        await expect(await screen.findByPlaceholderText("Change labels…")).toHaveValue("lx")
    },
})

const onLabelsSave = fn()

export const QuickTogglesSaveInOrder = meta.story({
    render: issueAt("issue-labels-order", "MOB-12"),
    beforeEach({ msw }) {
        onLabelsSave.mockClear()
        let isFirst = true
        msw.use(
            http.put(LABELS_URL, async ({ request }) => {
                const { label_ids } = (await request.json()) as { label_ids: string[] }
                if (isFirst) {
                    isFirst = false
                    await delay(500)
                }
                onLabelsSave(label_ids)
                return HttpResponse.json({ ...issue, label_ids })
            }),
        )
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await canvas.findByRole("textbox", { name: "Issue title" })
        await openProperties(context)
        await userEvent.keyboard("l")
        await userEvent.click(await screen.findByRole("option", { name: bug?.name }))
        await userEvent.click(screen.getByRole("option", { name: frontend?.name }))

        await waitFor(() => expect(onLabelsSave).toHaveBeenCalledTimes(2), { timeout: 3000 })
        await expect(onLabelsSave).toHaveBeenLastCalledWith([bug?.label_id, frontend?.label_id])
        await userEvent.keyboard("{Escape}")
        await expect(canvas.getByRole("button", { name: /^Labels:/ })).toHaveTextContent(
            `${bug?.name}${frontend?.name}`,
        )
    },
})

export const LabelSaveFailureRollsBack = meta.story({
    render: issueAt("issue-labels-failure", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(http.put(LABELS_URL, () => HttpResponse.json({ message: "Server exploded" }, { status: 500 })))
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await canvas.findByRole("textbox", { name: "Issue title" })
        await openProperties(context)
        await userEvent.keyboard("l")
        await userEvent.click(await screen.findByRole("option", { name: bug?.name }))

        await waitFor(() => expect(screen.getByText("Server exploded")).toBeVisible())
        await userEvent.keyboard("{Escape}")
        await waitFor(() => expect(canvas.getByRole("button", { name: "Add label" })).toBeVisible())
    },
})

export const PreviousAndNextFollowTheListOrder = meta.story({
    render: issueAt("issue-neighbors", "MOB-12"),
    play: async (context) => {
        await settled(context)
        const { canvas } = context
        await waitFor(() => {
            expect(canvas.getByRole("link", { name: "Previous issue" })).toHaveAttribute(
                "href",
                "/issue-neighbors/issue/MOB-8",
            )
            expect(canvas.getByRole("link", { name: "Next issue" })).toHaveAttribute(
                "href",
                "/issue-neighbors/issue/MOB-11",
            )
        })
    },
})

export const DeleteOffersUndo = meta.story({
    render: issueAt("issue-delete", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(
            http.delete("/api/workspaces/issue-delete/projects/:projectId/issues/:issueId", () =>
                HttpResponse.json({ ...issue, deleted_at: "2026-03-01T10:00:00Z" }),
            ),
            http.post("/api/workspaces/issue-delete/projects/:projectId/issues/:issueId/restore", () =>
                HttpResponse.json(issue),
            ),
        )
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await userEvent.click(await canvas.findByRole("button", { name: "Issue actions" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }))
        await waitFor(() => expect(canvas.getByText("MOB-12 is deleted")).toBeVisible())

        await userEvent.click(await screen.findByRole("button", { name: "Undo" }))
        await expect(await canvas.findByRole("textbox", { name: "Issue title" })).toHaveValue(issue.title)
    },
})

const SUB_ISSUES_STORAGE_KEY = "denrei.issue.sub-issues"
const onCreateSubIssue = fn()
const [backlog, todo, started, done] = sampleStatuses
const childOf = (index: number, status_id?: string) => ({
    ...(sampleIssues[index] as typeof issue),
    parent_id: issue.issue_id,
    status_id: status_id ?? "",
})

export const SubIssuesFollowTheListOrder = meta.story({
    render: issueAt("issue-sub-issues", "MOB-12"),
    beforeEach({ msw }) {
        localStorage.removeItem(SUB_ISSUES_STORAGE_KEY)
        msw.use(
            http.get("/api/workspaces/:slug/projects/:projectId/issues", () =>
                HttpResponse.json([
                    issue,
                    childOf(3, done?.status_id),
                    childOf(2, started?.status_id),
                    childOf(1, todo?.status_id),
                ]),
            ),
        )
    },
    play: async (context) => {
        await settled(context)
        const group = await context.canvas.findByRole("group", { name: "Sub-issues" })
        await waitFor(() =>
            expect(
                within(group)
                    .getAllByRole("link")
                    .map((link) => link.getAttribute("href")),
            ).toEqual([
                "/issue-sub-issues/issue/MOB-11",
                "/issue-sub-issues/issue/MOB-10",
                "/issue-sub-issues/issue/MOB-9",
            ]),
        )
        await expect(await context.canvas.findByRole("img", { name: "1 of 3" })).toBeVisible()
    },
})

export const SubIssuesPromptWhenThereAreNone = meta.story({
    render: issueAt("issue-sub-issues-none", "MOB-12"),
    beforeEach() {
        localStorage.removeItem(SUB_ISSUES_STORAGE_KEY)
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("button", { name: "Add sub-issues" })).toBeVisible()
        await expect(context.canvas.queryByRole("button", { name: /^Sub-issues/ })).toBeNull()
    },
})

export const AddSubIssuesInline = meta.story({
    render: issueAt("issue-sub-issues-add", "MOB-12"),
    beforeEach({ msw }) {
        localStorage.removeItem(SUB_ISSUES_STORAGE_KEY)
        onCreateSubIssue.mockClear()
        let number = 100
        msw.use(
            http.post("/api/workspaces/:slug/projects/:projectId/issues", async ({ request }) => {
                const body = (await request.json()) as { title: string; parent_id: string }
                onCreateSubIssue(body)
                number += 1
                return HttpResponse.json({
                    ...issue,
                    ...body,
                    issue_id: `01900000-0000-7000-8000-${String(number).padStart(12, "0")}`,
                    number,
                    status_id: backlog?.status_id,
                    updated_at: new Date().toISOString(),
                })
            }),
        )
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await userEvent.click(await canvas.findByRole("button", { name: "Add sub-issues" }))
        const input = canvas.getByRole("textbox", { name: "Sub-issue title" })
        await userEvent.type(input, "Fix A{Enter}")
        await userEvent.type(input, "Fix B{Enter}")
        await userEvent.keyboard("{Escape}")

        await waitFor(() => expect(canvas.getByRole("link", { name: "Fix A" })).toBeVisible())
        await waitFor(() => expect(canvas.getByRole("link", { name: "Fix B" })).toBeVisible())
        await expect(onCreateSubIssue.mock.calls.map(([body]) => body)).toEqual([
            { title: "Fix A", type: "task", parent_id: issue.issue_id },
            { title: "Fix B", type: "task", parent_id: issue.issue_id },
        ])
        await expect(canvas.queryByRole("textbox", { name: "Sub-issue title" })).toBeNull()
    },
})

const withParent = (parent: IssueData | undefined, trashed = false) => [
    { ...issue, parent_id: parent?.issue_id ?? null },
    ...sampleIssues
        .slice(1)
        .map((other) => (other === parent && trashed ? { ...other, deleted_at: "2026-03-01T10:00:00Z" } : other)),
]
const parentIssue = sampleIssues[2] as IssueData
const newParent = sampleIssues[3] as IssueData

export const CrumbLinksToParent = meta.story({
    render: issueAt("issue-crumb", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/:slug/projects/:projectId/issues", () =>
                HttpResponse.json(withParent(parentIssue)),
            ),
        )
    },
    play: async (context) => {
        // AC-1 GIVEN a child page THEN the crumb shows the parent key linking to it (hidden while the parent is trashed).
        await settled(context)
        await expect(await context.canvas.findByRole("link", { name: "MOB-10" })).toHaveAttribute(
            "href",
            "/issue-crumb/issue/MOB-10",
        )
    },
})

export const CrumbHiddenWhileParentTrashed = meta.story({
    render: issueAt("issue-crumb-trashed", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/:slug/projects/:projectId/issues", () =>
                HttpResponse.json(withParent(parentIssue, true)),
            ),
        )
    },
    play: async (context) => {
        // AC-1 GIVEN a child page THEN the crumb shows the parent key linking to it (hidden while the parent is trashed).
        await settled(context)
        await context.canvas.findByRole("textbox", { name: "Issue title" })
        await expect(context.canvas.queryByRole("link", { name: "MOB-10" })).toBeNull()
    },
})

export const PicksAnotherParent = meta.story({
    render: issueAt("issue-parent-pick", "MOB-12"),
    beforeEach({ msw }) {
        onPatch.mockClear()
        msw.use(
            http.get("/api/workspaces/:slug/projects/:projectId/issues", () =>
                HttpResponse.json(withParent(parentIssue)),
            ),
            http.patch("/api/workspaces/issue-parent-pick/projects/:projectId/issues/:issueId", async ({ request }) => {
                const body = (await request.json()) as object
                onPatch(body)
                return HttpResponse.json({ ...issue, ...body })
            }),
        )
    },
    play: async (context) => {
        // AC-2 GIVEN the Parent row WHEN another issue is picked THEN it saves, and the old parent's section drops the child live.
        await settled(context)
        const { canvas, userEvent } = context
        await openProperties(context)
        await userEvent.click(await canvas.findByRole("button", { name: /^MOB-10 / }))
        await userEvent.click(await screen.findByRole("option", { name: /^MOB-9 / }))
        await waitFor(() => expect(onPatch).toHaveBeenCalledWith({ parent_id: newParent.issue_id }))
        await waitFor(() => expect(canvas.getByRole("link", { name: "MOB-9" })).toBeVisible())
        await expect(canvas.queryByRole("link", { name: "MOB-10" })).toBeNull()
    },
})

const deletedIssue = { ...issue, deleted_at: "2026-03-01T10:00:00Z" }
const deletedHandlers = () => [
    http.get("/api/workspaces/:slug/projects/:projectId/issues", () => HttpResponse.json([deletedIssue])),
    http.get("/api/workspaces/:slug/projects/:projectId/statuses", () => HttpResponse.json(sampleStatuses)),
    http.post("/api/workspaces/:slug/projects/:projectId/issues/:issueId/restore", () => HttpResponse.json(issue)),
]

export const DeletedIssueCanBeRestored = meta.story({
    render: issueAt("issue-deleted", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(...deletedHandlers())
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await waitFor(() => expect(canvas.getByText("MOB-12 is deleted")).toBeVisible())

        await userEvent.click(canvas.getByRole("button", { name: "Restore" }))
        await expect(await canvas.findByRole("textbox", { name: "Issue title" })).toHaveValue(issue.title)
    },
})

export const DeletedMobile = meta.story({
    render: issueAt("issue-deleted-mobile", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(...deletedHandlers())
    },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const DeletedDark = meta.story({
    render: issueAt("issue-deleted-dark", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(...deletedHandlers())
    },
    globals: { theme: "dark" },
})

export const Loading = meta.story({
    render: issueAt("issue-loading", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/:slug/projects/:projectId/issues", async () => {
                await delay("infinite")
                return HttpResponse.json([])
            }),
        )
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("status", { name: "Loading issue" })).toBeVisible()
    },
})

export const UnknownKeyIsNotFound = meta.story({
    render: issueAt("issue-missing", "MOB-999"),
    beforeEach({ msw }) {
        msw.use(http.get("/api/workspaces/:slug/issues/:key", () => new HttpResponse(null, { status: 404 })))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findAllByText("Issue not found")).toHaveLength(2)
    },
})

const rekeyedProjects = sampleProjects.map((project) => (project === mobile ? { ...project, key: "APP" } : project))
const rekeyedHandlers = () => [
    http.get("/api/workspaces/:slug/projects", () => HttpResponse.json(rekeyedProjects)),
    http.get("/api/workspaces/:slug/issues/:key", () => new HttpResponse(null, { status: 404 })),
]

export const OldKeyAfterAKeyChangeIsNotFound = meta.story({
    render: issueAt("issue-old-key", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(...rekeyedHandlers())
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findAllByText("Issue not found")).toHaveLength(2)
    },
})

export const NewKeyAfterAKeyChangeWorks = meta.story({
    render: issueAt("issue-new-key", "APP-12"),
    beforeEach({ msw }) {
        msw.use(...rekeyedHandlers())
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("textbox", { name: "Issue title" })).toHaveValue(issue.title)
        await expect(context.canvas.getAllByText("APP-12").length).toBeGreaterThan(0)
    },
})

function KeySwitcher() {
    const [key, setKey] = useState("MOB-999")
    return (
        <WithQueryClient>
            <button type="button" onClick={() => setKey("MOB-500")}>
                Go to MOB-500
            </button>
            <PanelFrame>
                <IssuePage
                    workspace="issue-switch"
                    issueKey={key}
                    viewer={{ user_id: sampleUser.user_id, role: "owner" }}
                />
            </PanelFrame>
        </WithQueryClient>
    )
}

export const NotFoundDoesNotStickToTheNextIssue = meta.story({
    render: () => <KeySwitcher />,
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/:slug/issues/MOB-999", () => new HttpResponse(null, { status: 404 })),
            http.get("/api/workspaces/:slug/issues/MOB-500", async () => {
                await delay(500)
                return HttpResponse.json({ ...issue, issue_id: "01900000-0000-7000-8000-000000000500", number: 500 })
            }),
        )
    },
    play: async ({ canvas, userEvent }) => {
        await expect((await canvas.findAllByText("Issue not found")).length).toBeGreaterThan(0)

        await userEvent.click(canvas.getByRole("button", { name: "Go to MOB-500" }))

        await waitFor(() => expect(canvas.getByRole("status", { name: "Loading issue" })).toBeVisible())
        await expect(canvas.queryByText("Issue not found")).toBeNull()
    },
})

export const LongTitleAndDescription = meta.story({
    render: issueAt("issue-long", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/:slug/projects/:projectId/issues", () =>
                HttpResponse.json([
                    {
                        ...issue,
                        title: "Checkout fails when the cart holds more than twenty items and the shipping address includes a very long second line that wraps onto many lines of the title",
                        description: `${"A paragraph that keeps going. ".repeat(80)}\n\n${"x".repeat(200)}`,
                    },
                ]),
            ),
            http.get("/api/workspaces/:slug/projects/:projectId/statuses", () => HttpResponse.json(sampleStatuses)),
        )
    },
})

export const LongTitleMobile = meta.story({
    ...LongTitleAndDescription.input,
    render: issueAt("issue-long-mobile", "MOB-12"),
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: async (context) => {
        await settled(context)
        await expectCurrentCrumbVisible(context)
    },
})

export const Mobile = meta.story({
    render: issueAt("issue-mobile", "MOB-12"),
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: async (context) => {
        await settled(context)
        await context.canvas.findByLabelText("Issue title")
        await context.userEvent.keyboard("s")
        const search = await screen.findByPlaceholderText("Change status…")
        await expect(search.closest('[data-slot="dialog-content"]')).not.toBeNull()
    },
})

export const Dark = meta.story({ render: issueAt("issue-dark", "MOB-12"), globals: { theme: "dark" } })

export const WithoutTheShell = meta.story({
    render: () => (
        <WithQueryClient>
            <PanelFrame>
                <IssuePage
                    workspace="issue-bare"
                    issueKey="MOB-12"
                    viewer={{ user_id: sampleUser.user_id, role: "owner" }}
                />
            </PanelFrame>
        </WithQueryClient>
    ),
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByRole("textbox", { name: "Issue title" })).toBeVisible())
    },
})

const feedPath = "/api/workspaces/:slug/projects/:projectId/issues/:issueId/comments"
const grace = sampleMembers[1]
const referenced = sampleIssues[3]

async function typeComment({ canvas, userEvent }: Pick<PlayContext, "canvas" | "userEvent">) {
    const editor = await canvas.findByRole("textbox", { name: "Comment" })
    await userEvent.type(editor, "Ping @Gra{Enter} about #MOB-9{Enter}")
    await userEvent.click(await canvas.findByRole("button", { name: "Send" }))
    return editor
}

// GIVEN the comment box
// WHEN text with @Grace and #MOB-9 is submitted
// THEN the comment shows the person and issue chips, and the box clears
export const PostsComment = meta.story({
    render: issueAt("issue-comment", "MOB-12"),
    beforeEach({ msw }) {
        onPatch.mockClear()
        msw.use(
            http.post(feedPath, async ({ request }) => {
                const { body } = (await request.json()) as { body: string }
                onPatch(body)
                return HttpResponse.json({ ...sampleComments[1], body, reactions: {} }, { status: 201 })
            }),
        )
    },
    play: async (context) => {
        await settled(context)
        const editor = await typeComment(context)
        const feed = await context.canvas.findByRole("region", { name: "Activity" })
        await waitFor(() => expect(within(feed).getByText(new RegExp(grace?.name ?? ""))).toBeVisible())
        await waitFor(() => expect(within(feed).getByText(referenced?.title ?? "")).toBeVisible())
        await waitFor(() => expect(editor).toHaveTextContent(""))
        await expect(onPatch).toHaveBeenCalledWith(
            expect.stringMatching(/^Ping \[\[user:.+\]\]\s+about \[\[issue:.+\]\]/),
        )
    },
})

// GIVEN the API fails on post
// THEN the text stays and an error toast shows
export const PostFailureKeepsText = meta.story({
    render: issueAt("issue-comment-fail", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(http.post(feedPath, () => HttpResponse.json({ message: "The server broke" }, { status: 500 })))
    },
    play: async (context) => {
        await settled(context)
        const editor = await typeComment(context)
        await waitFor(() => expect(screen.getByText("The server broke")).toBeVisible())
        await expect(editor).toHaveTextContent("Ping")
    },
})

const postedBodies = fn()

// GIVEN a thread
// WHEN a reply is sent
// THEN the request carries the parent id and the reply shows in the thread
export const PostsReply = meta.story({
    render: issueAt("issue-reply", "MOB-12"),
    beforeEach({ msw }) {
        postedBodies.mockClear()
        msw.use(
            http.get(feedPath, () => HttpResponse.json(sampleComments)),
            http.post(feedPath, async ({ request }) => {
                const posted = (await request.json()) as { body: string; parent_id: string }
                postedBodies(posted)
                return HttpResponse.json(
                    { ...sampleComments[2], comment_id: "reply-new", body: posted.body, parent_id: posted.parent_id },
                    { status: 201 },
                )
            }),
        )
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        const feed = await canvas.findByRole("region", { name: "Activity" })
        await userEvent.click((await within(feed).findAllByRole("button", { name: "Reply" }))[0] as HTMLElement)
        await userEvent.type(
            (await within(feed).findAllByRole("textbox", { name: "Comment" }))[0] as HTMLElement,
            "On it",
        )
        await userEvent.click((await within(feed).findAllByRole("button", { name: "Send" }))[0] as HTMLElement)
        await waitFor(() =>
            expect(postedBodies).toHaveBeenCalledWith({
                body: "On it",
                parent_id: sampleComments[0]?.comment_id,
                file_ids: [],
            }),
        )
    },
})

// GIVEN a thread
// WHEN Reply is clicked and a hotkey letter is typed before and after the editor loads
// THEN no picker opens and the reply editor holds the focus and the later letter
export const TypingRightAfterReplyGoesToTheReply = meta.story({
    render: issueAt("issue-reply-typing", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(http.get(feedPath, () => HttpResponse.json(sampleComments)))
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        const feed = await canvas.findByRole("region", { name: "Activity" })
        await userEvent.click((await within(feed).findAllByRole("button", { name: "Reply" }))[0] as HTMLElement)
        await userEvent.keyboard("l")
        await expect(screen.queryByPlaceholderText("Change labels…")).toBeNull()
        const reply = (await within(feed).findAllByRole("textbox", { name: "Comment" }))[0] as HTMLElement
        await waitFor(() => expect(reply).toHaveFocus())
        await userEvent.keyboard("m")
        await expect(reply).toHaveTextContent("m")
        await expect(screen.queryByPlaceholderText("Change labels…")).toBeNull()
    },
})

// GIVEN a picked file
// WHEN the comment is sent
// THEN the request carries its file id
export const PostsFileIds = meta.story({
    render: issueAt("issue-files", "MOB-12"),
    beforeEach({ msw }) {
        postedBodies.mockClear()
        msw.use(
            http.post("/api/workspaces/:slug/uploads", () =>
                HttpResponse.json({
                    path: "p/shot.png",
                    upload: { url: "https://files.test/put", method: "PUT", headers: {} },
                }),
            ),
            http.put("https://files.test/put", () => new HttpResponse(null, { status: 200 })),
            http.post("/api/workspaces/:slug/files", () =>
                HttpResponse.json({ file_id: "file-1", name: "shot.png", mime: "image/png", size: 1 }, { status: 201 }),
            ),
            http.post(feedPath, async ({ request }) => {
                const posted = (await request.json()) as { body: string }
                postedBodies(posted)
                return HttpResponse.json({ ...sampleComments[1], body: posted.body }, { status: 201 })
            }),
        )
    },
    play: async (context) => {
        await settled(context)
        const { canvas, canvasElement, userEvent } = context
        await canvas.findByRole("button", { name: "Attach files" })
        const input = canvasElement.querySelector<HTMLInputElement>("input[type=file]")
        await userEvent.upload(input as HTMLInputElement, new File(["x"], "shot.png", { type: "image/png" }))
        await canvas.findByRole("button", { name: "Remove shot.png" })
        await userEvent.type(await canvas.findByRole("textbox", { name: "Comment" }), "See attached")
        const send = canvas.getByRole("button", { name: "Send" })
        await waitFor(() => expect(send).toBeEnabled())
        await userEvent.click(send)
        await waitFor(() => expect(postedBodies).toHaveBeenCalledWith({ body: "See attached", file_ids: ["file-1"] }))
    },
})

const EPIC_ERROR = "This epic does not belong to the project."

export const EpicRejectedByTheApi = meta.story({
    render: issueAt("issue-epic-422", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/:slug/projects/:projectId/epics", () => HttpResponse.json(sampleEpics)),
            http.patch("/api/workspaces/issue-epic-422/projects/:projectId/issues/:issueId", () =>
                HttpResponse.json({ message: EPIC_ERROR }, { status: 422 }),
            ),
        )
    },
    play: async (context) => {
        // GIVEN the API answers 422 for an epic WHEN it is picked THEN the page shows the message and the Epic row keeps its saved value
        await settled(context)
        const { canvas, userEvent } = context
        await openProperties(context)
        await userEvent.click(await canvas.findByRole("button", { name: "No epic" }))
        await userEvent.click(await screen.findByRole("option", { name: /Offline sync/ }))
        await expect(await screen.findByText(EPIC_ERROR)).toBeVisible()
        await waitFor(() => expect(canvas.getByRole("button", { name: "No epic" })).toBeVisible())
    },
})

export const InAnEpic = meta.story({
    render: issueAt("issue-epic-set", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/:slug/projects/:projectId/epics", () => HttpResponse.json(sampleEpics)),
            http.get("/api/workspaces/:slug/projects/:projectId/issues", () =>
                HttpResponse.json([{ ...issue, epic_id: "e1" }, ...sampleIssues.slice(1)]),
            ),
        )
    },
    play: async (context) => {
        // GIVEN an issue in an epic THEN the Epic row shows its title and links to the epic page
        await settled(context)
        await openProperties(context)
        await expect(await context.canvas.findByRole("link", { name: "Open epic" })).toHaveAttribute(
            "href",
            "/issue-epic-set/projects/MOB/epics/e1",
        )
    },
})

let isServerUp = false

export const RenameKeptWhenOfflineThenSaved = meta.story({
    render: issueAt("issue-rename-offline", "MOB-12"),
    beforeEach({ msw }) {
        isServerUp = false
        msw.use(
            http.patch(
                "/api/workspaces/issue-rename-offline/projects/:projectId/issues/:issueId",
                async ({ request }) =>
                    isServerUp
                        ? HttpResponse.json({ ...issue, ...((await request.json()) as object) })
                        : HttpResponse.error(),
            ),
        )
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        const title = await canvas.findByRole("textbox", { name: "Issue title" })
        await userEvent.clear(title)
        await userEvent.type(title, "Renamed while offline")
        await userEvent.tab()
        await expect(await screen.findByText(/Could not reach the server/)).toBeVisible()
        await expect(title).toHaveValue("Renamed while offline")

        isServerUp = true
        window.dispatchEvent(new Event("online"))
        await waitFor(() => expect(screen.queryByText(/Could not reach the server/)).toBeNull())
        await expect(title).toHaveValue("Renamed while offline")
    },
})

export const LongUnbrokenTitleMobile = meta.story({
    render: issueAt("issue-long-title", "MOB-12"),
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        const title = await canvas.findByRole("textbox", { name: "Issue title" })
        await userEvent.clear(title)
        await userEvent.click(title)
        await userEvent.paste("L".repeat(255))
        await expect(title.getBoundingClientRect().width).toBeLessThanOrEqual(
            (title.closest("article") as HTMLElement).clientWidth,
        )
    },
})

const CRITERIA_PATH = "/api/workspaces/:slug/projects/:projectId/issues/:issueId/criteria"
const PATCH_DELAY_MS = 200
const onCriteria = fn()
let criteriaClient: { send: (data: string) => void } | undefined
let liveApi: ReturnType<typeof criteriaApi> | undefined

const insertAt = (list: CriterionData[], index: number, item: CriterionData) => [
    ...list.slice(0, index),
    item,
    ...list.slice(index),
]

type CriteriaApiOptions = { criteria?: CriterionData[]; failPatch?: boolean }

function criteriaApi({ criteria: initial = sampleCriteria, failPatch = false }: CriteriaApiOptions = {}) {
    let criteria = initial.map((criterion) => ({ ...criterion }))
    const view = () => ({ issue_id: issue.issue_id, criteria })
    return {
        view,
        setStatus(criterion_id: string, status: CriterionData["status"]) {
            criteria = criteria.map((criterion) =>
                criterion.criterion_id === criterion_id ? { ...criterion, status } : criterion,
            )
        },
        handlers: [
            liveSocket.addEventListener("connection", ({ client }) => {
                criteriaClient = client
            }),
            http.get(CRITERIA_PATH, () => HttpResponse.json(view())),
            http.post(CRITERIA_PATH, async ({ request }) => {
                const body = (await request.json()) as {
                    text: string
                    status?: CriterionData["status"]
                    position?: number
                }
                onCriteria("POST", body)
                const added = { criterion_id: crypto.randomUUID(), text: body.text, status: body.status ?? "open" }
                criteria = insertAt(criteria, body.position ?? criteria.length, added)
                return HttpResponse.json(view(), { status: 201 })
            }),
            http.patch(`${CRITERIA_PATH}/:criterionId`, async ({ params, request }) => {
                const body = (await request.json()) as { status?: CriterionData["status"]; position?: number }
                onCriteria("PATCH", body)
                await delay(PATCH_DELAY_MS)
                if (failPatch)
                    return HttpResponse.json({ message: "The criterion could not be saved" }, { status: 500 })
                const current = criteria.find((criterion) => criterion.criterion_id === params.criterionId)
                if (!current) return new HttpResponse(null, { status: 404 })
                const changed = { ...current, status: body.status ?? current.status }
                criteria = criteria.map((criterion) => (criterion === current ? changed : criterion))
                if (body.position !== undefined)
                    criteria = insertAt(
                        criteria.filter((criterion) => criterion !== changed),
                        body.position,
                        changed,
                    )
                return HttpResponse.json(view())
            }),
            http.delete(`${CRITERIA_PATH}/:criterionId`, ({ params }) => {
                onCriteria("DELETE", params.criterionId)
                criteria = criteria.filter((criterion) => criterion.criterion_id !== params.criterionId)
                return new HttpResponse(null, { status: 204 })
            }),
        ],
    }
}

const criteriaRow = (criterion_id: string) =>
    document.querySelector<HTMLElement>(`[data-criterion-id="${criterion_id}"]`) as HTMLElement

const [openCriterion, passedCriterion, failedCriterion, lastCriterion] = sampleCriteria as [
    CriterionData,
    CriterionData,
    CriterionData,
    CriterionData,
]

async function criteriaLoaded({ canvas }: Pick<PlayContext, "canvas">) {
    await canvas.findByRole("group", { name: "Acceptance criteria" })
}

// GIVEN an issue with criteria
// WHEN V, X and Alt+ArrowUp are pressed on focused rows, then V and O in a row
// THEN each sends its PATCH and the glyph changes before the response
export const CriteriaKeyboard = meta.story({
    render: issueAt("criteria-keyboard", "MOB-12"),
    beforeEach({ msw }) {
        onCriteria.mockClear()
        msw.use(...criteriaApi().handlers)
    },
    play: async (context) => {
        await settled(context)
        const { userEvent } = context
        await criteriaLoaded(context)

        criteriaRow(openCriterion.criterion_id).focus()
        await userEvent.keyboard("v")
        await within(criteriaRow(openCriterion.criterion_id)).findByRole(
            "button",
            { name: "Mark open" },
            { timeout: PATCH_DELAY_MS },
        )
        await waitFor(() => expect(onCriteria).toHaveBeenCalledWith("PATCH", { status: "passed" }))

        await userEvent.keyboard("{ArrowDown}")
        await waitFor(() => expect(criteriaRow(passedCriterion.criterion_id)).toHaveFocus())
        await userEvent.keyboard("x")
        await within(criteriaRow(passedCriterion.criterion_id)).findByRole(
            "button",
            { name: "Mark passed" },
            { timeout: PATCH_DELAY_MS },
        )
        await waitFor(() => expect(onCriteria).toHaveBeenCalledWith("PATCH", { status: "failed" }))

        await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}")
        await waitFor(() => expect(onCriteria).toHaveBeenCalledWith("PATCH", { position: 0 }))
        await waitFor(() => expect(criteriaRow(passedCriterion.criterion_id)).toHaveFocus())
        await waitFor(() =>
            expect(document.querySelector("[data-criterion-id]")).toBe(criteriaRow(passedCriterion.criterion_id)),
        )

        onCriteria.mockClear()
        criteriaRow(lastCriterion.criterion_id).focus()
        await userEvent.keyboard("v")
        await within(criteriaRow(lastCriterion.criterion_id)).findByRole("button", { name: "Mark open" })
        await userEvent.keyboard("o")
        await waitFor(() => expect(onCriteria).toHaveBeenCalledTimes(2))
        await expect(onCriteria).toHaveBeenNthCalledWith(1, "PATCH", { status: "passed" })
        await expect(onCriteria).toHaveBeenNthCalledWith(2, "PATCH", { status: "open" })
    },
})

// GIVEN a focused criterion row
// WHEN Enter is pressed on its menu button
// THEN the menu opens and no edit starts
export const CriteriaEnterOnMenuButton = meta.story({
    render: issueAt("criteria-menu-enter", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(...criteriaApi().handlers)
    },
    play: async (context) => {
        await settled(context)
        await criteriaLoaded(context)
        const menuButton = within(criteriaRow(openCriterion.criterion_id)).getByRole("button", {
            name: "Criterion actions",
        })
        menuButton.focus()
        await context.userEvent.keyboard("{Enter}")
        await screen.findByRole("menu")
        await expect(context.canvas.queryByRole("textbox", { name: "Criterion text" })).toBeNull()
    },
})

// GIVEN a focused criterion row
// WHEN the command menu is opened, "failed" typed and Enter pressed
// THEN "Mark criterion failed" is listed under "Criterion" without an icon and sends the PATCH
export const CriteriaCommandMenu = meta.story({
    render: issueAt("criteria-command-menu", "MOB-12"),
    beforeEach({ msw }) {
        onCriteria.mockClear()
        msw.use(...criteriaApi().handlers)
    },
    play: async (context) => {
        await settled(context)
        await criteriaLoaded(context)
        criteriaRow(openCriterion.criterion_id).focus()
        await context.userEvent.keyboard("{Control>}k{/Control}")
        await context.userEvent.type(await screen.findByRole("combobox"), "failed")
        const option = await screen.findByRole("option", { name: /^Mark criterion failed/ })
        await expect(option.querySelector("svg:not(.lucide-check)")).toBeNull()
        await expect(option.closest("[cmdk-group]")?.querySelector("[cmdk-group-heading]")).toHaveTextContent(
            "Criterion",
        )
        await context.userEvent.keyboard("{Enter}")
        await waitFor(() => expect(onCriteria).toHaveBeenCalledWith("PATCH", { status: "failed" }))
    },
})

// GIVEN an issue without criteria
// WHEN "Add criterion" runs from the command menu and a text is typed
// THEN the add field has focus, the POST is sent and the row appears
export const CriteriaAdd = meta.story({
    render: issueAt("criteria-add", "MOB-12"),
    beforeEach({ msw }) {
        onCriteria.mockClear()
        msw.use(...criteriaApi({ criteria: [] }).handlers)
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await canvas.findByRole("button", { name: "Add acceptance criteria" })
        await userEvent.keyboard("{Control>}k{/Control}")
        await userEvent.type(await screen.findByRole("combobox"), "Add criterion")
        await userEvent.keyboard("{Enter}")
        const field = await canvas.findByRole("textbox", { name: "New criterion" })
        await waitFor(() => expect(field).toHaveFocus())
        await userEvent.keyboard("Works offline{Enter}")
        await waitFor(() => expect(onCriteria).toHaveBeenCalledWith("POST", { text: "Works offline" }))
        await expect(await canvas.findByText("Works offline")).toBeVisible()
    },
})

// GIVEN the server rejects a criterion change
// WHEN V is pressed on an open row
// THEN the glyph returns to open and a toast shows the server message
export const CriteriaSaveFails = meta.story({
    render: issueAt("criteria-save-fails", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(...criteriaApi({ failPatch: true }).handlers)
    },
    play: async (context) => {
        await settled(context)
        await criteriaLoaded(context)
        criteriaRow(openCriterion.criterion_id).focus()
        await context.userEvent.keyboard("v")
        await expect(await screen.findByText("The criterion could not be saved")).toBeVisible()
        await waitFor(() =>
            expect(
                within(criteriaRow(openCriterion.criterion_id)).getByRole("button", { name: "Mark passed" }),
            ).toBeVisible(),
        )
    },
})

// GIVEN the network drops after the criteria load
// WHEN V is pressed on an open row
// THEN the glyph returns to open although the refetch fails too
export const CriteriaSaveOffline = meta.story({
    render: issueAt("criteria-save-offline", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(...criteriaApi().handlers)
    },
    play: async (context) => {
        await settled(context)
        await criteriaLoaded(context)
        context.msw.use(
            http.patch(`${CRITERIA_PATH}/:criterionId`, () => HttpResponse.error()),
            http.get(CRITERIA_PATH, () => HttpResponse.error()),
        )
        criteriaRow(openCriterion.criterion_id).focus()
        await context.userEvent.keyboard("v")
        await waitFor(() =>
            expect(
                within(criteriaRow(openCriterion.criterion_id)).getByRole("button", { name: "Mark passed" }),
            ).toBeVisible(),
        )
    },
})

// GIVEN the network drops after the criteria load
// WHEN Mod+Backspace deletes the criterion in row 2
// THEN the row comes back and keeps the focus
export const CriteriaDeleteOffline = meta.story({
    render: issueAt("criteria-delete-offline", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(...criteriaApi().handlers)
    },
    play: async (context) => {
        await settled(context)
        await criteriaLoaded(context)
        context.msw.use(
            http.delete(`${CRITERIA_PATH}/:criterionId`, () => HttpResponse.error()),
            http.get(CRITERIA_PATH, () => HttpResponse.error()),
        )
        criteriaRow(passedCriterion.criterion_id).focus()
        await context.userEvent.keyboard("{Control>}{Backspace}{/Control}")
        await waitFor(() => expect(criteriaRow(passedCriterion.criterion_id)).toHaveFocus())
    },
})

// GIVEN a failed criterion in row 2
// WHEN Mod+Backspace deletes it and Undo is pressed in the toast
// THEN DELETE is sent and Undo posts the text, status and position back
export const CriteriaDeleteUndo = meta.story({
    render: issueAt("criteria-delete-undo", "MOB-12"),
    beforeEach({ msw }) {
        onCriteria.mockClear()
        msw.use(...criteriaApi({ criteria: [openCriterion, failedCriterion, passedCriterion, lastCriterion] }).handlers)
    },
    play: async (context) => {
        await settled(context)
        await criteriaLoaded(context)
        criteriaRow(failedCriterion.criterion_id).focus()
        await context.userEvent.keyboard("{Control>}{Backspace}{/Control}")
        await waitFor(() => expect(onCriteria).toHaveBeenCalledWith("DELETE", failedCriterion.criterion_id))
        await expect(await screen.findByText("Criterion deleted")).toBeVisible()
        await context.userEvent.click(await screen.findByRole("button", { name: "Undo" }))
        await waitFor(() =>
            expect(onCriteria).toHaveBeenCalledWith("POST", {
                text: failedCriterion.text,
                status: "failed",
                position: 1,
            }),
        )
    },
})

// GIVEN the page shows criteria
// WHEN the socket pushes the criteria model for the issue
// THEN the new status shows without a reload
export const CriteriaLive = meta.story({
    render: issueAt("criteria-live", "MOB-12"),
    beforeEach({ msw }) {
        criteriaClient = undefined
        const api = criteriaApi()
        msw.use(...api.handlers)
        liveApi = api
    },
    play: async (context) => {
        await settled(context)
        await criteriaLoaded(context)
        await waitFor(() => expect(criteriaClient).toBeDefined())
        liveApi?.setStatus(openCriterion.criterion_id, "passed")
        criteriaClient?.send(
            JSON.stringify({
                v: 1,
                type: "delta",
                sync_id: 1,
                changes: [{ model: "acceptance_criteria", id: issue.issue_id, action: "U", data: liveApi?.view() }],
            }),
        )
        await waitFor(() =>
            expect(
                within(criteriaRow(openCriterion.criterion_id)).getByRole("button", { name: "Mark open" }),
            ).toBeVisible(),
        )
    },
})
