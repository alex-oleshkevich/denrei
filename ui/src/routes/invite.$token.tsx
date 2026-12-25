import { useQuery } from "@tanstack/react-query"
import { createFileRoute, useRouter } from "@tanstack/react-router"
import { useAuthAdapter } from "@/auth/adapter"
import { useAcceptInvitation, useSignOut } from "@/auth/mutations"
import { meQuery } from "@/auth/queries"
import { type InvitationPreview, InviteLoadingScreen, InviteScreen, InviteUnavailableScreen } from "@/features/auth"
import { ApiError, api } from "@/lib/api"

const HTTP_NOT_FOUND = 404

export const Route = createFileRoute("/invite/$token")({ staticData: { title: "Invite" }, component: InviteRoute })

function InviteRoute() {
    const { token } = Route.useParams()
    const { config } = Route.useRouteContext()
    const { getToken } = useAuthAdapter()
    const router = useRouter()
    const accept = useAcceptInvitation(token)
    const signOut = useSignOut()
    const me = useQuery(meQuery(getToken))
    const invitation = useQuery({
        queryKey: ["invitation", token],
        queryFn: () => api<InvitationPreview>("GET", `/api/invitations/${encodeURIComponent(token)}`),
        retry: false,
    })

    if (invitation.error instanceof ApiError && invitation.error.status === HTTP_NOT_FOUND) {
        return <InviteUnavailableScreen />
    }
    if (invitation.error) throw invitation.error
    if (!invitation.data || me.isPending) return <InviteLoadingScreen />

    return (
        <InviteScreen
            invitation={invitation.data}
            viewer={me.data ?? null}
            signupOpen={config.signup_open}
            returnTo={`/invite/${encodeURIComponent(token)}`}
            onAccept={async () => {
                const workspace = await accept.mutateAsync()
                await router.navigate({ to: "/$workspace/", params: { workspace } })
            }}
            onSignOut={() => signOut.mutate()}
        />
    )
}
