import { useLiveQuery } from "@tanstack/react-db"
import { useQuery } from "@tanstack/react-query"
import { useEffect, useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import type { AvatarHue } from "@/components/app/people"
import { toast } from "@/components/ui/toast"
import { ApiError, api, type TokenGetter } from "@/lib/api"
import { createWorkspaceCollection, liveSync } from "@/lib/live"
import { workspaceQueryKey } from "@/lib/live/sync"
import { queryClient } from "@/lib/query-client"
import type { InvitationData, WorkspaceMemberData } from "./MembersSection"
import type { InviteRole } from "./roles"

const MEMBERS_MODEL = "workspace_members"
const INVITATIONS_MODEL = "workspace_invitations"
const LIST_KEY = "members-list"

type MemberView = Omit<WorkspaceMemberData, "hue">
const AVATAR_HUE: AvatarHue = "indigo"
type SyncResponse = { sync_id: number }
type MemberList = { members: MemberView[]; invitations: InvitationData[] }

export function splitMemberList(list: MemberList) {
    return { members: list.members.map((member) => ({ ...member, hue: AVATAR_HUE })), invitations: list.invitations }
}

const listQuery = (slug: string, getToken: TokenGetter) => ({
    queryKey: workspaceQueryKey(slug, LIST_KEY),
    retry: false,
    queryFn: () => api<MemberList>("GET", `/api/workspaces/${encodeURIComponent(slug)}/members`, undefined, getToken),
})

export function createMemberCollections(slug: string, getToken: TokenGetter) {
    const base = `/api/workspaces/${encodeURIComponent(slug)}`
    // Both collections and the page read one request: a fetch already in flight is shared, a later one asks again.
    const fetchList = () => queryClient.fetchQuery(listQuery(slug, getToken)).then(splitMemberList)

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

type Collections = ReturnType<typeof createMemberCollections>
type CacheEntry = { collections: Collections; holders: number }

const cache = new Map<string, CacheEntry>()

function acquire(slug: string, getToken: TokenGetter): CacheEntry {
    let entry = cache.get(slug)
    if (!entry) {
        entry = { collections: createMemberCollections(slug, getToken), holders: 0 }
        cache.set(slug, entry)
    }
    return entry
}

// StrictMode unmounts and remounts at once, so teardown waits a tick to see whether anyone still holds the collections.
function release(slug: string, entry: CacheEntry) {
    entry.holders--
    setTimeout(() => {
        if (entry.holders > 0 || cache.get(slug) !== entry) return
        cache.delete(slug)
        void entry.collections.members.cleanup()
        void entry.collections.invitations.cleanup()
        for (const key of [MEMBERS_MODEL, INVITATIONS_MODEL, LIST_KEY]) {
            queryClient.removeQueries({ queryKey: workspaceQueryKey(slug, key) })
        }
    })
}

function reportFailure(promise: Promise<unknown>) {
    promise.catch((error) => {
        if (error instanceof ApiError) toast.add({ title: error.message, type: "error" })
    })
}

export function useWorkspaceMembers(slug: string) {
    const { getToken } = useAuthAdapter()
    const entry = acquire(slug, getToken)

    useEffect(() => {
        entry.holders++
        return () => release(slug, entry)
    }, [slug, entry])

    const list = useQuery(listQuery(slug, getToken))
    const memberQuery = useLiveQuery(entry.collections.members)
    const invitationQuery = useLiveQuery(entry.collections.invitations)

    const handlers = useMemo(() => {
        const { members, invitations } = entry.collections
        const base = `/api/workspaces/${encodeURIComponent(slug)}`
        const setMember = (user_id: string, change: Partial<Pick<MemberView, "role" | "status">>) =>
            reportFailure(members.update(user_id, (draft) => void Object.assign(draft, change)).when("settled"))

        return {
            onInvite: async (emails: string[], role: InviteRole) => {
                await liveSync.confirmed(() => api<SyncResponse>("POST", `${base}/members`, { emails, role }, getToken))
            },
            onChangeRole: (user_id: string, role: InviteRole) => setMember(user_id, { role }),
            onDisable: (user_id: string) => setMember(user_id, { status: "disabled" }),
            onEnable: (user_id: string) => setMember(user_id, { status: "active" }),
            onResendInvite: (invitation_id: string) =>
                reportFailure(
                    liveSync.confirmed(() =>
                        api<SyncResponse>("POST", `${base}/invitations/${invitation_id}/resend`, {}, getToken),
                    ),
                ),
            onRevokeInvite: (invitation_id: string) => reportFailure(invitations.delete(invitation_id).when("settled")),
        }
    }, [entry, slug, getToken])

    return {
        members: memberQuery.data,
        invitations: invitationQuery.data,
        isLoading: !list.error && (list.isPending || memberQuery.isLoading || invitationQuery.isLoading),
        error: list.error,
        handlers,
    }
}
