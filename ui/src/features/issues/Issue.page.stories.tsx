import type { StoryContext } from "@storybook/react-vite"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { delay, HttpResponse, http } from "msw"
import { type ReactNode, useState } from "react"
import { fn } from "storybook/test"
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
import { AppAt, PanelFrame, screen as screenParameters } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { sampleIssueEnvironments } from "../environments/environments-sample"
import type { CriterionData } from "./IssueCriteria"
import { IssuePage } from "./IssuePage"
import type { IssueSessionData } from "./issue-sessions-data"
import type { IssueData } from "./issues-data"

type PlayContext = StoryContext
const issue = sampleIssue
const richIssues = () => [{ ...issue, description: sampleRichDescription }, ...sampleIssues.slice(1)]
const savesEcho = () =>
    http.patch("/api/workspaces/:slug/projects/:projectId/issues/:issueId", async ({ request }) =>
        HttpResponse.json({ ...issue, ...((await request.json()) as object) }),
    )
const mobile = sampleProjects[1]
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

const meta = preview.meta({
    title: "Pages/Issues/Issue",
    parameters: screenParameters,
    beforeEach: () => closeOverlay,
})

export const ShortcutSheetOnTheIssue = meta.story({
    render: issueAt("issue-shortcuts", "MOB-12"),
})

export const Default = meta.story({
    render: issueAt("issue-default", "MOB-12"),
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
})

// GIVEN the issue page WHEN the command menu opens THEN it offers every global "New" command
export const NewCommandsOnTheIssuePage = meta.story({
    render: issueAt("issue-new-commands", "MOB-12"),
})

export const CommandMenuListsIssueCommands = meta.story({
    render: issueAt("issue-command-list", "MOB-12"),
})

export const ShortcutSheetListsPropertyKeys = meta.story({
    render: issueAt("issue-shortcuts", "MOB-12"),
})

export const StatusKeyOpensOnePicker = meta.story({
    render: issueAt("issue-status-key", "MOB-12"),
})

export const StatusKeyOnMobileOpensCentered = meta.story({
    render: issueAt("issue-status-key-mobile", "MOB-12"),
    beforeEach() {
        localStorage.removeItem("denrei.issue.properties")
    },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

// GIVEN a comment draft with an @mention and focus on the status button after its picker closed
// WHEN Control+K is pressed THEN the command menu opens
export const CommandMenuOpensWithAMentionDraft = meta.story({
    render: issueAt("issue-menu-mention-draft", "MOB-12"),
})

export const KeyRightAfterClosingAPickerStillWorks = meta.story({
    render: issueAt("issue-key-after-close", "MOB-12"),
})

export const HeaderMenuRunsCommands = meta.story({
    render: issueAt("issue-header-menu", "MOB-12"),
    ...savesPatchesTo("issue-header-menu"),
})

export const HeaderMenuSeparatesDeleteAndGroups = meta.story({
    render: issueAt("issue-header-menu-groups", "MOB-12"),
})

export const HeaderMenuSeparatesNeighborsWithoutPrevious = meta.story({
    render: issueAt("issue-header-menu-first", "MOB-4"),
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
})

export const TypingInTheDescriptionOpensNoPicker = meta.story({
    render: issueAt("issue-description-keys", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(savesEcho())
    },
})

export const EscapeClosesOnlyTheMentionPicker = meta.story({
    render: issueAt("issue-description-escape", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(savesEcho())
    },
})

export const RichDescription = meta.story({
    render: issueAt("issue-rich", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(http.get("/api/workspaces/:slug/projects/:projectId/issues", () => HttpResponse.json(richIssues())))
    },
})

const pullRequest = (number: number, state: string, checks: string | null, code_host_state = "active") => ({
    pull_request_id: `pr-${number}`,
    state,
    checks,
    path: "acme/mobile",
    number,
    title: "MOB-12 Retry the card payment once before asking for a new card",
    link: `https://github.com/acme/mobile/pull/${number}`,
    code_host_state,
})

export const WithPullRequests = meta.story({
    render: issueAt("issue-pull-requests", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/:slug/issues/:key/pull-requests", () =>
                HttpResponse.json({
                    issue_id: issue.issue_id,
                    pull_requests: [
                        pullRequest(88, "open", "passing"),
                        pullRequest(91, "draft", "running"),
                        pullRequest(72, "merged", "failing", "disconnected"),
                    ],
                }),
            ),
        )
    },
})

export const WithEnvironments = meta.story({
    render: issueAt("issue-environments", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/:slug/issues/:key/environments", () =>
                HttpResponse.json(sampleIssueEnvironments),
            ),
        )
    },
})

