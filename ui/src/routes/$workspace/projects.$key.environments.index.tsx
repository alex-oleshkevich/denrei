import { createFileRoute } from "@tanstack/react-router"
import { EnvironmentsPage } from "@/features/environments"
import { useDocumentTitle } from "@/lib/document-title"
import { MANAGER_ROLES } from "@/lib/roles"

type EnvironmentsSearch = { environment?: string }

export const Route = createFileRoute("/$workspace/projects/$key/environments/")({
    staticData: { scrollsInside: true, createCommand: "new-environment" },
    validateSearch: (search: Record<string, unknown>): EnvironmentsSearch => ({
        environment: typeof search.environment === "string" ? search.environment : undefined,
    }),
    component: ProjectEnvironmentsRoute,
})

function ProjectEnvironmentsRoute() {
    const { workspace, key: routeKey } = Route.useParams()
    const { environment } = Route.useSearch()
    const { workspace: membership } = Route.useRouteContext()
    const key = routeKey.toUpperCase()
    useDocumentTitle(["Environments", key])
    return (
        <EnvironmentsPage
            workspace={workspace}
            projectKey={key}
            environment_id={environment}
            canManage={MANAGER_ROLES.includes(membership.role)}
        />
    )
}
