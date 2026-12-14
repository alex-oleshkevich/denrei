import type { RouterHistory } from "@tanstack/react-router"
import { delay, HttpResponse, http } from "msw"
import { expect, screen, waitFor, within } from "storybook/test"
import { closeOverlay } from "@/commands"
import { Route as HomeRoute } from "@/routes/$workspace/index"
import { Route as ProjectSectionRoute } from "@/routes/$workspace/projects.$key.$section"
import { Route as SessionsRoute } from "@/routes/$workspace/sessions.index"
import { Route as MembersRoute } from "@/routes/$workspace/settings/members"
import { Route as ProfileRoute } from "@/routes/$workspace/settings/profile"
import { sampleEpics, sampleProjects, sampleUser, sampleWorkspaces } from "@/test/sample-data"
import { AppAt, screen as screenParameters, settled } from "@/test/screen-story"
import { mockAgentChoices, mockSessions } from "@/test/session-handlers"
import { sampleSessionSummaries } from "@/test/session-samples"
import preview from "../../.storybook/preview"
import { OverlayHost } from "./OverlayHost"
import type { SearchResults } from "./palette-items"

const searches: URL[] = []
const epicPosts: { projectId: string; body: { title: string } }[] = []
const pagePosts: { project_id: string | null }[] = []

const found: SearchResults = {
    issues: [{ issue_id: "01900000-0000-7000-8000-0000000000c1", key: "PAY-1", title: "Refund flow" }],
    epics: [{ epic_id: "01900000-0000-7000-8000-0000000000c2", title: "Refund epic", home: "PAY" }],
    pages: [{ page_id: "01900000-0000-7000-8000-000000000001", title: "Release checklist", home: "wiki" }],
    sessions: [{ session_id: "01900000-0000-7000-8000-0000000000c3", title: "Refund chat", project_key: null }],
}

const searchWith = (answer: () => Response | Promise<Response>) =>
    http.get("/api/workspaces/acme/search", ({ request }) => {
        searches.push(new URL(request.url))
        return answer()
    })

const searchFinds = () => searchWith(() => HttpResponse.json(found))

const RESOURCE_HEADINGS = ["Issues", "Epics", "Pages", "Projects", "Sessions", "Settings"]
const DEBOUNCE_WAIT_MS = 300

const meta = preview.meta({
    component: OverlayHost,
    title: "Blocks/Shell/OverlayHost",
    parameters: screenParameters,
    beforeEach({ msw }) {
        searches.length = 0
        msw.use(http.get("/api/workspaces/acme/members", () => HttpResponse.json({ members: [], invitations: [] })))
        return closeOverlay
    },
})

const pages = [
    { page_id: "01900000-0000-7000-8000-000000000002", home: "wiki", parent_id: null, title: "Onboarding", icon: "👋" },
    {
        page_id: "01900000-0000-7000-8000-000000000001",
        home: "wiki",
        parent_id: null,
        title: "Release checklist",
        icon: "📦",
    },
]

const MembersPage = () => <AppAt to={MembersRoute.to} params={{ workspace: "acme" }} user={sampleUser} />
const historyRef: { current?: RouterHistory } = {}
const HomePage = () => (
    <AppAt to={HomeRoute.to} params={{ workspace: "acme" }} user={sampleUser} historyRef={historyRef} />
)
const ProjectIssuesPage = () => (
    <AppAt
        to={ProjectSectionRoute.to}
        params={{ workspace: "acme", key: "PAY", section: "issues" }}
        user={sampleUser}
    />
)
const SessionsListPage = () => <AppAt to={SessionsRoute.to} params={{ workspace: "acme" }} user={sampleUser} />
const memberUser = { ...sampleUser, workspaces: [{ ...sampleWorkspaces[0], role: "member" }] } as typeof sampleUser
const MemberProfilePage = () => <AppAt to={ProfileRoute.to} params={{ workspace: "acme" }} user={memberUser} />
const ProfilePage = () => (
    <AppAt to={ProfileRoute.to} params={{ workspace: "acme" }} user={sampleUser} historyRef={historyRef} />
)