const agentSession = (session_id: string, name: string, changes: Partial<IssueSessionData>) => ({
    session_id,
    status: "idle",
    agent: { user_id: session_id, name },
    runner: { runner_id: "runner-1", name: "laptop", is_online: true },
    since: new Date().toISOString(),
    question: null,
    is_waiting: false,
    can_run_again: false,
    ...changes,
})
const withSessions = (slug: string, sessions: ReturnType<typeof agentSession>[]) => ({
    render: issueAt(slug, "MOB-12"),
    beforeEach({ msw }: Pick<PlayContext, "msw">) {
        msw.use(
            http.get("/api/workspaces/:slug/issues/:key/agents", () => HttpResponse.json(sessions)),
            http.get("/api/workspaces/:slug/issues/:key/pull-requests", () =>
                HttpResponse.json({ issue_id: issue.issue_id, pull_requests: [pullRequest(88, "open", "passing")] }),
            ),
            http.post("/api/workspaces/:slug/sessions/:sessionId/run-again", () =>
                HttpResponse.json({ message: "There is nothing to run again." }, { status: 409 }),
            ),
        )
    },
})
const asked = agentSession("claude", "Claude Code", {
    question: "Should the retry also cover saved cards, or only new ones?",
})

export const WithASession = meta.story(withSessions("issue-session", [asked]))
export const WithAFailedSession = meta.story(
    withSessions("issue-session-failed", [
        agentSession("claude", "Claude Code", { status: "error", can_run_again: true }),
    ]),
)
export const WithTwoSessions = meta.story(
    withSessions("issue-sessions", [asked, agentSession("codex", "Codex", { status: "running" })]),
)
export const WithASessionMobile = meta.story({
    ...WithASession.input,
    globals: { viewport: { value: "mobile1", isRotated: false } },
})
export const WithAFailedSessionMobile = meta.story({
    ...WithAFailedSession.input,
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

const EVIDENCE_PULL_REQUEST = "https://github.com/acme/mobile/pull/88"
const EVIDENCE_PREVIEW = "https://pr-88.preview.example.com"
const EVIDENCE_IMAGE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400"><rect width="640" height="400" fill="#6366f1"/></svg>')}`
const evidenceCriteria: CriterionData[] = [
    {
        criterion_id: "evidence-pull-request",
        text: "A failed payment is retried once",
        status: "passed",
        evidence_url: EVIDENCE_PULL_REQUEST,
        evidence_note: "The new test payment_retries_once covers it.",
    },
    {
        criterion_id: "evidence-preview",
        text: "The cart keeps its items after a failed payment",
        status: "passed",
        evidence_url: `${EVIDENCE_PREVIEW}/cart`,
    },
    {
        criterion_id: "evidence-file",
        text: "The error message fits on a phone",
        status: "passed",
        evidence_reference_id: "evidence-screenshot",
    },
    { criterion_id: "evidence-open", text: "The support team gets a message", status: "open" },
]

export const WithEvidence = meta.story({
    render: issueAt("issue-evidence", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/issue-evidence/projects/:projectId/issues/:issueId/criteria", () =>
                HttpResponse.json({ issue_id: issue.issue_id, criteria: evidenceCriteria }),
            ),
            http.get("/api/workspaces/issue-evidence/issues/:key/pull-requests", () =>
                HttpResponse.json({ issue_id: issue.issue_id, pull_requests: [pullRequest(88, "open", "failing")] }),
            ),
            http.get("/api/workspaces/issue-evidence/issues/:key/environments", () =>
                HttpResponse.json(
                    sampleIssueEnvironments.slice(0, 1).map((environment) => ({
                        ...environment,
                        url: EVIDENCE_PREVIEW,
                        pull_request_url: EVIDENCE_PULL_REQUEST,
                    })),
                ),
            ),
            http.get("/api/workspaces/issue-evidence/projects/:projectId/issues/:issueId/references", () =>
                HttpResponse.json({
                    issue_id: issue.issue_id,
                    references: [
                        {
                            reference_id: "evidence-screenshot",
                            file_id: "evidence-file",
                            url: null,
                            name: "Checkout error, 375 px, dark.png",
                            kind: "image",
                            summary: "",
                            added_by: sampleUser.user_id,
                        },
                    ],
                }),
            ),
            http.get("/api/workspaces/issue-evidence/files/:fileId", () =>
                HttpResponse.json({
                    file_id: "evidence-file",
                    name: "Checkout error, 375 px, dark.png",
                    mime: "image/png",
                    size: 1024,
                    url: EVIDENCE_IMAGE,
                }),
            ),
        )
    },
})

export const WithEvidenceMobile = meta.story({
    ...WithEvidence.input,
    globals: { viewport: { value: "mobile1", isRotated: false } },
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
})

