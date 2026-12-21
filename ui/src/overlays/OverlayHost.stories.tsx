import type { RouterHistory } from "@tanstack/react-router"
import { delay, HttpResponse, http } from "msw"
import { closeOverlay } from "@/commands"
import { Route as HomeRoute } from "@/routes/$workspace/index"
import { Route as ProjectSectionRoute } from "@/routes/$workspace/projects.$key.$section"
import { Route as SessionsRoute } from "@/routes/$workspace/sessions.index"
import { Route as MembersRoute } from "@/routes/$workspace/settings/members"
import { Route as ProfileRoute } from "@/routes/$workspace/settings/profile"
import { sampleEpics, sampleUser, sampleWorkspaces } from "@/test/sample-data"
import { AppAt, screen as screenParameters } from "@/test/screen-story"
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
    releases: [{ release_id: "01900000-0000-7000-8000-0000000000c4", version: "3.2", name: "Refunds", home: "PAY" }],
    pages: [{ page_id: "01900000-0000-7000-8000-000000000001", title: "Release checklist", home: "wiki" }],
    sessions: [{ session_id: "01900000-0000-7000-8000-0000000000c3", title: "Refund chat", project_key: null }],
}

const searchWith = (answer: () => Response | Promise<Response>) =>
    http.get("/api/workspaces/acme/search", ({ request }) => {
        searches.push(new URL(request.url))
        return answer()
    })

const searchFinds = () => searchWith(() => HttpResponse.json(found))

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

const SessionsListPage = () => <AppAt to={SessionsRoute.to} params={{ workspace: "acme" }} user={sampleUser} />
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
const memberUser = { ...sampleUser, workspaces: [{ ...sampleWorkspaces[0], role: "member" }] } as typeof sampleUser
const MemberProfilePage = () => <AppAt to={ProfileRoute.to} params={{ workspace: "acme" }} user={memberUser} />
const ProfilePage = () => (
    <AppAt to={ProfileRoute.to} params={{ workspace: "acme" }} user={sampleUser} historyRef={historyRef} />
)

export const CommandMenuFlow = meta.story({
    render: MembersPage,
})

export const InviteOnMembersPage = meta.story({
    render: MembersPage,
})

export const InviteListedInMenuOnMembersPage = meta.story({
    render: MembersPage,
})

// GIVEN the profile page WHEN I is pressed THEN the members page opens with the invite dialog
export const InviteFromAnyScreen = meta.story({
    render: ProfilePage,
    beforeEach({ msw }) {
        msw.use(http.get("/api/workspaces/acme/members", () => HttpResponse.json({ members: [], invitations: [] })))
    },
})

// GIVEN a member of the workspace on the profile page WHEN I is pressed THEN nothing opens and the palette omits it
export const InviteHiddenForMembers = meta.story({
    render: MemberProfilePage,
})

export const GoToSequence = meta.story({
    render: ProfilePage,
})

export const HotkeysIgnoredWhileTyping = meta.story({
    render: MembersPage,
})

export const ShortcutSheetFlow = meta.story({
    render: MembersPage,
})

export const HotkeysPausedWhileSheetIsOpen = meta.story({
    render: ProfilePage,
})

export const NewProjectFromCommandMenu = meta.story({
    render: HomePage,
})

// GIVEN the home page WHEN the palette opens THEN every New command and Invite members are listed
export const EveryNewCommandOnHome = meta.story({
    render: HomePage,
})

// GIVEN the profile page WHEN the palette opens THEN every New command and Invite members are listed
export const EveryNewCommandOnSettings = meta.story({
    render: ProfilePage,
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
})

// GIVEN the profile page WHEN New label is run THEN the labels page opens with the new label dialog
export const NewLabelFromAnyScreen = meta.story({
    render: ProfilePage,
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
})

// GIVEN the home page WHEN Toggle theme is run THEN the dark class flips
export const ToggleThemeFromCommandMenu = meta.story({
    render: HomePage,
})

// GIVEN the home page WHEN the shortcut sheet opens THEN New issue, New page and Invite members list their keys
export const ShortcutSheetOnHome = meta.story({
    render: HomePage,
})