export const CommandMenuFlow = meta.story({
    render: MembersPage,
    play: async (context) => {
        await settled(context)
        await context.userEvent.keyboard("{Control>}k{/Control}")
        const input = await screen.findByRole("combobox")
        await context.userEvent.type(input, "go to workspace settings")
        await context.userEvent.keyboard("{Enter}")
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        await expect(await context.canvas.findByRole("heading", { name: "Workspace" })).toBeVisible()
    },
})

export const GoToPageFlow = meta.story({
    render: MembersPage,
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/acme/pages/search", ({ request }) =>
                HttpResponse.json(
                    pages.filter((page) =>
                        page.title.toLowerCase().includes(new URL(request.url).searchParams.get("q") ?? ""),
                    ),
                ),
            ),
        )
    },
    play: async (context) => {
        await settled(context)
        await context.userEvent.keyboard("{Control>}k{/Control}")
        await context.userEvent.type(await screen.findByRole("combobox"), "go to page")
        await context.userEvent.keyboard("{Enter}")
        await context.userEvent.type(await screen.findByRole("combobox"), "rel")
        const option = await screen.findByRole("option", { name: /Release checklist/ })
        await waitFor(() => expect(option).toHaveAttribute("aria-selected", "true"))
        await context.userEvent.keyboard("{Enter}")
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    },
})

export const GoToPageEnterOnSingleResult = meta.story({
    render: MembersPage,
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/acme/pages/search", async ({ request }) => {
                await delay(300)
                return HttpResponse.json(
                    pages.filter((page) =>
                        page.title.toLowerCase().includes(new URL(request.url).searchParams.get("q") ?? ""),
                    ),
                )
            }),
        )
    },
    play: async (context) => {
        await settled(context)
        await context.userEvent.keyboard("{Control>}k{/Control}")
        await context.userEvent.type(await screen.findByRole("combobox"), "go to page")
        await context.userEvent.keyboard("{Enter}")
        await context.userEvent.type(await screen.findByRole("combobox"), "rel")
        await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(1))
        await screen.findByRole("option", { name: /Release checklist/ })
        await context.userEvent.keyboard("{Enter}")
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    },
})

export const InviteOnMembersPage = meta.story({
    render: MembersPage,
    play: async (context) => {
        await settled(context)
        await context.userEvent.keyboard("i")
        const dialog = await screen.findByRole("dialog", { name: /invite/i })
        await waitFor(() => expect(dialog).toBeVisible())
    },
})

export const InviteListedInMenuOnMembersPage = meta.story({
    render: MembersPage,
    play: async (context) => {
        await settled(context)
        await context.userEvent.keyboard("{Control>}k{/Control}")
        const option = await screen.findByRole("option", { name: /Invite members/ })
        await waitFor(() => expect(option).toBeVisible())
    },
})

// GIVEN the profile page WHEN I is pressed THEN the members page opens with the invite dialog
export const InviteFromAnyScreen = meta.story({
    render: ProfilePage,
    beforeEach({ msw }) {
        msw.use(http.get("/api/workspaces/acme/members", () => HttpResponse.json({ members: [], invitations: [] })))
    },
    play: async (context) => {
        await settled(context)
        await context.userEvent.keyboard("i")
        await expect(await screen.findByRole("dialog", { name: /invite/i })).toBeVisible()
        await waitFor(() => expect(historyRef.current?.location.pathname).toBe("/acme/settings/members"))
    },
})

// GIVEN a member of the workspace on the profile page WHEN I is pressed THEN nothing opens and the palette omits it
export const InviteHiddenForMembers = meta.story({
    render: MemberProfilePage,
    play: async (context) => {
        await settled(context)
        await context.userEvent.keyboard("i")
        await expect(screen.queryByRole("dialog")).toBeNull()
        await openPalette(context)
        await screen.findByRole("combobox")
        await expect(screen.queryByRole("option", { name: /Invite members/ })).toBeNull()
    },
})

