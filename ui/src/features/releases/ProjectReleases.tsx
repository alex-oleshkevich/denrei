import { CollapsibleLabel } from "@denrei/kit/components/app/responsive"
import { Button } from "@denrei/kit/components/ui/button"
import { Link } from "@tanstack/react-router"
import { Plus } from "lucide-react"
import { useCallback, useDeferredValue, useMemo, useState } from "react"
import { commandActions, commandIdsOf, openOverlay } from "@/commands"
import { useProjectApps } from "@/features/apps"
import { type ProjectData, ProjectHeader } from "@/features/projects"
import { ReleasesList } from "./ReleasesList"
import { ReleasesToolbar } from "./ReleasesToolbar"
import { type ReleaseView, useProjectReleases, useTrashedReleases } from "./releases-data"
import { type ReleasesSearch, visibleReleases } from "./releases-search"
import { useReleaseCommands } from "./use-release-commands"

const RELEASE_COMMAND_IDS = commandIdsOf("release")
const NO_RELEASES: readonly ReleaseView[] = []

export type ProjectReleasesProps = {
    workspace: string
    project: ProjectData
    search: ReleasesSearch
    onSearchChange: (next: ReleasesSearch) => void
}

export function ProjectReleases({ workspace, project, search, onSearchChange }: ProjectReleasesProps) {
    const [query, setQuery] = useState("")
    const { releases, isLoading, error, retry } = useProjectReleases(workspace, project.project_id)
    const projectApps = useProjectApps(workspace, project.project_id)
    const isTrash = search.state === "trashed"
    const trash = useTrashedReleases(workspace, project.project_id, isTrash)
    const { releaseCommands, dialogs } = useReleaseCommands(workspace, project)
    const shown = isTrash ? (trash.data ?? NO_RELEASES) : releases
    const needle = useDeferredValue(query.trim().toLowerCase())

    const appNames = useMemo(
        () => new Map(projectApps.apps.map(({ app_id, name }) => [app_id, name])),
        [projectApps.apps],
    )
    const listed = useMemo(
        () =>
            visibleReleases(shown, search, needle).map((release) => ({
                ...release,
                listedApps: release.apps
                    .flatMap((app) => {
                        const name = appNames.get(app.app_id)
                        return name ? [{ ...app, name }] : []
                    })
                    .sort(
                        (a, b) => Number(b.delivery_category === "failed") - Number(a.delivery_category === "failed"),
                    ),
                link: (
                    <Link
                        to="/$workspace/projects/$key/releases/$release_id"
                        params={{ workspace, key: project.key, release_id: release.release_id }}
                    />
                ),
            })),
        [shown, search, needle, appNames, workspace, project.key],
    )
    const getActions = useCallback(
        (release: ReleaseView) => commandActions(RELEASE_COMMAND_IDS, { workspace, release: releaseCommands(release) }),
        [workspace, releaseCommands],
    )

    return (
        <>
            <ProjectHeader
                workspace={workspace}
                projectKey={project.key}
                crumbs={[{ label: "Releases" }]}
                create={
                    <Button variant="ghost" onClick={() => openOverlay("createRelease")}>
                        <Plus />
                        <CollapsibleLabel>New release</CollapsibleLabel>
                    </Button>
                }
                toolbar={
                    <ReleasesToolbar
                        search={search}
                        apps={projectApps.apps}
                        query={query}
                        onQueryChange={setQuery}
                        onSearchChange={onSearchChange}
                    />
                }
            />
            <ReleasesList
                releases={listed}
                search={search}
                hasReleases={releases.length > 0 || shown.length > 0}
                isLoading={(isTrash ? trash.isLoading : isLoading) || projectApps.isLoading}
                error={((isTrash ? trash.error : error) ?? projectApps.error)?.message}
                onRetry={() => {
                    if (isTrash) trash.refetch()
                    else retry()
                    projectApps.retry()
                }}
                onSearchChange={onSearchChange}
                onNew={() => openOverlay("createRelease")}
                onClearFilters={
                    needle || search.app
                        ? () => {
                              setQuery("")
                              onSearchChange({ ...search, app: undefined })
                          }
                        : undefined
                }
                onRestore={(release) => releaseCommands(release).restore()}
                getActions={getActions}
            />
            {dialogs}
        </>
    )
}
