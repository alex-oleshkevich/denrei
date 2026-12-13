import { delay, HttpResponse, http } from "msw"
import { expect, screen, waitFor, within } from "storybook/test"
import { closeOverlay } from "@/commands"
import { Route as HomeRoute } from "@/routes/$workspace/index"
import { Route as SessionsRoute } from "@/routes/$workspace/sessions.index"
import { Route as MembersRoute } from "@/routes/$workspace/settings/members"
import { Route as ProfileRoute } from "@/routes/$workspace/settings/profile"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen as screenParameters, settled } from "@/test/screen-story"
import { mockAgentChoices, mockSessions } from "@/test/session-handlers"
import { sampleSessionSummaries } from "@/test/session-samples"
import preview from "../../.storybook/preview"
import { OverlayHost } from "./OverlayHost"

const meta = preview.meta({
    component: OverlayHost,
    title: "Blocks/Shell/OverlayHost",
    parameters: screenParameters,
    beforeEach({ msw }) {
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
const HomePage = () => <AppAt to={HomeRoute.to} params={{ workspace: "acme" }} user={sampleUser} />
const SessionsListPage = () => <AppAt to={SessionsRoute.to} params={{ workspace: "acme" }} user={sampleUser} />
const ProfilePage = () => <AppAt to={ProfileRoute.to} params={{ workspace: "acme" }} user={sampleUser} />

export const CommandMenuFlow = meta.story({
    render: MembersPage,
    play: async (context) => {
        await settled(context)
        await context.userEvent.keyboard("{Control>}k{/Control}")
        const input = await screen.findByRole("combobox")
        await context.userEvent.type(input, "go to settings")
        await context.userEvent.keyboard("{Enter}")
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        await expect(await context.canvas.findByRole("heading", { name: "Profile" })).toBeVisible()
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

export const InviteAbsentElsewhere = meta.story({
    render: ProfilePage,
    play: async (context) => {
        await settled(context)
        await context.userEvent.keyboard("i")
        await expect(screen.queryByRole("dialog")).toBeNull()
        await context.userEvent.keyboard("{Control>}k{/Control}")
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
