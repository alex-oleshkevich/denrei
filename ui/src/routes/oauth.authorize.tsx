import { useQuery } from "@tanstack/react-query"
import { createFileRoute } from "@tanstack/react-router"
import { useState } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { homeRedirect, requireUser } from "@/auth/guards"
import {
    type ConsentDecision,
    ConsentInvalidScreen,
    ConsentLoadingScreen,
    ConsentScreen,
    RunnerConsentScreen,
} from "@/features/auth"
import { useWorkspaceProjects } from "@/features/projects"
import { api } from "@/lib/api"

const REQUEST_FIELDS = [
    "client_id",
    "redirect_uri",
    "response_type",
    "code_challenge",
    "code_challenge_method",
    "state",
    "resource",
    "scope",
] as const

const PROJECT_RESOURCE_PATH = /^\/mcp\/([A-Za-z][A-Za-z0-9]{1,4})\/?$/

function projectKeyOf(resource: string | undefined) {
    if (!resource || !URL.canParse(resource)) return undefined
    return new URL(resource).pathname.match(PROJECT_RESOURCE_PATH)?.[1]?.toUpperCase()
}

type AuthorizeSearch = Partial<Record<(typeof REQUEST_FIELDS)[number], string>>

export const Route = createFileRoute("/oauth/authorize")({
    validateSearch: (search): AuthorizeSearch =>
        Object.fromEntries(
            REQUEST_FIELDS.flatMap((field) => (typeof search[field] === "string" ? [[field, search[field]]] : [])),
        ),
    beforeLoad: async ({ context, location }) => {
        const user = await requireUser(context, location.href)
        if (user.workspaces.length === 0) throw homeRedirect(user)
        return { user }
    },
    component: AuthorizeRoute,
})

function AuthorizeRoute() {
    const search = Route.useSearch()
    const { user } = Route.useRouteContext()
    const { getToken } = useAuthAdapter()
    const [workspace, setWorkspace] = useState(user.workspaces[0]?.slug ?? "")
    const projects = useWorkspaceProjects(workspace)
    const clientId = search.client_id ?? ""
    const client = useQuery({
        queryKey: ["oauth-client", clientId],
        queryFn: () =>
            api<{ name: string; runner: boolean }>(
                "GET",
                `/api/oauth/clients/${encodeURIComponent(clientId)}`,
                undefined,
                getToken,
            ),
        enabled: clientId !== "",
        retry: false,
    })

    if (clientId === "" || client.isError || !URL.canParse(search.redirect_uri ?? "")) return <ConsentInvalidScreen />
    if (!client.data) return <ConsentLoadingScreen />

    const decide = async (decision: ConsentDecision) => {
        const { redirect_url } = await api<{ redirect_url: string }>(
            "POST",
            "/api/oauth/consent",
            { request: search, ...decision },
            getToken,
        )
        window.location.assign(redirect_url)
    }

    const Screen = client.data.runner ? RunnerConsentScreen : ConsentScreen

    return (
        <Screen
            clientName={client.data.name}
            projectKey={projectKeyOf(search.resource)}
            canWrite={search.scope === undefined || search.scope.includes("write")}
            workspaces={user.workspaces}
            workspace={workspace}
            onWorkspaceChange={setWorkspace}
            projects={projects.projects}
            isLoadingProjects={projects.isLoading}
            isProjectsError={Boolean(projects.error)}
            onDecide={decide}
        />
    )
}
