import { Toaster } from "@denrei/kit/components/ui/toast"
import { useState } from "react"
import { fn } from "storybook/test"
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

export const Default = meta.story({})

export const Loading = meta.story({ args: { members: [], invitations: [], isLoading: true } })

export const ErrorState = meta.story({
    name: "Error",
    args: { members: [], invitations: [], error: "Could not load members. Try again." },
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

export const FilterDisabled = meta.story({})

export const NoMatch = meta.story({})

export const Empty = meta.story({
    args: { members: [], invitations: [] },
})

/** Disabling calls back with the member; the Undo toast calls `onEnable`. */
export const Disable = meta.story({})

export const InviteOpen = meta.story({})

export const InviteAgain = meta.story({})

export const ReadOnly = meta.story({
    args: { canManage: false },
})

export const RevokeInvitation = meta.story({})

/** A keystroke in the search field reaches the next frame within one 120 Hz frame. */
export const PerfSearch = meta.story({
    tags: ["perf", "!dev"],
})

/** Opening the invite dialog shows within one 120 Hz frame. */
export const PerfInviteDialog = meta.story({
    tags: ["perf", "!dev"],
})
