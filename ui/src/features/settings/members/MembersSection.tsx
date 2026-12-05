// Workspace members: search and filter, groups (active / invited / disabled), role select, invite dialog.
import { Copy, Mail, Plus, RotateCcw, UserCheck, UserX } from "lucide-react"
import { memo, type ReactNode, useCallback, useDeferredValue, useMemo, useState } from "react"
import type { AvatarHue, PersonData } from "@/components/app/people"
import type { RowMenuAction } from "@/components/app/row-menu"
import { inputClass } from "@/components/app/settings/controls"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"
import { copyToClipboard } from "@/lib/clipboard"
import { cn } from "@/lib/utils"
import { InviteDialog, type InviteDialogProps } from "./InviteDialog"
import { MemberRow, MembersGroup, MembersToolbar, matchesMember } from "./member-rows"
import { type InviteRole, type MemberRole, type MemberStatus, ROLE_LABEL, ROLES } from "./roles"

const SKELETON_ROW_IDS = ["first", "second", "third"]
const ONLINE_WINDOW_MS = 15 * 60_000
const MS_PER_MINUTE = 60_000
const MINUTES_PER_HOUR = 60
const HOURS_PER_DAY = 24
const DAYS_PER_WEEK = 7
const DAYS_BEFORE_DATE = 35

export type { InviteRole, MemberRole, MemberStatus }

/** A workspace member as the members API returns it. */
export type WorkspaceMemberData = {
    user_id: string
    name: string
    email: string
    hue: AvatarHue
    role: MemberRole
    status: Exclude<MemberStatus, "invited">
    joined_at?: string
    last_seen_at?: string
}

/** A pending invitation; it has no account yet, so it is keyed by its own id. */
export type InvitationData = {
    invitation_id: string
    email: string
    role: InviteRole
    invited_at: string
}

type Filter = "all" | MemberStatus
const FILTERS: { value: Filter; label: string }[] = [
    { value: "all", label: "All" },
    { value: "active", label: "Active" },
    { value: "invited", label: "Invited" },
    { value: "disabled", label: "Disabled" },
]

const GROUPS: { status: MemberStatus; label: string }[] = [
    { status: "active", label: "Active" },
    { status: "invited", label: "Invited" },
    { status: "disabled", label: "Disabled" },
]

const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" })
const formatDate = (iso?: string) => (iso ? shortDate.format(new Date(iso)) : "—")

/** "just now", "5m ago", "3h ago", "2d ago", "1w ago", then "on Dec 5". */
function ago(iso: string): string {
    const minutes = Math.floor(Math.max(0, Date.now() - Date.parse(iso)) / MS_PER_MINUTE)
    if (minutes < 1) return "just now"
    if (minutes < MINUTES_PER_HOUR) return `${minutes}m ago`
    const hours = Math.floor(minutes / MINUTES_PER_HOUR)
    if (hours < HOURS_PER_DAY) return `${hours}h ago`
    const days = Math.floor(hours / HOURS_PER_DAY)
    if (days < DAYS_PER_WEEK) return `${days}d ago`
    if (days < DAYS_BEFORE_DATE) return `${Math.floor(days / DAYS_PER_WEEK)}w ago`
    return `on ${shortDate.format(new Date(iso))}`
}

export type MembersSectionProps = {
    members: readonly WorkspaceMemberData[]
    invitations: readonly InvitationData[]
    /** The signed-in user: their row has no role or disable actions. */
    current_user_id: string
    /** Owners and admins manage; everyone else sees the list without controls. */
    canManage: boolean
    isLoading?: boolean
    /** Message shown when the members failed to load. */
    error?: string
    onInvite: InviteDialogProps["onInvite"]
    onChangeRole: (user_id: string, role: InviteRole) => void
    /** Members are never deleted: disabling keeps the row. `onEnable` is the Undo of it. */
    onDisable: (user_id: string) => void
    onEnable: (user_id: string) => void
    onResendInvite: (invitation_id: string) => void
    onRevokeInvite: (invitation_id: string) => void
}

