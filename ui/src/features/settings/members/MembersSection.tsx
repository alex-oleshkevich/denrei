// Workspace members: search and filter, groups (active / invited / disabled), role select, invite and add dialogs.
import { Copy, Mail, Plus, RotateCcw, UserCheck, UserPlus, UserX } from "lucide-react"
import { memo, type ReactNode, useCallback, useDeferredValue, useMemo, useState } from "react"
import type { PersonData } from "@/components/app/people"
import type { RowMenuAction } from "@/components/app/row-menu"
import { inputClass } from "@/components/app/settings/controls"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"
import { copyToClipboard } from "@/lib/clipboard"
import { AddMemberDialog, type AddMemberDialogProps } from "./AddMemberDialog"
import { InviteDialog, type InviteDialogProps } from "./InviteDialog"
import { MemberRow, MembersGroup, MembersToolbar, matchesMember, RoleText } from "./member-rows"
import { type InviteRole, type MemberRole, ROLE_LABEL, ROLES } from "./roles"

const SKELETON_ROW_IDS = ["first", "second", "third"]
const ONLINE_WINDOW_MS = 15 * 60_000
const MS_PER_MINUTE = 60_000
const MINUTES_PER_HOUR = 60
const HOURS_PER_DAY = 24
const DAYS_PER_WEEK = 7
const DAYS_BEFORE_DATE = 35

export type { InviteRole, MemberRole }
export type MemberStatus = "active" | "invited" | "disabled"

/** A workspace member as the members API returns it. A pending invite has `status: "invited"` and no `joined_at`. */
export type WorkspaceMemberData = {
    user_id: string
    name: string
    email: string
    hue: string
    role: MemberRole
    status: MemberStatus
    joined_at?: string
    last_seen_at?: string
    /** When the invite was sent; set while `status` is "invited". */
    invited_at?: string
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

const selectClass = `${inputClass} w-fit border-transparent bg-transparent text-fg-secondary`

export type MembersSectionProps = {
    members: readonly WorkspaceMemberData[]
    /** The signed-in user: their row has no role or disable actions. */
    current_user_id: string
    isLoading?: boolean
    /** Message shown when the members failed to load. */
    error?: string
    /** Users who can still be added; the add dialog lists them. */
    candidates: AddMemberDialogProps["candidates"]
    candidatesError?: string
    onInvite: InviteDialogProps["onInvite"]
    /** Resolves once the user is added, which closes the dialog; on failure it rejects and the dialog stays open. */
    onAdd: (user_id: string) => Promise<unknown>
    onChangeRole: (user_id: string, role: InviteRole) => void
    /** Members are never deleted: disabling keeps the row. `onEnable` is the Undo of it. */
    onDisable: (user_id: string) => void
    onEnable: (user_id: string) => void
    onResendInvite: (user_id: string) => void
    onRevokeInvite: (user_id: string) => void
}

export function MembersSection({
    members,
    current_user_id,
    isLoading = false,
    error,
    candidates,
    candidatesError,
    onInvite,
    onAdd,
    onChangeRole,
    onDisable,
    onEnable,
    onResendInvite,
    onRevokeInvite,
}: MembersSectionProps) {
    const [query, setQuery] = useState("")
    const [filter, setFilter] = useState<Filter>("all")
    const [inviteOpen, setInviteOpen] = useState(false)
    const [addOpen, setAddOpen] = useState(false)
    const deferredQuery = useDeferredValue(query.trim().toLowerCase())

    const groups = useMemo(() => {
        const shown = members.filter((member) => matchesMember(deferredQuery, member.name, member.email))
        return GROUPS.map((group) => ({ ...group, members: shown.filter((m) => m.status === group.status) })).filter(
            (group) => (filter === "all" || filter === group.status) && group.members.length > 0,
        )
    }, [members, deferredQuery, filter])

    const addMember = async (user_id: string) => {
        await onAdd(user_id)
        setAddOpen(false)
    }

    return (
        <div className="@container/panel flex flex-col [&>section:first-of-type]:mt-0 [&>section]:mt-6">
            <MembersToolbar query={query} onQueryChange={setQuery}>
                <select
                    aria-label="Filter members"
                    value={filter}
                    onChange={(event) => setFilter(event.target.value as Filter)}
                    className={`${inputClass} w-fit`}
                >
                    {FILTERS.map((option) => (
                        <option key={option.value} value={option.value}>
                            {option.label}
                        </option>
                    ))}
                </select>
                <Button variant="outline" className="ml-auto" onClick={() => setAddOpen(true)}>
                    <UserPlus />
                    Add member
                </Button>
                <Button onClick={() => setInviteOpen(true)}>
                    <Plus />
                    Invite
                </Button>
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
                    {members.length === 0
                        ? "No members yet. Invite someone to get started."
                        : `No members match “${query}”`}
                </p>
            )}
            {groups.map((group, index) => (
                <MembersGroup
                    key={group.status}
                    title={
                        <>
                            {group.label}{" "}
                            <span className="tabular font-normal text-fg-tertiary">{group.members.length}</span>
                        </>
                    }
                    header={index === 0}
                >
                    {group.members.map((member) => (
                        <WorkspaceMemberRow
                            key={member.user_id}
                            member={member}
                            isCurrentUser={member.user_id === current_user_id}
                            onChangeRole={onChangeRole}
                            onDisable={onDisable}
                            onEnable={onEnable}
                            onResendInvite={onResendInvite}
                            onRevokeInvite={onRevokeInvite}
                        />
                    ))}
                </MembersGroup>
            ))}

            <InviteDialog open={inviteOpen} onOpenChange={setInviteOpen} onInvite={onInvite} />
            <AddMemberDialog
                open={addOpen}
                onOpenChange={setAddOpen}
                candidates={candidates}
                error={candidatesError}
                onAdd={addMember}
            />
        </div>
    )
}

