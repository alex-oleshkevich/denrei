import { EmptyState } from "@denrei/kit/components/app/chrome"
import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import { hueFor } from "@denrei/kit/components/app/initial-mark"
import type { PersonData } from "@denrei/kit/components/app/people"
import type { RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { toast } from "@denrei/kit/components/ui/toast"
import { copyToClipboard } from "@denrei/kit/lib/clipboard"
import { ListFilter, Plus, Users } from "lucide-react"
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useState } from "react"
import { closeOverlay, useOverlayRequest, usePageCommandContext } from "@/commands"
import { ago, formatDate } from "@/lib/dates"
import { InviteDialog, type InviteDialogProps } from "./InviteDialog"
import { MembersFilters } from "./MembersFilters"
import { MemberRow, MembersGroup, MembersToolbar, matchesMember } from "./member-rows"
import type { MemberSearch } from "./member-search"
import { type InviteRole, type MemberRole, type MemberStatus, ROLES } from "./roles"

const SKELETON_ROW_IDS = ["first", "second", "third"]

export type { InviteRole, MemberRole, MemberStatus }

/** A workspace member as the members API returns it. */
export type WorkspaceMemberData = {
    user_id: string
    name: string
    email: string
    kind?: "human" | "agent"
    role: MemberRole
    status: Exclude<MemberStatus, "invited">
    joined_at: string
}

export type InvitationData = {
    invitation_id: string
    email: string
    role: InviteRole
    invited_at: string
}

const GROUPS: { status: MemberStatus; label: string }[] = [
    { status: "active", label: "Active" },
    { status: "invited", label: "Invited" },
    { status: "disabled", label: "Disabled" },
]

