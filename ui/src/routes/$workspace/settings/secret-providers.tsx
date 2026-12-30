import { SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { createFileRoute, Link } from "@tanstack/react-router"
import { SecretProviders } from "@/features/settings/secrets/SecretSettings"
import { SettingsPage } from "@/layouts/SettingsLayout"
import { MANAGER_ROLES } from "@/lib/roles"

export const Route = createFileRoute("/$workspace/settings/secret-providers")({
    staticData: { title: "Secret providers · Settings" },
    validateSearch: (search: Record<string, unknown>): { add?: boolean } => ({ add: search.add === true }),
    component: ProvidersRoute,
})

function ProvidersRoute() {
    const { workspace } = Route.useParams()
    const { user } = Route.useRouteContext()
    const { add } = Route.useSearch()
    const navigate = Route.useNavigate()
    const role = user.workspaces.find((membership) => membership.slug === workspace)?.role ?? ""
    return (
        <SettingsPage>
            <SettingsTitle
                title="Secret providers"
                description="Connect Vault or 1Password for projects in this workspace. Built-in storage is always available."
            />
            {MANAGER_ROLES.includes(role) ? (
                <SecretProviders
                    key={workspace}
                    workspace={workspace}
                    adding={add}
                    onClose={() => void navigate({ search: {}, replace: true })}
                    addLink={<Link replace to={Route.to} params={{ workspace }} search={{ add: true }} />}
                />
            ) : (
                <p>Only workspace owners and admins can manage providers.</p>
            )}
        </SettingsPage>
    )
}
