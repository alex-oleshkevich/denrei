import { ErrorState } from "@denrei/kit/components/app/route-states"
import { SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { createFileRoute, Link } from "@tanstack/react-router"
import { useDropOverlayRequest } from "@/commands"
import { useLabelSettings, useTrashedLabels } from "@/features/issues"
import { LabelsSettings, parseLabelsSearch } from "@/features/settings"
import { SettingsPage } from "@/layouts/SettingsLayout"
import { useWorkspaceAccess } from "@/layouts/use-live-sync"

export const Route = createFileRoute("/$workspace/settings/labels")({
    staticData: { title: "Labels · Settings" },
    validateSearch: parseLabelsSearch,
    component: LabelsRoute,
})

function LabelsRoute() {
    const { workspace } = Route.useParams()
    const hasAccess = useWorkspaceAccess(workspace)
    const search = Route.useSearch()
    const navigate = Route.useNavigate()
    const trash = useTrashedLabels(workspace, null, search.trashed === true)
    const {
        labels,
        groups,
        mergeTargets,
        isLoading,
        error,
        createLabel,
        updateLabel,
        mergeLabel,
        deleteLabel,
        restoreLabel,
    } = useLabelSettings(workspace, null)
    const home = <Link to="/" />
    useDropOverlayRequest("createLabel", !hasAccess || Boolean(error))

    if (!hasAccess) {
        return (
            <ErrorState
                line="You no longer have access to this workspace."
                onReload={() => location.reload()}
                home={home}
            />
        )
    }
    if (error) return <ErrorState line="Could not load labels." onReload={() => location.reload()} home={home} />

    return (
        <SettingsPage>
            <SettingsTitle title="Labels" description="Labels every project in the workspace can use." />
            {isLoading ? (
                <Skeleton className="h-48 w-full" />
            ) : (
                <LabelsSettings
                    labels={labels}
                    groups={groups}
                    mergeTargets={mergeTargets}
                    onCreate={createLabel}
                    onUpdate={updateLabel}
                    onMerge={mergeLabel}
                    onDelete={deleteLabel}
                    onRestore={restoreLabel}
                    search={search}
                    onSearchChange={(next) => navigate({ search: next, replace: true })}
                    trash={{
                        labels: trash.labels,
                        isLoading: trash.isLoading,
                        error: trash.error?.message,
                        onRetry: trash.retry,
                    }}
                />
            )}
        </SettingsPage>
    )
}