export type MembersSectionProps = {
    members: readonly WorkspaceMemberData[]
    invitations: readonly InvitationData[]
    /** The signed-in user: their row has no role or disable actions. */
    current_user_id: string
    canManage: boolean
    search: MemberSearch
    onSearchChange: (next: MemberSearch) => void
    isLoading?: boolean
    /** Message shown when the members failed to load. */
    error?: string
    onInvite: InviteDialogProps["onInvite"]
    onCreateLink: InviteDialogProps["onCreateLink"]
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
    search,
    onSearchChange,
    isLoading = false,
    error,
    onInvite,
    onCreateLink,
    onChangeRole,
    onDisable,
    onEnable,
    onResendInvite,
    onRevokeInvite,
}: MembersSectionProps) {
    const [query, setQuery] = useState("")
    const [inviteOpen, setInviteOpen] = useState(false)
    const [revokingId, setRevokingId] = useState<string>()
    usePageCommandContext({ members: canManage ? { invite: () => setInviteOpen(true) } : undefined })
    const { name: overlayName } = useOverlayRequest()
    useEffect(() => {
        if (overlayName !== "inviteMembers") return
        closeOverlay()
        if (canManage) setInviteOpen(true)
    }, [overlayName, canManage])
    const deferredQuery = useDeferredValue(query.trim().toLowerCase())

    const sendInvites = useCallback<InviteDialogProps["onInvite"]>(
        async (emails, role) => {
            const pending = new Set(invitations.map((invitation) => invitation.email.toLowerCase()))
            await onInvite(emails, role)
            for (const email of emails.filter((email) => pending.has(email.toLowerCase())))
                toast.add({ title: `Invite sent again to ${email}` })
        },
        [invitations, onInvite],
    )

    const isEmpty = invitations.length === 0 && members.every((member) => member.kind === "agent")

    const groups = useMemo(() => {
        const shownMembers = members.filter(
            (member) => member.kind !== "agent" && matchesMember(deferredQuery, member.name, member.email),
        )
        const shownInvitations = invitations.filter((invitation) =>
            matchesMember(deferredQuery, invitation.email, invitation.email),
        )
        return GROUPS.map((group) => {
            const groupMembers = shownMembers.filter((member) => member.status === group.status)
            const groupInvitations = group.status === "invited" ? shownInvitations : []
            return { ...group, members: groupMembers, invitations: groupInvitations }
        }).filter(
            (group) =>
                (!search.status || search.status === group.status) &&
                group.members.length + group.invitations.length > 0,
        )
    }, [members, invitations, deferredQuery, search.status])

    return (
        <div className="@container/panel flex flex-col [&>section:first-of-type]:mt-0 [&>section]:mt-6">
            <MembersToolbar
                query={query}
                onQueryChange={setQuery}
                tools={<MembersFilters search={search} onSearchChange={onSearchChange} />}
                actions={
                    canManage && (
                        <Button onClick={() => setInviteOpen(true)}>
                            <Plus />
                            Invite members
                        </Button>
                    )
                }
            />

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
            {!isLoading &&
                !error &&
                groups.length === 0 &&
                (isEmpty ? (
                    <EmptyState
                        icon={<Users />}
                        title="No members yet"
                        description="Invite people to join this workspace."
                        action={
                            canManage && (
                                <Button onClick={() => setInviteOpen(true)}>
                                    <Plus /> Invite members
                                </Button>
                            )
                        }
                    />
                ) : (
                    <EmptyState
                        icon={<ListFilter />}
                        title="No members match"
                        description="Try another name or clear the filters."
                        action={
                            <Button
                                variant="outline"
                                onClick={() => {
                                    setQuery("")
                                    onSearchChange({})
                                }}
                            >
                                Clear filters
                            </Button>
                        }
                    />
                ))}
            {groups.map((group, index) => (
                <MembersGroup key={group.status} title={group.label} header={index === 0}>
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
                            onRevokeInvite={setRevokingId}
                        />
                    ))}
                </MembersGroup>
            ))}

            <ConfirmDialog
                open={Boolean(revokingId)}
                onOpenChange={(next) => !next && setRevokingId(undefined)}
                title="Revoke this invite?"
                description="The invite link stops working. You can invite the person again."
                confirmLabel="Revoke"
                onConfirm={() => revokingId && onRevokeInvite(revokingId)}
            />

            {canManage && (
                <InviteDialog
                    open={inviteOpen}
                    onOpenChange={setInviteOpen}
                    onInvite={sendInvites}
                    onCreateLink={onCreateLink}
                />
            )}
        </div>
    )
}

const copyEmailAction = (email: string): RowMenuAction => ({
    id: "copy-email",
    label: "Copy email",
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
                onSelect: () => onResendInvite(invitation_id),
            },
            {
                id: "revoke",
                label: "Revoke invite",
                destructive: true,
                onSelect: () => onRevokeInvite(invitation_id),
            },
        ]
    }, [canManage, email, invitation_id, onResendInvite, onRevokeInvite])

    return (
        <MemberRow
            name={email}
            description={`Invited ${ago(invited_at)}`}
            inactive
            memberRole={role}
            joined="Pending"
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
    const person: PersonData = { name: member.name, hue: hueFor(member.user_id) }

    const getActions = useCallback((): RowMenuAction[] => {
        const copyEmail = copyEmailAction(member.email)
        if (!canManage || isCurrentUser || member.role === "owner") return [copyEmail]
        if (member.status === "disabled") {
            return [copyEmail, { id: "enable", label: "Enable", onSelect: () => onEnable(member.user_id) }]
        }
        return [
            copyEmail,
            {
                type: "submenu",
                id: "role",
                label: "Change role",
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
                destructive: true,
                onSelect: () => onDisable(member.user_id),
            },
        ]
    }, [member, canManage, isCurrentUser, onChangeRole, onDisable, onEnable])

    return (
        <MemberRow
            person={person}
            name={member.name}
            description={member.email}
            isCurrentUser={isCurrentUser}
            isDisabled={member.status === "disabled"}
            memberRole={member.role}
            joined={formatDate(member.joined_at)}
            getActions={getActions}
        />
    )
})
