import { toast } from "@denrei/kit/components/ui/toast"
import { useLiveQuery } from "@tanstack/react-db"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { api, type TokenGetter } from "@/lib/api"
import { createWorkspaceCollection, liveSync } from "@/lib/live"
import { workspaceQueryKey } from "@/lib/live/sync"
import { queryClient } from "@/lib/query-client"
import type { InvitationData, WorkspaceMemberData } from "./MembersSection"
import { type InviteRole, ROLE_LABEL } from "./roles"

const MEMBERS_MODEL = "workspace_members"
const INVITATIONS_MODEL = "workspace_invitations"
const LIST_KEY = "members-list"

type SyncResponse = { sync_id: number }
type MemberList = { members: WorkspaceMemberData[]; invitations: InvitationData[] }
type ToastOptions = Parameters<typeof toast.add>[0]
type Collections = ReturnType<typeof createMemberCollections>

const listQuery = (slug: string, getToken: TokenGetter) => ({
    queryKey: workspaceQueryKey(slug, LIST_KEY),
    queryFn: () => api<MemberList>("GET", `/api/workspaces/${encodeURIComponent(slug)}/members`, undefined, getToken),
})

export function createMemberCollections(slug: string, getToken: TokenGetter) {
    const base = `/api/workspaces/${encodeURIComponent(slug)}`
    const fetchList = () => queryClient.fetchQuery(listQuery(slug, getToken))

    const members = createWorkspaceCollection<WorkspaceMemberData>({
        slug,
        model: MEMBERS_MODEL,
        queryFn: async () => (await fetchList()).members,
        getKey: (member) => member.user_id,
        onUpdate: async ({ transaction }) => {
            await Promise.all(
                transaction.mutations.map(({ key, changes: { role, status } }) =>
                    liveSync.confirmed(() =>
                        api<SyncResponse>("PATCH", `${base}/members/${key}`, { role, status }, getToken),
                    ),
                ),
            )
        },
    })
    const invitations = createWorkspaceCollection<InvitationData>({
        slug,
        model: INVITATIONS_MODEL,
        queryFn: async () => (await fetchList()).invitations,
        getKey: (invitation) => invitation.invitation_id,
        onDelete: async ({ transaction }) => {
            await Promise.all(
                transaction.mutations.map(({ key }) =>
                    liveSync.confirmed(() =>
                        api<SyncResponse>("DELETE", `${base}/invitations/${key}`, undefined, getToken),
                    ),
                ),
            )
        },
    })
    return { members, invitations }
}

const cache = new Map<string, Collections>()

function collectionsFor(slug: string, getToken: TokenGetter): Collections {
    const cached = cache.get(slug)
    if (cached) return cached

    const collections = createMemberCollections(slug, getToken)
    collections.members.on("status:cleaned-up", () => cache.delete(slug))
    cache.set(slug, collections)
    return collections
}

function reportFailure(promise: Promise<unknown>, success?: ToastOptions) {
    promise.then(
        () => success && toast.add(success),
        (error) => toast.add({ title: error instanceof Error ? error.message : "Something went wrong", type: "error" }),
    )
}

export function useWorkspaceMembers(slug: string) {
    const { getToken } = useAuthAdapter()
    const collections = collectionsFor(slug, getToken)
    const memberQuery = useLiveQuery(collections.members)
    const invitationQuery = useLiveQuery(collections.invitations)

    const handlers = useMemo(() => {
        const { members, invitations } = collections
        const base = `/api/workspaces/${encodeURIComponent(slug)}`
        const setMember = (
            user_id: string,
            change: Partial<Pick<WorkspaceMemberData, "role" | "status">>,
            success?: ToastOptions,
        ) =>
            reportFailure(
                members.update(user_id, (draft) => void Object.assign(draft, change)).when("settled"),
                success,
            )
        const onEnable = (user_id: string) => setMember(user_id, { status: "active" })

        return {
            onInvite: async (emails: string[], role: InviteRole) => {
                await liveSync.confirmed(() => api<SyncResponse>("POST", `${base}/members`, { emails, role }, getToken))
            },
            onCreateLink: async (email: string, role: InviteRole) => {
                let inviteUrl = ""
                await liveSync.confirmed(async () => {
                    const reply = await api<SyncResponse & { invite_url: string }>(
                        "POST",
                        `${base}/members`,
                        { emails: [email], role, send_email: false },
                        getToken,
                    )
                    inviteUrl = reply.invite_url
                    return reply
                })
                return inviteUrl
            },
            onChangeRole: (user_id: string, role: InviteRole) =>
                setMember(
                    user_id,
                    { role },
                    {
                        title: `${members.get(user_id)?.name} is now ${ROLE_LABEL[role].toLowerCase()}`,
                    },
                ),
            onDisable: (user_id: string) =>
                setMember(
                    user_id,
                    { status: "disabled" },
                    {
                        title: `${members.get(user_id)?.name} disabled`,
                        actionProps: { children: "Undo", onClick: () => onEnable(user_id) },
                    },
                ),
            onEnable,
            onResendInvite: (invitation_id: string) =>
                reportFailure(
                    liveSync.confirmed(() =>
                        api<SyncResponse>("POST", `${base}/invitations/${invitation_id}/resend`, {}, getToken),
                    ),
                    { title: `Invite resent to ${invitations.get(invitation_id)?.email}` },
                ),
            onRevokeInvite: (invitation_id: string) => {
                const title = `Invite to ${invitations.get(invitation_id)?.email} revoked`
                reportFailure(invitations.delete(invitation_id).when("settled"), { title })
            },
        }
    }, [collections, slug, getToken])

    return {
        members: memberQuery.data,
        invitations: invitationQuery.data,
        isLoading: memberQuery.isLoading || invitationQuery.isLoading,
        error:
            memberQuery.isSyncError || invitationQuery.isSyncError
                ? queryClient.getQueryState(workspaceQueryKey(slug, LIST_KEY))?.error
                : undefined,
        handlers,
    }
}