export const GoToSequence = meta.story({
    render: ProfilePage,
    play: async (context) => {
        await settled(context)
        await context.userEvent.keyboard("gm")
        await expect(await context.canvas.findByRole("heading", { name: "Members" })).toBeVisible()
    },
})

export const HotkeysIgnoredWhileTyping = meta.story({
    render: MembersPage,
    play: async (context) => {
        await settled(context)
        const filter = await context.canvas.findByPlaceholderText("Search by name or email")
        await context.userEvent.type(filter, "i?gs")
        await expect(filter).toHaveValue("i?gs")
        await expect(screen.queryByRole("dialog")).toBeNull()
        await expect(context.canvas.getByRole("heading", { name: "Members" })).toBeVisible()
    },
})

export const ShortcutSheetFlow = meta.story({
    render: MembersPage,
    play: async (context) => {
        await settled(context)
        await context.userEvent.keyboard("?")
        const sheet = await screen.findByRole("dialog", { name: "Keyboard shortcuts" })
        for (const section of ["Navigation", "General", "Members"]) {
            await expect(sheet.querySelector(`section[aria-label="${section}"]`)).not.toBeNull()
        }
        await expect(sheet.querySelectorAll("kbd").length).toBeGreaterThan(0)
        await expect(sheet).toHaveTextContent("Invite members")
        await expect(sheet).not.toHaveTextContent("Sign out")
    },
})

