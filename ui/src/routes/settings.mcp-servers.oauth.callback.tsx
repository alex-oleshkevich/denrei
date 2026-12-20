import { buttonVariants } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import { ArrowLeft } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { homeRedirect, requireUser } from "@/auth/guards"
import { type McpServer, OAUTH_WORKSPACE_KEY } from "@/features/settings/mcp/mcp-servers-data"
import { AuthLayout } from "@/layouts/AuthLayout"
import { api, apiErrorMessage } from "@/lib/api"

type CallbackSearch = { code?: string; state?: string; iss?: string; error?: string }

const CALLBACK_FIELDS = ["code", "state", "iss", "error"] as const

export const Route = createFileRoute("/settings/mcp-servers/oauth/callback")({
    staticData: { title: "Connecting MCP server" },
    validateSearch: (search): CallbackSearch =>
        Object.fromEntries(
            CALLBACK_FIELDS.flatMap((field) => (typeof search[field] === "string" ? [[field, search[field]]] : [])),
        ),
    beforeLoad: async ({ context, location }) => {
        const user = await requireUser(context, location.href)
        if (user.workspaces.length === 0) throw homeRedirect(user)
        return { user }
    },
    component: McpOauthCallbackRoute,
})

function McpOauthCallbackRoute() {
    const { code, state, iss, error } = Route.useSearch()
    const { user } = Route.useRouteContext()
    const { getToken } = useAuthAdapter()
    const navigate = useNavigate()
    // The tab that started the sign-in stored its workspace; the server checks it against the encrypted state.
    const [workspace] = useState(() => sessionStorage.getItem(OAUTH_WORKSPACE_KEY))
    const [failure, setFailure] = useState<string>()
    const isStarted = useRef(false)

    useEffect(() => {
        if (isStarted.current) return
        isStarted.current = true
        sessionStorage.removeItem(OAUTH_WORKSPACE_KEY)
        if (!code || !state || !workspace) {
            setFailure(error === "access_denied" ? "The server denied access." : "The sign-in did not finish.")
            return
        }

        const path = `/api/workspaces/${encodeURIComponent(workspace)}/mcp-oauth/callback`
        api<McpServer>("POST", path, { code, state, iss }, getToken).then(
            (server) => {
                toast.add({ title: `Connected ${server.name}` })
                void navigate({
                    to: "/$workspace/settings/mcp-servers/$mcp_server_id",
                    params: { workspace, mcp_server_id: server.mcp_server_id },
                    replace: true,
                })
            },
            (cause) => setFailure(apiErrorMessage(cause)),
        )
    }, [code, state, iss, error, workspace, getToken, navigate])

    if (!failure) {
        return (
            <main className="grid min-h-dvh place-items-center">
                <h1 className="text-fg-tertiary text-ui">Connecting…</h1>
            </main>
        )
    }

    return (
        <AuthLayout title="We couldn't finish connecting this server." description={failure}>
            <Link
                to="/$workspace/settings/mcp-servers"
                params={{ workspace: workspace ?? user.workspaces[0]?.slug ?? "" }}
                replace
                className={buttonVariants({ size: "lg" })}
            >
                <ArrowLeft />
                Back to MCP servers
            </Link>
        </AuthLayout>
    )
}
