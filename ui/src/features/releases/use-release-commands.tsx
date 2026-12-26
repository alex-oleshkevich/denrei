import { toast } from "@denrei/kit/components/ui/toast"
import { useCallback, useState } from "react"
import type { CommandContext, ReleaseStageTarget } from "@/commands"
import type { ProjectData } from "@/features/projects"
import { type ReleaseDialogState, ReleaseDialogs } from "./ReleaseDialogs"
import { RELEASE_STAGE, releaseLabel } from "./release-parts"
import { type ReleaseView, useProjectReleases } from "./releases-data"

const report = (failure: unknown) =>
    toast.add({ title: failure instanceof Error ? failure.message : "Could not save the change", type: "error" })

const undoable = (title: string, undo: () => Promise<unknown>) =>
    toast.add({ title, actionProps: { children: "Undo", onClick: () => undo().catch(report) } })

export function useReleaseCommands(workspace: string, project: ProjectData, onDelete?: () => void) {
    const { updateRelease, deleteRelease, restoreRelease } = useProjectReleases(workspace, project.project_id)
    const [dialog, setDialog] = useState<ReleaseDialogState>()

    const releaseCommands = useCallback(
        (release: ReleaseView): NonNullable<CommandContext["release"]> => {
            const { release_id, stage } = release
            const label = releaseLabel(release)

            const move = (target: ReleaseStageTarget, title: string) =>
                updateRelease(release_id, { stage: target }).then(() => {
                    // Undoing the reopen of a released release would record its app versions as live again.
                    if (stage === "released") return toast.add({ title })
                    return undoable(title, async () => {
                        // A canceled release reopens to Planned only.
                        if (target === "canceled" && stage === "in_progress")
                            await updateRelease(release_id, { stage: "planned" })
                        return updateRelease(release_id, { status_id: release.status_id })
                    })
                }, report)
            const restore = () =>
                restoreRelease(release_id).then(() => toast.add({ title: `Restored ${label}` }), report)

            return {
                release_id,
                projectKey: project.key,
                title: label,
                stage,
                wasReleased: release.released_on !== null,
                isTrashed: release.deleted_at !== null,
                openDialog: (kind) => setDialog({ kind, release }),
                moveTo: (target) =>
                    void move(
                        target,
                        target === "canceled" ? `Canceled ${label}` : `Moved ${label} to ${RELEASE_STAGE[target].name}`,
                    ),
                reopen: () => void move(stage === "released" ? "in_progress" : "planned", `Reopened ${label}`),
                remove: () => {
                    onDelete?.()
                    deleteRelease(release_id).then(() => undoable(`Deleted ${label}`, restore), report)
                },
                restore: () => void restore(),
            }
        },
        [project.key, updateRelease, deleteRelease, restoreRelease, onDelete],
    )

    const dialogs = dialog && (
        <ReleaseDialogs
            key={`${dialog.kind}:${dialog.release.release_id}`}
            workspace={workspace}
            project_id={project.project_id}
            dialog={dialog}
            onClose={() => setDialog(undefined)}
        />
    )

    return { releaseCommands, dialogs }
}
