import { Link } from "@tanstack/react-router"
import { useCallback, useDeferredValue, useMemo } from "react"
import { commandActions, commandIdsOf, openOverlay } from "@/commands"
import type { ProjectData } from "@/features/projects"
import { ReleasesList } from "./ReleasesList"
import { releaseLabel } from "./release-parts"
import { type ReleaseView, useProjectReleases, useTrashedReleases } from "./releases-data"
import type { ReleasesSearch } from "./releases-search"
import { useReleaseCommands } from "./use-release-commands"

const RELEASE_COMMAND_IDS = commandIdsOf("release")
const NO_RELEASES: readonly ReleaseView[] = []

export type ProjectReleasesProps = {
    workspace: string
    project: ProjectData
    search: ReleasesSearch
    query: string
    onClearSearch: () => void
}

export function ProjectReleases({ workspace, project, search, query, onClearSearch }: ProjectReleasesProps) {
    const { releases, isLoading, error, retry } = useProjectReleases(workspace, project.project_id)
    const isTrash = search.state === "trashed"
    const trash = useTrashedReleases(workspace, project.project_id, isTrash)
    const { releaseCommands, dialogs } = useReleaseCommands(workspace, project)
    const shown = isTrash ? (trash.data ?? NO_RELEASES) : releases
    const needle = useDeferredValue(query.trim().toLowerCase())

    const listed = useMemo(
        () =>
            shown
                .filter((release) => releaseLabel(release).toLowerCase().includes(needle))
                .map((release) => ({
                    ...release,
                    link: (
                        <Link
                            to="/$workspace/projects/$key/releases/$release_id"
                            params={{ workspace, key: project.key, release_id: release.release_id }}
                        />
                    ),
                })),
        [shown, needle, workspace, project.key],
    )
    const getActions = useCallback(
        (release_id: string) => {
            const release = shown.find((candidate) => candidate.release_id === release_id)
            if (!release) return []
            return commandActions(RELEASE_COMMAND_IDS, { workspace, release: releaseCommands(release) })
        },
        [shown, workspace, releaseCommands],
    )

    return (
        <>
            <ReleasesList
                releases={listed}
                isTrash={isTrash}
                isLoading={isTrash ? trash.isLoading : isLoading}
                error={(isTrash ? trash.error : error)?.message}
                onRetry={isTrash ? () => void trash.refetch() : retry}
                onNew={() => openOverlay("createRelease")}
                onClearSearch={shown.length > 0 && listed.length === 0 ? onClearSearch : undefined}
                getActions={getActions}
            />
            {dialogs}
        </>
    )
}