export const LiveUpdateWaitsForTheDraft = meta.story({
    render: issueAt("issue-description-live", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(savesEcho())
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
})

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
})

export const LabelSaveFailureRollsBack = meta.story({
    render: issueAt("issue-labels-failure", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(http.put(LABELS_URL, () => HttpResponse.json({ message: "Server exploded" }, { status: 500 })))
    },
})

export const PreviousAndNextFollowTheListOrder = meta.story({
    render: issueAt("issue-neighbors", "MOB-12"),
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
})

export const SubIssuesPromptWhenThereAreNone = meta.story({
    render: issueAt("issue-sub-issues-none", "MOB-12"),
    beforeEach() {
        localStorage.removeItem(SUB_ISSUES_STORAGE_KEY)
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
})

const withParent = (parent: IssueData | undefined, trashed = false) => [
    { ...issue, parent_id: parent?.issue_id ?? null },
    ...sampleIssues
        .slice(1)
        .map((other) => (other === parent && trashed ? { ...other, deleted_at: "2026-03-01T10:00:00Z" } : other)),
]
const parentIssue = sampleIssues[2] as IssueData

export const CrumbLinksToParent = meta.story({
    render: issueAt("issue-crumb", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/:slug/projects/:projectId/issues", () =>
                HttpResponse.json(withParent(parentIssue)),
            ),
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
})

export const UnknownKeyIsNotFound = meta.story({
    render: issueAt("issue-missing", "MOB-999"),
    beforeEach({ msw }) {
        msw.use(http.get("/api/workspaces/:slug/issues/:key", () => new HttpResponse(null, { status: 404 })))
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
})

export const NewKeyAfterAKeyChangeWorks = meta.story({
    render: issueAt("issue-new-key", "APP-12"),
    beforeEach({ msw }) {
        msw.use(...rekeyedHandlers())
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
})

export const Mobile = meta.story({
    render: issueAt("issue-mobile", "MOB-12"),
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const MobileDark = meta.story({ ...Mobile.input, globals: { ...Mobile.input.globals, theme: "dark" } })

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
})

const feedPath = "/api/workspaces/:slug/projects/:projectId/issues/:issueId/comments"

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
})

// GIVEN the API fails on post
// THEN the text stays and an error toast shows
export const PostFailureKeepsText = meta.story({
    render: issueAt("issue-comment-fail", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(http.post(feedPath, () => HttpResponse.json({ message: "The server broke" }, { status: 500 })))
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
})

// GIVEN a thread
// WHEN Reply is clicked and a hotkey letter is typed before and after the editor loads
// THEN no picker opens and the reply editor holds the focus and the later letter
export const TypingRightAfterReplyGoesToTheReply = meta.story({
    render: issueAt("issue-reply-typing", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(http.get(feedPath, () => HttpResponse.json(sampleComments)))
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
})

export const LongUnbrokenTitleMobile = meta.story({
    render: issueAt("issue-long-title", "MOB-12"),
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

const CRITERIA_PATH = "/api/workspaces/:slug/projects/:projectId/issues/:issueId/criteria"
const PATCH_DELAY_MS = 200
const onCriteria = fn()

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

const [openCriterion, passedCriterion, failedCriterion, lastCriterion] = sampleCriteria as [
    CriterionData,
    CriterionData,
    CriterionData,
    CriterionData,
]

// GIVEN an issue with criteria
// WHEN V, X and Alt+ArrowUp are pressed on focused rows, then V and O in a row
// THEN each sends its PATCH and the glyph changes before the response
export const CriteriaKeyboard = meta.story({
    render: issueAt("criteria-keyboard", "MOB-12"),
    beforeEach({ msw }) {
        onCriteria.mockClear()
        msw.use(...criteriaApi().handlers)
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
})

// GIVEN the server rejects a criterion change
// WHEN V is pressed on an open row
// THEN the glyph returns to open and a toast shows the server message
export const CriteriaSaveFails = meta.story({
    render: issueAt("criteria-save-fails", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(...criteriaApi({ failPatch: true }).handlers)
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
})

// GIVEN the network drops after the criteria load
// WHEN Mod+Backspace deletes the criterion in row 2
// THEN the row comes back and keeps the focus
export const CriteriaDeleteOffline = meta.story({
    render: issueAt("criteria-delete-offline", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(...criteriaApi().handlers)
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
})

// GIVEN the page shows criteria
// WHEN the socket pushes the criteria model for the issue
// THEN the new status shows without a reload
export const CriteriaLive = meta.story({
    render: issueAt("criteria-live", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(...criteriaApi().handlers)
    },
})
