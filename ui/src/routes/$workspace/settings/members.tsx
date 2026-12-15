import { ErrorState, NotFoundState } from "@denrei/kit/components/app/route-states"
import { SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { createFileRoute, Link } from "@tanstack/react-router"
import { useDropOverlayRequest } from "@/commands"
import { MembersSection, parseMemberSearch, useWorkspaceMembers } from "@/features/settings"
import { SettingsPage } from "@/layouts/SettingsLayout"
import { useWorkspaceAccess } from "@/layouts/use-live-sync"
import { ApiError } from "@/lib/api"
import { MANAGER_ROLES } from "@/lib/roles"

const HTTP_NOT_FOUND = 404

export const Route = createFileRoute("/$workspace/settings/members")({
    staticData: { title: "Members · Settings" },
    validateSearch: parseMemberSearch,
    component: MembersRoute,
})

function MembersRoute() {
    const { workspace } = Route.useParams()
    const { user } = Route.useRouteContext()
    const search = Route.useSearch()
    const navigate = Route.useNavigate()
    const hasAccess = useWorkspaceAccess(workspace)
    const { members, invitations, isLoading, error, handlers } = useWorkspaceMembers(workspace)
    const role = user.workspaces.find((membership) => membership.slug === workspace)?.role ?? ""
    const home = <Link to="/" />
    useDropOverlayRequest("inviteMembers", !hasAccess || (error instanceof ApiError && error.status === HTTP_NOT_FOUND))

    if (!hasAccess) {
        return (
            <ErrorState
                line="You no longer have access to this workspace."
                onReload={() => location.reload()}
                home={home}
            />
        )
    }
    if (error instanceof ApiError && error.status === HTTP_NOT_FOUND) return <NotFoundState home={home} />

    return (
        <SettingsPage wide>
            <SettingsTitle title="Members" description="Who belongs to this workspace, and their roles." />
            <MembersSection
                members={members}
                invitations={invitations}
                current_user_id={user.user_id}
                canManage={MANAGER_ROLES.includes(role)}
                search={search}
                onSearchChange={(next) => navigate({ search: next, replace: true })}
                isLoading={isLoading}
                error={error ? "Could not load members. Try again." : undefined}
                {...handlers}
            />
        </SettingsPage>
    )
}
