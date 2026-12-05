// Workspace members: search and filter, groups (active / invited / disabled), role select, invite and add dialogs.
import { Copy, RotateCcw, UserCheck, UserPlus, UserX } from "lucide-react"
import { memo, type ReactNode, useDeferredValue, useMemo, useState } from "react"
import type { PersonData } from "@/components/app/people"
import type { RowMenuAction } from "@/components/app/row-menu"
import { inputClass } from "@/components/app/settings/controls"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"
import { copyToClipboard } from "@/lib/clipboard"
import { AddMemberDialog, type AddMemberDialogProps } from "./AddMemberDialog"
import { InviteDialog, type InviteDialogProps, type InviteRole } from "./InviteDialog"
import { MemberRow, MembersGroup, MembersToolbar, matchesMember, RoleText } from "./member-rows"

const SKELETON_ROW_IDS = ["first", "second", "third"]

export type MemberRole = InviteRole | "owner"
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
}

const ROLES: { value: InviteRole; label: string }[] = [
    { value: "admin", label: "Admin" },
    { value: "member", label: "Member" },
    { value: "guest", label: "Guest" },
]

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
    onAdd: AddMemberDialogProps["onAdd"]
    onChangeRole: (user_id: string, role: InviteRole) => void
    /** Members are never deleted: disabling keeps the row. `onEnable` is the Undo of it. */
    onDisable: (user_id: string) => void
    onEnable: (user_id: string) => void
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

    const disable = (member: WorkspaceMemberData) => {
        onDisable(member.user_id)
        toast.add({
            title: `${member.name} disabled`,
            actionProps: { children: "Undo", onClick: () => onEnable(member.user_id) },
        })
    }

    const getActions = (member: WorkspaceMemberData): RowMenuAction[] => {
        const copyEmail: RowMenuAction = {
            id: "copy-email",
            label: "Copy email",
            icon: <Copy />,
            onSelect: () => copyToClipboard(member.email, "email"),
        }
        if (member.user_id === current_user_id || member.status === "invited") return [copyEmail]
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
                    onSelect: () => onChangeRole(member.user_id, role.value),
                })),
            },
            {
                id: "disable",
                label: "Disable member",
                icon: <UserX />,
                destructive: true,
                onSelect: () => disable(member),
            },
        ]
    }

    return (
        <div className="@container/panel flex flex-col">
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
                <Button onClick={() => setInviteOpen(true)}>Invite</Button>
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
                <div key={group.status} className="mt-6 first:mt-0">
                    <MembersGroup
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
                                getActions={getActions}
                                onChangeRole={onChangeRole}
                            />
                        ))}
                    </MembersGroup>
                </div>
            ))}

            <InviteDialog open={inviteOpen} onOpenChange={setInviteOpen} onInvite={onInvite} />
            <AddMemberDialog
                open={addOpen}
                onOpenChange={setAddOpen}
                candidates={candidates}
                error={candidatesError}
                onAdd={(user_id) => {
                    onAdd(user_id)
                    setAddOpen(false)
                }}
            />
        </div>
    )
}

type WorkspaceMemberRowProps = {
    member: WorkspaceMemberData
    isCurrentUser: boolean
    getActions: (member: WorkspaceMemberData) => RowMenuAction[]
    onChangeRole: MembersSectionProps["onChangeRole"]
}

const WorkspaceMemberRow = memo(function WorkspaceMemberRow({
    member,
    isCurrentUser,
    getActions,
    onChangeRole,
}: WorkspaceMemberRowProps) {
    const isInvited = member.status === "invited"
    const person: PersonData | undefined = isInvited ? undefined : { name: member.name, hue: member.hue }
    const isRoleFixed = isCurrentUser || member.role === "owner" || member.status !== "active"

    let roleCell: ReactNode
    if (isRoleFixed) {
        roleCell = (
            <RoleText>
                {member.role === "owner" ? "Owner" : (ROLES.find((r) => r.value === member.role)?.label ?? "")}
            </RoleText>
        )
    } else {
        roleCell = (
            <select
                aria-label={`Role of ${member.name}`}
                value={member.role}
                onChange={(event) => onChangeRole(member.user_id, event.target.value as InviteRole)}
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

    return (
        <MemberRow
            person={person}
            name={isInvited ? member.email : member.name}
            description={isInvited ? "Invited" : member.email}
            inactive={isInvited}
            isCurrentUser={isCurrentUser}
            isDisabled={member.status === "disabled"}
            roleCell={roleCell}
            joined={isInvited ? "Pending" : formatDate(member.joined_at)}
            lastSeen={formatDate(member.last_seen_at)}
            getActions={() => getActions(member)}
        />
    )
})
