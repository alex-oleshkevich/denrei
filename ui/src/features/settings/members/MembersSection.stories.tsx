import { Toaster } from "@denrei/kit/components/ui/toast"
import { INTERACTION_BUDGET_MS, OVERLAY_BUDGET_MS, p95ToFrameReady, press, typeInto } from "@denrei/kit/test/perf"
import { useState } from "react"
import { expect, fn, screen, waitFor, within } from "storybook/test"
import preview from "../../../../.storybook/preview"
import {
    type InvitationData,
    MembersSection,
    type MembersSectionProps,
    type WorkspaceMemberData,
} from "./MembersSection"
import type { MemberSearch } from "./member-search"

const CURRENT_USER_ID = "u-alex"
const longName = "Maximilian Alexander Featherstonehaugh-Wolfeschlegelstein"
const longEmail = "maximilian.alexander.featherstonehaugh-wolfeschlegelstein@a-very-long-company-name.example.com"

const sampleMembers: WorkspaceMemberData[] = [
    {
        user_id: CURRENT_USER_ID,
        name: "Alex Oleshkevich",
        email: "alex@acme.dev",
        role: "owner",
        status: "active",
        joined_at: "2025-03-04T09:00:00Z",
    },
    {
        user_id: "u-mira",
        name: "Mira Kowal",
        email: "mira@acme.dev",
        role: "admin",
        status: "active",
        joined_at: "2025-04-12T09:00:00Z",
    },
    {
        user_id: "u-noah",
        name: "Noah Fischer",
        email: "noah@acme.dev",
        role: "member",
        status: "active",
        joined_at: "2025-06-09T09:00:00Z",
    },
    {
        user_id: "u-lena",
        name: "Lena Brandt",
        email: "lena@acme.dev",
        role: "member",
        status: "disabled",
        joined_at: "2025-01-09T09:00:00Z",
    },
]

const sampleInvitations: InvitationData[] = [
    { invitation_id: "inv-omar", email: "omar@acme.dev", role: "member", invited_at: "2026-12-03T09:00:00Z" },
]

function Stateful({ search: initial, ...args }: MembersSectionProps) {
    const [search, setSearch] = useState<MemberSearch>(initial)
    return <MembersSection {...args} search={search} onSearchChange={setSearch} />
}

const onInvite = fn(async () => undefined)
const onCreateLink = fn(async () => "https://denrei.dev/invite/token0for0stories")
const onChangeRole = fn()
const onDisable = fn()
const onEnable = fn()
const onResendInvite = fn()
const onRevokeInvite = fn()

/** Workspace members page body: toolbar, groups of members by status, invite dialog. */
const meta = preview.meta({
    title: "Blocks/Members/Members",
    component: MembersSection,
    render: (args) => <Stateful {...args} />,
    parameters: { layout: "padded" },
    args: {
        members: sampleMembers,
        invitations: sampleInvitations,
        current_user_id: CURRENT_USER_ID,
        canManage: true,
        search: {},
        onSearchChange: fn(),
        onInvite,
        onCreateLink,
        onChangeRole,
        onDisable,
        onEnable,
        onResendInvite,
        onRevokeInvite,
    },
    decorators: [
        (Story) => (
            <Toaster>
                <div className="max-w-4xl">
                    <Story />
                </div>
            </Toaster>
        ),
    ],
})

export const Default = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByText("(you)")).toBeVisible()
        await expect(canvas.getByText("omar@acme.dev")).toBeVisible()
    },
})

export const Loading = meta.story({ args: { members: [], invitations: [], isLoading: true } })

export const ErrorState = meta.story({
    name: "Error",
    args: { members: [], invitations: [], error: "Could not load members. Try again." },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("alert")).toHaveTextContent("Could not load members")
    },
})

export const LongContent = meta.story({
    args: {
        members: [
            ...sampleMembers,
            {
                user_id: "u-long",
                name: longName,
                email: longEmail,
                role: "member",
                status: "active",
                joined_at: "2025-04-12T09:00:00Z",
            },
        ],
    },
})

export const FilterDisabled = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(await screen.findByRole("button", { name: "Filters" }))
        await userEvent.click(await screen.findByRole("button", { name: /^Status:/ }))
        await userEvent.click(await screen.findByRole("option", { name: "Disabled" }))
        await expect(canvas.queryByText("Mira Kowal")).toBeNull()
        await expect(canvas.getByText("Lena Brandt")).toBeVisible()
    },
})

export const NoMatch = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Search members" }), "zzz")
        await waitFor(() => expect(canvas.getByText("No members match")).toBeVisible())
        await userEvent.click(canvas.getByRole("button", { name: "Clear filters" }))
        await expect(canvas.queryByText("No members match")).toBeNull()
    },
})

export const Empty = meta.story({
    args: { members: [], invitations: [] },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("No members yet")).toBeVisible()
        await expect(canvas.getAllByRole("button", { name: "Invite members" })).toHaveLength(2)
    },
})

/** Disabling calls back with the member; the Undo toast calls `onEnable`. */
export const Disable = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Actions for Noah Fischer" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Disable member" }))
        await waitFor(() => expect(onDisable).toHaveBeenCalledWith("u-noah"))
    },
})

export const InviteOpen = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Invite members" }))
        await screen.findByRole("dialog", { name: "Invite members" })
    },
})

export const InviteAgain = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Invite members" }))
        const dialog = await screen.findByRole("dialog", { name: "Invite members" })
        await userEvent.type(within(dialog).getByLabelText("Email addresses"), "omar@acme.dev")
        await userEvent.click(within(dialog).getByRole("button", { name: "Send invites" }))
        await expect(await screen.findByText("Invite sent again to omar@acme.dev")).toBeVisible()
    },
})

export const ReadOnly = meta.story({
    args: { canManage: false },
    play: async ({ canvas, userEvent }) => {
        await expect(canvas.queryByRole("button", { name: "Invite members" })).toBeNull()
        await userEvent.click(canvas.getByRole("button", { name: "Actions for Noah Fischer" }))
        await expect(await screen.findAllByRole("menuitem")).toHaveLength(1)
    },
})

export const RevokeInvitation = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Actions for omar@acme.dev" }))
        const items = await screen.findAllByRole("menuitem")
        for (const item of items) await expect(item.querySelector("svg")).toBeNull()
        await userEvent.click(await screen.findByRole("menuitem", { name: "Revoke invite" }))
        await expect(onRevokeInvite).not.toHaveBeenCalled()
        await userEvent.click(await screen.findByRole("button", { name: "Revoke" }))
        await waitFor(() => expect(onRevokeInvite).toHaveBeenCalledWith("inv-omar"))
    },
})

/** A keystroke in the search field reaches the next frame within one 120 Hz frame. */
export const PerfSearch = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const input = (await canvas.findByRole("textbox", { name: "Search members" })) as HTMLInputElement
        const p95 = await p95ToFrameReady({ run: () => typeInto(input, "a") })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})

/** Opening the invite dialog shows within one 120 Hz frame. */
export const PerfInviteDialog = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "Invite members" })
        const p95 = await p95ToFrameReady({
            prepare: async () => {
                const dialog = screen.queryByRole("dialog")
                if (dialog) press(screen.getByRole("button", { name: "Close" }))
            },
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
    },
})
