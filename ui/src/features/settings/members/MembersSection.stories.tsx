import { expect, fn, screen, waitFor } from "storybook/test"
import { INTERACTION_BUDGET_MS, p95ToFrameReady, press, typeInto } from "@/test/perf"
import preview from "../../../../.storybook/preview"
import { type InvitationData, MembersSection, type WorkspaceMemberData } from "./MembersSection"

const CURRENT_USER_ID = "u-alex"
const longName = "Maximilian Alexander Featherstonehaugh-Wolfeschlegelstein"
const longEmail = "maximilian.alexander.featherstonehaugh-wolfeschlegelstein@a-very-long-company-name.example.com"

const sampleMembers: WorkspaceMemberData[] = [
    {
        user_id: CURRENT_USER_ID,
        name: "Alex Oleshkevich",
        email: "alex@acme.dev",
        hue: "indigo",
        role: "owner",
        status: "active",
        joined_at: "2025-03-04T09:00:00Z",
        last_seen_at: "2026-12-05T08:00:00Z",
    },
    {
        user_id: "u-mira",
        name: "Mira Kowal",
        email: "mira@acme.dev",
        hue: "indigo",
        role: "admin",
        status: "active",
        joined_at: "2025-04-12T09:00:00Z",
        last_seen_at: "2026-12-04T17:00:00Z",
    },
    {
        user_id: "u-noah",
        name: "Noah Fischer",
        email: "noah@acme.dev",
        hue: "indigo",
        role: "member",
        status: "active",
        joined_at: "2025-06-09T09:00:00Z",
        last_seen_at: "2026-12-01T10:00:00Z",
    },
    {
        user_id: "u-lena",
        name: "Lena Brandt",
        email: "lena@acme.dev",
        hue: "indigo",
        role: "member",
        status: "disabled",
        joined_at: "2025-01-09T09:00:00Z",
        last_seen_at: "2026-02-03T10:00:00Z",
    },
]

const sampleInvitations: InvitationData[] = [
    { invitation_id: "inv-omar", email: "omar@acme.dev", role: "guest", invited_at: "2026-12-03T09:00:00Z" },
]

const onInvite = fn(async () => undefined)
const onChangeRole = fn()
const onDisable = fn()
const onEnable = fn()
const onResendInvite = fn()
const onRevokeInvite = fn()

/** Workspace members page body: toolbar, groups of members by status, invite dialog. */
const meta = preview.meta({
    title: "Blocks/Members/Members",
    component: MembersSection,
    parameters: { layout: "padded" },
    args: {
        members: sampleMembers,
        invitations: sampleInvitations,
        current_user_id: CURRENT_USER_ID,
        canManage: true,
        onInvite,
        onChangeRole,
        onDisable,
        onEnable,
        onResendInvite,
        onRevokeInvite,
    },
    decorators: [
        (Story) => (
            <div className="max-w-4xl">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByText("(you)")).toBeVisible()
        await expect(canvas.getByText("(deleted)")).toBeVisible()
        await expect(canvas.getByText("omar@acme.dev")).toBeVisible()
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const Empty = meta.story({ args: { members: [], invitations: [] } })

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
                hue: "indigo",
                role: "member",
                status: "active",
                joined_at: "2025-04-12T09:00:00Z",
            },
        ],
    },
})

export const FilterDisabled = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.selectOptions(canvas.getByRole("combobox", { name: "Filter members" }), "disabled")
        await expect(canvas.queryByText("Mira Kowal")).toBeNull()
        await expect(canvas.getByText("(deleted)")).toBeVisible()
    },
})

export const NoMatch = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Search members" }), "zzz")
        await expect(await canvas.findByText("No members match “zzz”")).toBeVisible()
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
        await userEvent.click(canvas.getByRole("button", { name: "Add members" }))
        await screen.findByRole("dialog", { name: "Invite to workspace" })
    },
})

/** Members and guests see the list and no controls: no add button, only "Copy email" in a row menu. */
export const ReadOnly = meta.story({
    args: { canManage: false },
    play: async ({ canvas, userEvent }) => {
        await expect(canvas.queryByRole("button", { name: "Add members" })).toBeNull()
        await userEvent.click(canvas.getByRole("button", { name: "Actions for Noah Fischer" }))
        await expect(await screen.findAllByRole("menuitem")).toHaveLength(1)
    },
})

/** Revoking an invitation calls back with the invitation id, not a user id. */
export const RevokeInvitation = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Actions for omar@acme.dev" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Revoke invite" }))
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
        const trigger = await canvas.findByRole("button", { name: "Add members" })
        const p95 = await p95ToFrameReady({
            prepare: async () => {
                const dialog = screen.queryByRole("dialog")
                if (dialog) press(screen.getByRole("button", { name: "Close" }))
            },
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