export const HotkeysPausedWhileSheetIsOpen = meta.story({
    render: ProfilePage,
    play: async (context) => {
        await settled(context)
        await context.userEvent.keyboard("?")
        await screen.findByRole("dialog", { name: "Keyboard shortcuts" })
        await context.userEvent.keyboard("gm")
        await waitFor(() => expect(screen.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible())
        await expect(context.canvas.queryByRole("heading", { name: "Members" })).toBeNull()
    },
})

export const NewProjectFromCommandMenu = meta.story({
    render: HomePage,
    play: async (context) => {
        await settled(context)
        await context.userEvent.keyboard("{Control>}k{/Control}")
        await context.userEvent.type(await screen.findByRole("combobox"), "new project")
        await context.userEvent.keyboard("{Enter}")
        const dialog = await screen.findByRole("dialog", { name: "New project" })
        await waitFor(() => expect(dialog).toBeVisible())
    },
})

const NEW_COMMANDS = ["New issue", "New epic", "New page", "New project", "New label", "Invite members"]

const expectEveryNewCommand = async (context: Parameters<typeof settled>[0] & Parameters<typeof openPalette>[0]) => {
    await settled(context)
    await openPalette(context)
    for (const title of NEW_COMMANDS)
        await expect(await screen.findByRole("option", { name: new RegExp(`^${title}`) })).toBeVisible()
}

// GIVEN the home page WHEN the palette opens THEN every New command and Invite members are listed
export const EveryNewCommandOnHome = meta.story({
    render: HomePage,
    play: expectEveryNewCommand,
})

// GIVEN the profile page WHEN the palette opens THEN every New command and Invite members are listed
export const EveryNewCommandOnSettings = meta.story({
    render: ProfilePage,
    play: expectEveryNewCommand,
})

// GIVEN the profile page WHEN New epic is run and a title is typed THEN the first project gets the epic and the URL stays
export const NewEpicFromAnyScreen = meta.story({
    render: ProfilePage,
    beforeEach({ msw }) {
        msw.use(
            http.post("/api/workspaces/acme/projects/:projectId/epics", async ({ request, params }) => {
                epicPosts.push({
                    projectId: String(params.projectId),
                    body: (await request.json()) as { title: string },
                })
                return HttpResponse.json(
                    { ...sampleEpics[0], epic_id: "e-new", title: "Billing", project_id: String(params.projectId) },
                    { status: 201 },
                )
            }),
        )
        epicPosts.length = 0
    },
    play: async (context) => {
        await settled(context)
        await openPalette(context)
        await context.userEvent.type(await screen.findByRole("combobox"), "new epic")
        await context.userEvent.keyboard("{Enter}")
        const dialog = await screen.findByRole("dialog", { name: "New epic" })
        await expect(dialog).toHaveTextContent(sampleProjects[0]?.name ?? "")
        await context.userEvent.type(within(dialog).getByLabelText("Title"), "Billing")
        await context.userEvent.click(within(dialog).getByRole("button", { name: "Create epic" }))
        await expect(await screen.findByText("Created epic")).toBeVisible()
        await expect(epicPosts).toHaveLength(1)
        await expect(epicPosts[0]?.projectId).toBe(sampleProjects[0]?.project_id)
        await expect(epicPosts[0]?.body.title).toBe("Billing")
        await expect(historyRef.current?.location.pathname).toBe("/acme/settings/profile")
    },
})

// GIVEN the profile page WHEN New label is run THEN the labels page opens with the new label dialog
export const NewLabelFromAnyScreen = meta.story({
    render: ProfilePage,
    play: async (context) => {
        await settled(context)
        await openPalette(context)
        await context.userEvent.type(await screen.findByRole("combobox"), "new label")
        await context.userEvent.keyboard("{Enter}")
        await expect(await screen.findByRole("dialog", { name: "New label" })).toBeVisible()
        await expect(historyRef.current?.location.pathname).toBe("/acme/settings/labels")
    },
})

// GIVEN the home page WHEN New page is run THEN a page without a project is created and opened
export const NewPageFromHome = meta.story({
    render: HomePage,
    beforeEach({ msw }) {
        pagePosts.length = 0
        msw.use(
            http.post("/api/workspaces/acme/pages", async ({ request }) => {
                pagePosts.push((await request.json()) as { project_id: string | null })
                return HttpResponse.json({
                    page_id: "01900000-0000-7000-8000-000000000001",
                    project_id: null,
                    home: "wiki",
                    parent_id: null,
                    sort_order: 1,
                    title: "",
                    icon: null,
                    version: 1,
                    author_id: "01900000-0000-7000-8000-0000000000a1",
                    created_at: "2026-12-01T00:00:00Z",
                    updated_at: "2026-12-01T00:00:00Z",
                    deleted_at: null,
                    body: "",
                    discardable: true,
                    full_width: false,
                    epics: [],
                    ancestors: [],
                    children: [],
                })
            }),
        )
    },
    play: async (context) => {
        await settled(context)
        await openPalette(context)
        await context.userEvent.type(await screen.findByRole("combobox"), "new page")
        await context.userEvent.keyboard("{Enter}")
        await waitFor(() => expect(pagePosts).toHaveLength(1))
        await expect(pagePosts[0]?.project_id).toBeNull()
        await waitFor(() => expect(historyRef.current?.location.pathname).toContain("/acme/pages/"))
    },
})

// GIVEN the home page WHEN Toggle theme is run THEN the dark class flips
export const ToggleThemeFromCommandMenu = meta.story({
    render: HomePage,
    play: async (context) => {
        await settled(context)
        const root = document.documentElement
        const wasDark = root.classList.contains("dark")
        await openPalette(context)
        await context.userEvent.type(await screen.findByRole("combobox"), "toggle theme")
        await context.userEvent.keyboard("{Enter}")
        await waitFor(() => expect(root.classList.contains("dark")).toBe(!wasDark))
    },
})

// GIVEN the home page WHEN the shortcut sheet opens THEN New issue, New page and Invite members list their keys
export const ShortcutSheetOnHome = meta.story({
    render: HomePage,
    play: async (context) => {
        await settled(context)
        await context.userEvent.keyboard("?")
        const sheet = await screen.findByRole("dialog", { name: "Keyboard shortcuts" })
        for (const [title, key] of Object.entries({ "New issue": "C", "New page": "N", "Invite members": "I" })) {
            const row = await within(sheet).findByText(title)
            await expect(row.parentElement).toHaveTextContent(key)
        }
    },
})

// GIVEN the sessions page WHEN C is pressed THEN only the new session page opens
export const CStartsASessionOnTheSessionsPage = meta.story({
    render: SessionsListPage,
    beforeEach({ msw }) {
        msw.use(...mockSessions(sampleSessionSummaries), ...mockAgentChoices())
    },
    play: async (context) => {
        await settled(context)
        await context.userEvent.keyboard("c")
        await expect(
            await context.canvas.findByRole("heading", { name: "Start a session" }, { timeout: 5000 }),
        ).toBeVisible()
        await expect(screen.queryByRole("dialog")).toBeNull()
    },
})

// GIVEN the home page WHEN C is pressed THEN the new issue dialog opens
export const CStartsAnIssueOnHome = meta.story({
    render: HomePage,
    play: async (context) => {
        await settled(context)
        await context.userEvent.keyboard("c")
        await expect(await screen.findByRole("dialog", { name: /New issue/ })).toBeVisible()
    },
})

// GIVEN the sessions page WHEN the shortcut sheet opens THEN C reads New session and New issue is not listed
export const ShortcutSheetOnTheSessionsPage = meta.story({
    render: SessionsListPage,
    beforeEach({ msw }) {
        msw.use(...mockSessions(sampleSessionSummaries), ...mockAgentChoices())
    },
    play: async (context) => {
        await settled(context)
        await context.userEvent.keyboard("?")
        const sheet = await screen.findByRole("dialog", { name: "Keyboard shortcuts" })
        await waitFor(() => expect(within(sheet).getAllByText("New session")).toHaveLength(1))
        await expect(within(sheet).queryByText("New issue")).toBeNull()
        await expect(within(sheet).getAllByText("C")).toHaveLength(1)
    },
})

const openPalette = (context: { userEvent: { keyboard: (keys: string) => Promise<void> } }) =>
    context.userEvent.keyboard("{Control>}k{/Control}")

const resourceHeadings = () =>
    [...document.querySelectorAll("[cmdk-group-heading]")]
        .map((heading) => heading.textContent ?? "")
        .filter((heading) => RESOURCE_HEADINGS.includes(heading))

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// GIVEN the home page WHEN the palette opens and one character is typed THEN no search request goes out
export const NoRequestUnderTwoCharacters = meta.story({
    render: HomePage,
    beforeEach({ msw }) {
        msw.use(searchFinds())
    },
    play: async (context) => {
        await settled(context)
        await openPalette(context)
        const input = await screen.findByRole("combobox")
        await expect(searches).toHaveLength(0)
        await expect(resourceHeadings()).toEqual([])
        await context.userEvent.type(input, "r")
        await pause(DEBOUNCE_WAIT_MS)
        await expect(searches).toHaveLength(0)
    },
})

// GIVEN the palette WHEN "refund" is typed without a pause THEN one request carries the whole text
export const OneRequestPerPause = meta.story({
    render: HomePage,
    beforeEach({ msw }) {
        msw.use(searchFinds())
    },
    play: async (context) => {
        await settled(context)
        await openPalette(context)
        await context.userEvent.type(await screen.findByRole("combobox"), "refund")
        await screen.findByRole("option", { name: /Refund flow/ })
        await expect(searches).toHaveLength(1)
        await expect(searches[0]?.searchParams.get("q")).toBe("refund")
    },
})

// GIVEN a search that finds every kind WHEN "pay" is typed THEN each kind has its group and its detail
export const SearchFindsEachKind = meta.story({
    render: HomePage,
    beforeEach({ msw }) {
        msw.use(searchFinds())
    },
    play: async (context) => {
        await settled(context)
        await openPalette(context)
        await context.userEvent.type(await screen.findByRole("combobox"), "pay")
        await screen.findByRole("option", { name: /Refund flow/ })
        await expect(resourceHeadings()).toEqual(["Issues", "Epics", "Pages", "Projects", "Sessions", "Settings"])
        await expect(screen.getByRole("option", { name: /Refund flow\s*Issue · PAY-1/ })).toBeVisible()
        await expect(screen.getByRole("option", { name: /Refund epic\s*Epic · PAY/ })).toBeVisible()
        await expect(screen.getByRole("option", { name: /Release checklist\s*Page · Wiki/ })).toBeVisible()
        await expect(screen.getByRole("option", { name: /Payments\s*Project · PAY/ })).toBeVisible()
        await expect(screen.getByRole("option", { name: /Refund chat\s*Session$/ })).toBeVisible()
    },
})

const ENTER_CASES: [query: string, option: RegExp, pathname: string][] = [
    ["invite", /^Members\s*Settings$/, "/acme/settings/members"],
    ["payments", /^Payments\s*Project · PAY$/, "/acme/projects/PAY/issues"],
    ["refund", /Release checklist/, "/acme/pages/release-checklist-01900000-0000-7000-8000-000000000001"],
    ["refund", /Refund epic/, "/acme/projects/PAY/epics/01900000-0000-7000-8000-0000000000c2"],
    ["refund", /Refund chat/, "/acme/sessions/01900000-0000-7000-8000-0000000000c3"],
    ["refund", /Refund flow/, "/acme/issue/PAY-1"],
]

// GIVEN a result of each kind WHEN it is chosen and Enter is pressed THEN its screen opens
export const EnterOpensEachKind = meta.story({
    render: HomePage,
    beforeEach({ msw }) {
        msw.use(searchFinds())
    },
    play: async (context) => {
        await settled(context)
        for (const [query, option, pathname] of ENTER_CASES) {
            historyRef.current?.push("/acme")
            await waitFor(() => expect(historyRef.current?.location.pathname).toBe("/acme"))
            await openPalette(context)
            await context.userEvent.type(await screen.findByRole("combobox"), query)
            await context.userEvent.hover(await screen.findByRole("option", { name: option }))
            await context.userEvent.keyboard("{Enter}")
            await waitFor(() => expect(historyRef.current?.location.pathname).toBe(pathname))
            await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        }
    },
})

// GIVEN a search that never answers WHEN "zzqq" is typed THEN the palette says it is searching
export const SearchPending = meta.story({
    render: HomePage,
    beforeEach({ msw }) {
        msw.use(searchWith(() => delay("infinite").then(() => HttpResponse.json(found))))
    },
    play: async (context) => {
        await settled(context)
        await openPalette(context)
        await context.userEvent.type(await screen.findByRole("combobox"), "zzqq")
        await expect(await screen.findByText("Searching…")).toBeVisible()
    },
})

// GIVEN a search that answers 500 WHEN "theme" is typed THEN commands stay and the failure shows without another dialog
export const SearchFailed = meta.story({
    render: HomePage,
    beforeEach({ msw }) {
        msw.use(searchWith(() => HttpResponse.json({ message: "boom" }, { status: 500 })))
    },
    play: async (context) => {
        await settled(context)
        await openPalette(context)
        await context.userEvent.type(await screen.findByRole("combobox"), "theme")
        await expect(await screen.findByText("Search failed")).toBeVisible()
        await expect(screen.getByRole("option", { name: /Toggle theme/ })).toBeVisible()
        await expect(screen.getAllByRole("dialog")).toHaveLength(1)
    },
})

// GIVEN a search with no matches WHEN "zzqq" is typed THEN the palette says no results
export const NoResultsAfterSearch = meta.story({
    render: HomePage,
    play: async (context) => {
        await settled(context)
        await openPalette(context)
        await context.userEvent.type(await screen.findByRole("combobox"), "zzqq")
        await waitFor(() => expect(searches).toHaveLength(1))
        await expect(await screen.findByText("No results")).toBeVisible()
    },
    beforeEach({ msw }) {
        msw.use(searchWith(() => HttpResponse.json({ issues: [], epics: [], pages: [], sessions: [] })))
    },
})

// GIVEN a project page WHEN "12" is typed THEN the request names the current project
export const BareNumberUsesCurrentProject = meta.story({
    render: ProjectIssuesPage,
    beforeEach({ msw }) {
        msw.use(searchFinds())
    },
    play: async (context) => {
        await settled(context)
        await openPalette(context)
        await context.userEvent.type(await screen.findByRole("combobox"), "12")
        await waitFor(() => expect(searches).toHaveLength(1))
        await expect(searches[0]?.searchParams.get("q")).toBe("12")
        await expect(searches[0]?.searchParams.get("project_key")).toBe("PAY")
    },
})

// GIVEN results on screen WHEN the palette is closed and opened again THEN it is empty and sends nothing
export const ReopenStartsEmpty = meta.story({
    render: HomePage,
    beforeEach({ msw }) {
        msw.use(searchFinds())
    },
    play: async (context) => {
        await settled(context)
        await openPalette(context)
        await context.userEvent.type(await screen.findByRole("combobox"), "refund")
        await screen.findByRole("option", { name: /Refund flow/ })
        await context.userEvent.keyboard("{Escape}")
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        const sent = searches.length
        await openPalette(context)
        await expect(await screen.findByRole("combobox")).toHaveValue("")
        await expect(resourceHeadings()).toEqual([])
        await pause(DEBOUNCE_WAIT_MS)
        await expect(searches).toHaveLength(sent)
    },
})

// GIVEN sample project MOB WHEN "labels", "mob" and "mobile" are typed THEN settings sections and the project show
export const SettingsSections = meta.story({
    render: HomePage,
    play: async (context) => {
        await settled(context)
        await openPalette(context)
        const input = await screen.findByRole("combobox")
        await context.userEvent.type(input, "labels")
        await expect(await screen.findByRole("option", { name: /^Labels\s*Settings$/ })).toBeVisible()
        await expect(screen.getByRole("option", { name: /^Labels\s*Settings · MOB$/ })).toBeVisible()
        for (const query of ["mob", "mobile"]) {
            await context.userEvent.clear(input)
            await context.userEvent.type(input, query)
            await expect(await screen.findByRole("option", { name: /^Mobile app\s*Project · MOB$/ })).toBeVisible()
        }
    },
})

// GIVEN sample project MOB WHEN "project settings" is typed THEN the project's settings row shows
export const ProjectSettingsByName = meta.story({
    render: HomePage,
    play: async (context) => {
        await settled(context)
        await openPalette(context)
        await context.userEvent.type(await screen.findByRole("combobox"), "project settings")
        await expect(await screen.findByRole("option", { name: /^Project settings\s*Settings · MOB$/ })).toBeVisible()
    },
})

// GIVEN the home page WHEN "theme" is typed THEN the Theme setting and the command both show, and Enter opens Profile
export const ThemeFindsSettingAndCommand = meta.story({
    render: HomePage,
    play: async (context) => {
        await settled(context)
        await openPalette(context)
        await context.userEvent.type(await screen.findByRole("combobox"), "theme")
        await expect(await screen.findByRole("option", { name: /Toggle theme/ })).toBeVisible()
        const row = await screen.findByRole("option", { name: /^Theme\s*Settings · Profile$/ })
        await context.userEvent.hover(row)
        await context.userEvent.keyboard("{Enter}")
        await waitFor(() => expect(historyRef.current?.location.pathname).toBe("/acme/settings/profile"))
    },
})