export function MembersSection({
    members,
    invitations,
    current_user_id,
    canManage,
    isLoading = false,
    error,
    onInvite,
    onChangeRole,
    onDisable,
    onEnable,
    onResendInvite,
    onRevokeInvite,
}: MembersSectionProps) {
    const [query, setQuery] = useState("")
    const [filter, setFilter] = useState<Filter>("all")
    const [inviteOpen, setInviteOpen] = useState(false)
    const deferredQuery = useDeferredValue(query.trim().toLowerCase())

    const groups = useMemo(() => {
        const shownMembers = members.filter((member) => matchesMember(deferredQuery, member.name, member.email))
        const shownInvitations = invitations.filter((invitation) =>
            matchesMember(deferredQuery, invitation.email, invitation.email),
        )
        return GROUPS.map((group) => {
            const groupMembers = shownMembers.filter((member) => member.status === group.status)
            const groupInvitations = group.status === "invited" ? shownInvitations : []
            return { ...group, members: groupMembers, invitations: groupInvitations }
        }).filter(
            (group) =>
                (filter === "all" || filter === group.status) && group.members.length + group.invitations.length > 0,
        )
    }, [members, invitations, deferredQuery, filter])

    return (
        <div className="@container/panel flex flex-col [&>section:first-of-type]:mt-0 [&>section]:mt-6">
            <MembersToolbar query={query} onQueryChange={setQuery}>
                <select
                    aria-label="Filter members"
                    value={filter}
                    onChange={(event) => setFilter(event.target.value as Filter)}
                    className={cn(inputClass, "w-fit")}
                >
                    {FILTERS.map((option) => (
                        <option key={option.value} value={option.value}>
                            {option.label}
                        </option>
                    ))}
                </select>
                {canManage && (
                    <Button className="ml-auto" onClick={() => setInviteOpen(true)}>
                        <Plus />
                        Add members
                    </Button>
                )}
            </MembersToolbar>

            {isLoading && (
                <MembersGroup header>
                    {SKELETON_ROW_IDS.map((row_id) => (
                        <div key={row_id} className="flex min-h-14 items-center gap-3 p-4">
                            <Skeleton className="size-5 rounded-full" />
                            <Skeleton className="h-4 w-40" />
                        </div>
                    ))}
                </MembersGroup>
            )}
            {error && (
                <p role="alert" className="py-10 text-center text-error text-ui">
                    {error}
                </p>
            )}
            {!isLoading && !error && groups.length === 0 && (
                <p className="py-10 text-center text-fg-tertiary text-ui">
                    {members.length + invitations.length === 0
                        ? "No members yet. Add someone to get started."
                        : `No members match “${query}”`}
                </p>
            )}
            {groups.map((group, index) => (
                <MembersGroup
                    key={group.status}
                    title={
                        <>
                            {group.label}{" "}
                            <span className="tabular font-normal text-fg-tertiary">
                                {group.members.length + group.invitations.length}
                            </span>
                        </>
                    }
                    header={index === 0}
                >
                    {group.members.map((member) => (
                        <WorkspaceMemberRow
                            key={member.user_id}
                            member={member}
                            isCurrentUser={member.user_id === current_user_id}
                            canManage={canManage}
                            onChangeRole={onChangeRole}
                            onDisable={onDisable}
                            onEnable={onEnable}
                        />
                    ))}
                    {group.invitations.map((invitation) => (
                        <InvitationRow
                            key={invitation.invitation_id}
                            invitation={invitation}
                            canManage={canManage}
                            onResendInvite={onResendInvite}
                            onRevokeInvite={onRevokeInvite}
                        />
                    ))}
                </MembersGroup>
            ))}

            {canManage && <InviteDialog open={inviteOpen} onOpenChange={setInviteOpen} onInvite={onInvite} />}
        </div>
    )
}

const copyEmailAction = (email: string): RowMenuAction => ({
    id: "copy-email",
    label: "Copy email",
    icon: <Copy />,
    onSelect: () => copyToClipboard(email, "email"),
})

type InvitationRowProps = {
    invitation: InvitationData
    canManage: boolean
    onResendInvite: MembersSectionProps["onResendInvite"]
    onRevokeInvite: MembersSectionProps["onRevokeInvite"]
}

