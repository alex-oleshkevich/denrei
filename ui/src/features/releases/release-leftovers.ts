import { CLOSED_CATEGORIES, useProjectStatuses } from "@/features/issues"
import { releaseLabel } from "./release-parts"
import { toIssueRef } from "./release-refs"
import { useProjectReleases, useRelease } from "./releases-data"

/** What releasing this release now would leave behind, and where it can go. */
export function useReleaseLeftovers(workspace: string, project_id: string, release_id: string) {
    const projectReleases = useProjectReleases(workspace, project_id)
    const { detail, isLoading, error } = useRelease(workspace, project_id, release_id)
    const issueStatuses = useProjectStatuses(workspace, project_id)
    const openStatusIds = new Set(
        issueStatuses.statuses
            .filter((status) => !CLOSED_CATEGORIES.includes(status.category))
            .map((status) => status.status_id),
    )
    const unfinished = (detail?.issues ?? []).filter((issue) => openStatusIds.has(issue.status_id))
    // The list is in target date, then creation order, so the first planned one is the next.
    const next = projectReleases.releases.find(
        (candidate) => candidate.stage === "planning" && candidate.release_id !== release_id,
    )

    const isChecking = isLoading || projectReleases.isLoading || issueStatuses.isLoading

    return {
        reasons: isChecking ? [] : (detail?.readiness?.reasons ?? []),
        unfinished: isChecking || projectReleases.error ? [] : unfinished.map((issue) => toIssueRef(workspace, issue)),
        nextRelease: next && { release_id: next.release_id, label: releaseLabel(next) },
        isChecking,
        error: error ?? projectReleases.error ?? issueStatuses.error,
    }
}