type WorkspaceMemberRowProps = {
    member: WorkspaceMemberData
    isCurrentUser: boolean
    onChangeRole: MembersSectionProps["onChangeRole"]
    onDisable: MembersSectionProps["onDisable"]
    onEnable: MembersSectionProps["onEnable"]
    onResendInvite: MembersSectionProps["onResendInvite"]
    onRevokeInvite: MembersSectionProps["onRevokeInvite"]
}

const WorkspaceMemberRow = memo(function WorkspaceMemberRow({
    member,
    isCurrentUser,
    onChangeRole,
    onDisable,
    onEnable,
    onResendInvite,
    onRevokeInvite,
}: WorkspaceMemberRowProps) {
    const isInvited = member.status === "invited"
    const person: PersonData | undefined = isInvited ? undefined : { name: member.name, hue: member.hue }
    const isRoleFixed = isCurrentUser || member.role === "owner" || member.status === "disabled"
    const isOnline = member.last_seen_at && Date.now() - Date.parse(member.last_seen_at) < ONLINE_WINDOW_MS

    const changeRole = useCallback(
        (role: InviteRole) => {
            onChangeRole(member.user_id, role)
            toast.add({ title: `${member.name} is now ${ROLE_LABEL[role].toLowerCase()}` })
        },
        [member.user_id, member.name, onChangeRole],
    )

    const getActions = useCallback((): RowMenuAction[] => {
        const copyEmail: RowMenuAction = {
            id: "copy-email",
            label: "Copy email",
            icon: <Copy />,
            onSelect: () => copyToClipboard(member.email, "email"),
        }
        if (isCurrentUser || member.role === "owner") return [copyEmail]
        if (member.status === "invited") {
            return [
                copyEmail,
                {
                    id: "resend",
                    label: "Resend invite",
                    icon: <Mail />,
                    onSelect: () => {
                        onResendInvite(member.user_id)
                        toast.add({ title: `Invite resent to ${member.email}` })
                    },
                },
                {
                    id: "revoke",
                    label: "Revoke invite",
                    icon: <UserX />,
                    destructive: true,
                    onSelect: () => {
                        onRevokeInvite(member.user_id)
                        toast.add({ title: `Invite to ${member.email} revoked` })
                    },
                },
            ]
        }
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
    }, [member, isCurrentUser, changeRole, onDisable, onEnable, onResendInvite, onRevokeInvite])

    let roleCell: ReactNode
    if (isRoleFixed) {
        roleCell = <RoleText>{ROLE_LABEL[member.role]}</RoleText>
    } else {
        roleCell = (
            <select
                aria-label={`Role of ${isInvited ? member.email : member.name}`}
                value={member.role}
                onChange={(event) => changeRole(event.target.value as InviteRole)}
                className={selectClass}
            >
                {ROLES.map((role) => (
                    <option key={role.value} value={role.value}>
                        {role.label}
                    </option>
                ))}
            </select>
        )
    }

    let lastSeen: ReactNode = "—"
    if (isOnline) {
        lastSeen = (
            <>
                <span aria-hidden className="size-1.5 rounded-full bg-success" /> Online
            </>
        )
    } else if (member.last_seen_at) {
        lastSeen = ago(member.last_seen_at)
    }

    return (
        <MemberRow
            person={person}
            name={isInvited ? member.email : member.name}
            description={isInvited ? `Invited ${member.invited_at ? ago(member.invited_at) : ""}`.trim() : member.email}
            inactive={isInvited}
            isCurrentUser={isCurrentUser}
            isDisabled={member.status === "disabled"}
            roleCell={roleCell}
            joined={isInvited ? "Pending" : formatDate(member.joined_at)}
            lastSeen={lastSeen}
            getActions={getActions}
        />
    )
})