const InvitationRow = memo(function InvitationRow({
    invitation,
    canManage,
    onResendInvite,
    onRevokeInvite,
}: InvitationRowProps) {
    const { invitation_id, email, role, invited_at } = invitation

    const getActions = useCallback((): RowMenuAction[] => {
        if (!canManage) return [copyEmailAction(email)]
        return [
            copyEmailAction(email),
            {
                id: "resend",
                label: "Resend invite",
                icon: <Mail />,
                onSelect: () => {
                    onResendInvite(invitation_id)
                    toast.add({ title: `Invite resent to ${email}` })
                },
            },
            {
                id: "revoke",
                label: "Revoke invite",
                icon: <UserX />,
                destructive: true,
                onSelect: () => {
                    onRevokeInvite(invitation_id)
                    toast.add({ title: `Invite to ${email} revoked` })
                },
            },
        ]
    }, [canManage, email, invitation_id, onResendInvite, onRevokeInvite])

    return (
        <MemberRow
            name={email}
            description={`Invited ${ago(invited_at)}`}
            inactive
            memberRole={role}
            status="invited"
            joined="Pending"
            lastSeen="—"
            getActions={getActions}
        />
    )
})

type WorkspaceMemberRowProps = {
    member: WorkspaceMemberData
    isCurrentUser: boolean
    canManage: boolean
    onChangeRole: MembersSectionProps["onChangeRole"]
    onDisable: MembersSectionProps["onDisable"]
    onEnable: MembersSectionProps["onEnable"]
}

const WorkspaceMemberRow = memo(function WorkspaceMemberRow({
    member,
    isCurrentUser,
    canManage,
    onChangeRole,
    onDisable,
    onEnable,
}: WorkspaceMemberRowProps) {
    const person: PersonData = { name: member.name, hue: member.hue }
    const isOnline = member.last_seen_at && Date.now() - Date.parse(member.last_seen_at) < ONLINE_WINDOW_MS

    const changeRole = useCallback(
        (role: InviteRole) => {
            onChangeRole(member.user_id, role)
            toast.add({ title: `${member.name} is now ${ROLE_LABEL[role].toLowerCase()}` })
        },
        [member.user_id, member.name, onChangeRole],
    )

    const getActions = useCallback((): RowMenuAction[] => {
        const copyEmail = copyEmailAction(member.email)
        if (!canManage || isCurrentUser || member.role === "owner") return [copyEmail]
        if (member.status === "disabled") {
            return [
                copyEmail,
                { id: "enable", label: "Enable", icon: <RotateCcw />, onSelect: () => onEnable(member.user_id) },
            ]
        }
        return [
            copyEmail,
            {
                type: "submenu",
                id: "role",
                label: "Change role",
                icon: <UserCheck />,
                items: ROLES.map((role) => ({
                    id: role.value,
                    label: role.label,
                    checked: member.role === role.value,
                    onSelect: () => changeRole(role.value),
                })),
            },
            {
                id: "disable",
                label: "Disable member",
                icon: <UserX />,
                destructive: true,
                onSelect: () => {
                    onDisable(member.user_id)
                    toast.add({
                        title: `${member.name} disabled`,
                        actionProps: { children: "Undo", onClick: () => onEnable(member.user_id) },
                    })
                },
            },
        ]
    }, [member, canManage, isCurrentUser, changeRole, onDisable, onEnable])

    let lastSeen: ReactNode = "—"
    if (isOnline) {
        lastSeen = (
            <>
                <span aria-hidden className="size-1.5 rounded-full bg-brand" /> Online
            </>
        )
    } else if (member.last_seen_at) {
        lastSeen = ago(member.last_seen_at)
    }

    return (
        <MemberRow
            person={person}
            name={member.name}
            description={member.email}
            isCurrentUser={isCurrentUser}
            isDisabled={member.status === "disabled"}
            memberRole={member.role}
            status={member.status}
            joined={formatDate(member.joined_at)}
            lastSeen={lastSeen}
            getActions={getActions}
        />
    )
})