export const SwitchWorkspaceFromTheCommandMenu = meta.story({
    render: HomePage,
})

// GIVEN the sessions page WHEN C is pressed THEN only the new session page opens
export const CStartsASessionOnTheSessionsPage = meta.story({
    render: SessionsListPage,
    beforeEach({ msw }) {
        msw.use(...mockSessions(sampleSessionSummaries), ...mockAgentChoices())
    },
})

// GIVEN the home page WHEN C is pressed THEN the new issue dialog opens
export const CStartsAnIssueOnHome = meta.story({
    render: HomePage,
})

// GIVEN the sessions page WHEN the shortcut sheet opens THEN C reads New session and New issue is not listed
export const ShortcutSheetOnTheSessionsPage = meta.story({
    render: SessionsListPage,
    beforeEach({ msw }) {
        msw.use(...mockSessions(sampleSessionSummaries), ...mockAgentChoices())
    },
})

// GIVEN the home page WHEN the palette opens and one character is typed THEN no search request goes out
export const NoRequestUnderTwoCharacters = meta.story({
    render: HomePage,
    beforeEach({ msw }) {
        msw.use(searchFinds())
    },
})

// GIVEN the palette WHEN "refund" is typed without a pause THEN one request carries the whole text
export const OneRequestPerPause = meta.story({
    render: HomePage,
    beforeEach({ msw }) {
        msw.use(searchFinds())
    },
})

// GIVEN a search that finds every kind WHEN "pay" is typed THEN each kind has its group and its detail
export const SearchFindsEachKind = meta.story({
    render: HomePage,
    beforeEach({ msw }) {
        msw.use(searchFinds())
    },
})

// GIVEN a result of each kind WHEN it is chosen and Enter is pressed THEN its screen opens
export const EnterOpensEachKind = meta.story({
    render: HomePage,
    beforeEach({ msw }) {
        msw.use(searchFinds())
    },
})

// GIVEN a search that never answers WHEN "zzqq" is typed THEN the palette says it is searching
export const SearchPending = meta.story({
    render: HomePage,
    beforeEach({ msw }) {
        msw.use(searchWith(() => delay("infinite").then(() => HttpResponse.json(found))))
    },
})

// GIVEN a search that answers 500 WHEN "theme" is typed THEN commands stay and the failure shows without another dialog
export const SearchFailed = meta.story({
    render: HomePage,
    beforeEach({ msw }) {
        msw.use(searchWith(() => HttpResponse.json({ message: "boom" }, { status: 500 })))
    },
})

// GIVEN a search with no matches WHEN "zzqq" is typed THEN the palette says no results
export const NoResultsAfterSearch = meta.story({
    render: HomePage,
    beforeEach({ msw }) {
        msw.use(searchWith(() => HttpResponse.json({ issues: [], epics: [], releases: [], pages: [], sessions: [] })))
    },
})

// GIVEN a project page WHEN "12" is typed THEN the request names the current project
export const BareNumberUsesCurrentProject = meta.story({
    render: ProjectIssuesPage,
    beforeEach({ msw }) {
        msw.use(searchFinds())
    },
})

// GIVEN results on screen WHEN the palette is closed and opened again THEN it is empty and sends nothing
export const ReopenStartsEmpty = meta.story({
    render: HomePage,
    beforeEach({ msw }) {
        msw.use(searchFinds())
    },
})

// GIVEN sample project MOB WHEN "labels", "mob" and "mobile" are typed THEN settings sections and the project show
export const SettingsSections = meta.story({
    render: HomePage,
})

// GIVEN sample project MOB WHEN "project settings" is typed THEN the project's settings row shows
export const ProjectSettingsByName = meta.story({
    render: HomePage,
})

// GIVEN the home page WHEN "theme" is typed THEN the Theme setting and the command both show, and Enter opens Profile
export const ThemeFindsSettingAndCommand = meta.story({
    render: HomePage,
})

const phone = { viewport: { value: "mobile1", isRotated: false } }

export const PaletteOpensFromSidebarDrawer = meta.story({
    globals: phone,
    render: HomePage,
})

export const PaletteOpensOverSidebarDrawer = meta.story({
    globals: phone,
    render: ProfilePage,
})
