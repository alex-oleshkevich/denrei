import { toast } from "@denrei/kit/components/ui/toast"
import { type ReactElement, useCallback, useState } from "react"
import type { CommandContext, ReleaseDialogKind } from "@/commands"
import type { ProjectData } from "@/features/projects"
import { ReleaseDialogs } from "./ReleaseDialogs"
import { ReleaseStatusPicker } from "./ReleaseStatusPicker"
import { type ReleaseStage, type ReleaseStatusData, releaseLabel } from "./release-parts"
import { type ReleaseView, useProjectReleases } from "./releases-data"

const report = (failure: unknown) =>
    toast.add({ title: failure instanceof Error ? failure.message : "Could not save the change", type: "error" })

const undoable = (title: string, undo: () => Promise<unknown>) =>
    toast.add({ title, actionProps: { children: "Undo", onClick: () => undo().catch(report) } })

export function useReleaseCommands(workspace: string, project: ProjectData, onDelete?: () => void) {
    const { releases, statuses, updateRelease, deleteRelease, restoreRelease } = useProjectReleases(
        workspace,
        project.project_id,
    )
    const [dialog, setDialog] = useState<{ kind: ReleaseDialogKind; release: ReleaseView }>()

    const firstOf = useCallback((stage: ReleaseStage) => statuses.find((status) => status.stage === stage), [statuses])

    const move = useCallback(
        (release: ReleaseView, target: ReleaseStatusData | undefined, title: string) => {
            if (!target) return
            const { release_id, stage, status_id } = release
            updateRelease(release_id, { status_id: target.id }).then(() => {
                // Undoing the reopen of a released release would record its app versions as live again.
                if (stage === "released") return toast.add({ title })
                return undoable(title, async () => {
                    // A canceled release reopens to a Planning status only.
                    if (target.stage === "canceled" && stage === "stabilizing")
                        await updateRelease(release_id, { status_id: firstOf("planning")?.id })
                    return updateRelease(release_id, { status_id })
                })
            }, report)
        },
        [updateRelease, firstOf],
    )

    const releaseCommands = useCallback(
        (release: ReleaseView): NonNullable<CommandContext["release"]> => {
            const { release_id, stage } = release
            const label = releaseLabel(release)
            const restore = () =>
                restoreRelease(release_id).then(() => toast.add({ title: `Restored ${label}` }), report)

            return {
                release_id,
                projectKey: project.key,
                title: label,
                stage,
                wasReleased: release.released_on !== null,
                isTrashed: release.deleted_at !== null,
                hasApps: release.apps.length > 0,
                openDialog: (kind) => setDialog({ kind, release }),
                cancel: () => move(release, firstOf("canceled"), `Canceled ${label}`),
                reopen: () =>
                    move(release, firstOf(stage === "released" ? "stabilizing" : "planning"), `Reopened ${label}`),
                remove: () => {
                    onDelete?.()
                    deleteRelease(release_id).then(() => undoable(`Deleted ${label}`, restore), report)
                },
                restore: () => void restore(),
            }
        },
        [project.key, move, firstOf, deleteRelease, restoreRelease, onDelete],
    )

    const statusPicker = (release: ReleaseView, trigger: ReactElement, open?: boolean) => (
        <ReleaseStatusPicker
            value={release.status_id}
            statuses={statuses}
            stage={release.stage}
            wasReleased={release.released_on !== null}
            onChange={(status_id) => {
                const target = statuses.find((status) => status.id === status_id)
                const label = releaseLabel(release)
                const title = target?.stage === "canceled" ? `Canceled ${label}` : `Moved ${label} to ${target?.name}`
                move(release, target, title)
            }}
            onRelease={() => setDialog({ kind: "ship", release })}
            open={open}
            onOpenChange={open ? () => setDialog(undefined) : undefined}
        >
            {trigger}
        </ReleaseStatusPicker>
    )

    const picking =
        dialog?.kind === "status" &&
        (releases.find((release) => release.release_id === dialog.release.release_id) ?? dialog.release)
    const dialogs = picking
        ? statusPicker(picking, <button type="button" aria-label="Change status" className="sr-only" />, true)
        : dialog &&
          dialog.kind !== "status" && (
              <ReleaseDialogs
                  key={`${dialog.kind}:${dialog.release.release_id}`}
                  workspace={workspace}
                  project_id={project.project_id}
                  dialog={{ kind: dialog.kind, release: dialog.release }}
                  onClose={() => setDialog(undefined)}
              />
          )

    return { releaseCommands, statusPicker, dialogs }
}
