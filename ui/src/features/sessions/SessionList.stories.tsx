import { expect, fn } from "storybook/test"
import { sampleDeletedMembersSession, sampleSessionSummaries } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { SessionList } from "./SessionList"
import type { SessionSummary } from "./sessions-data"
import { NO_PROJECT } from "./sessions-search"

const MOBILE = { viewport: { value: "mobile1", isRotated: false } }
const LONG_TITLE =
    "Investigate why the nightly export of every workspace's audit log fails only on the largest customer account"

const sessionNamed = (id: string) =>
    sampleSessionSummaries.find((session) => session.session_id === id) as SessionSummary

const meta = preview.meta({
    title: "Blocks/Sessions/SessionList",
    component: SessionList,
    args: {
        sessions: sampleSessionSummaries,
        isLoading: false,
        onRetry: fn(),
        workspace: "acme",
        search: {},
        query: "",
        onClearFilters: fn(),
    },
    decorators: [
        (Story) => (
            <div className="flex h-[640px] w-full flex-col overflow-auto py-2">
                <Story />
            </div>
        ),
    ],
})

const titlesIn = async (canvas: { findAllByRole: (role: "link") => Promise<HTMLElement[]> }) =>
    (await canvas.findAllByRole("link")).map((link) => link.textContent)

export const Default = meta.story({
    play: async ({ canvas }) => {
        await expect(await titlesIn(canvas)).toHaveLength(6)
        await expect(canvas.queryByText("Webhook retries should back off exponentially")).toBeNull()
    },
})

export const Loading = meta.story({
    args: { sessions: [], isLoading: true },
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("status", { name: "Loading sessions" })).toBeVisible()
    },
})

export const LoadError = meta.story({
    args: { sessions: [], error: "Could not load sessions. Try again." },
    play: async ({ canvas, userEvent, args }) => {
        await expect(await canvas.findByText("Could not load sessions. Try again.")).toBeVisible()
        await userEvent.click(canvas.getByRole("button", { name: "Reload" }))
        await expect(args.onRetry).toHaveBeenCalledTimes(1)
    },
})

export const AskingTab = meta.story({
    args: { search: { status: "asking" } },
    play: async ({ canvas }) => {
        await expect(await titlesIn(canvas)).toEqual(["Fix the token refresh race in the API client"])
    },
})

export const ClosedTab = meta.story({
    args: { search: { status: "closed" } },
    play: async ({ canvas }) => {
        await expect(await titlesIn(canvas)).toEqual([
            "Webhook retries should back off exponentially instead of retrying every 30 seconds.",
            "Try a faster image resizer for the avatar upload pipeline in the API service",
        ])
    },
})

export const ByProject = meta.story({
    args: { search: { project: "MOB" } },
    play: async ({ canvas }) => {
        await expect(await titlesIn(canvas)).toEqual([
            "Login button does nothing on Safari",
            "Plan the offline sync epic",
        ])
    },
})

export const ByAgent = meta.story({
    args: { search: { agent: sessionNamed("session-3").agent?.user_id } },
    play: async ({ canvas }) => {
        await expect(await titlesIn(canvas)).toHaveLength(2)
        await expect(canvas.queryByText("Login button does nothing on Safari")).toBeNull()
    },
})

export const ByStartedBy = meta.story({
    args: { search: { started_by: sessionNamed("session-2").started_by?.user_id } },
    play: async ({ canvas }) => {
        await expect(await titlesIn(canvas)).toHaveLength(3)
    },
})

export const NoMatch = meta.story({
    args: { search: { project: NO_PROJECT }, query: "safari" },
    play: async ({ canvas, userEvent, args }) => {
        await expect(await canvas.findByText("No sessions match")).toBeVisible()
        await userEvent.click(canvas.getByRole("button", { name: "Clear filters" }))
        await expect(args.onClearFilters).toHaveBeenCalledTimes(1)
    },
})

export const LongContent = meta.story({
    args: {
        sessions: [
            {
                ...sessionNamed("session-1"),
                title: LONG_TITLE,
                agent: { user_id: "long-agent", name: "Claude Code with a very long agent name" },
                model: "opus-4.5-extended-thinking",
            },
            ...sampleSessionSummaries,
        ],
    },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText(LONG_TITLE)).toHaveAttribute("title", LONG_TITLE)
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: MOBILE })

export const AgentMarks = meta.story({
    args: {
        sessions: [
            ...sampleSessionSummaries.slice(0, 3),
            {
                ...sessionNamed("session-1"),
                session_id: "session-x",
                agent: { user_id: "agent-x", name: "Review Bot" },
            },
        ],
    },
    play: async ({ canvas }) => {
        await canvas.findAllByRole("link")
        for (const [name, title] of [
            ["Claude Code · agent", "m4.7"],
            ["Codex · agent", "M22."],
        ] as const)
            await expect(
                canvas.getAllByRole("img", { name })[0]?.querySelector("svg path")?.getAttribute("d")?.slice(0, 4),
            ).toBe(title)
        await expect(canvas.getByRole("img", { name: "Review Bot · agent" }).querySelector("svg")).toBeNull()
    },
})

export const DeletedMembers = meta.story({
    args: { sessions: [...sampleSessionSummaries, sampleDeletedMembersSession], search: { status: "closed" } },
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("link", { name: sampleDeletedMembersSession.title })).toBeVisible()
    },
})
