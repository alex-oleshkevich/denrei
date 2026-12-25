import { toast } from "@denrei/kit/components/ui/toast"
import { useMutation } from "@tanstack/react-query"
import type { ReleaseDialogKind } from "@/commands"
import { useProjectApps } from "@/features/apps"
import { ReleaseDialog } from "./ReleaseDialog"
import { ChangeAppsDialog, ChangeVersionDialog, RenameReleaseDialog, TargetDateDialog } from "./release-dialogs"
import { releaseLabel } from "./release-parts"
import { toReadinessReason } from "./release-refs"
import { type ReleaseChange, type ReleaseView, useProjectReleases, useRelease } from "./releases-data"

export type ReleaseDialogState = { kind: Exclude<ReleaseDialogKind, "status">; release: ReleaseView }

export type ReleaseDialogsProps = {
    workspace: string
    project_id: string
    dialog: ReleaseDialogState
    onClose: () => void
}

export function ReleaseDialogs({ workspace, project_id, dialog, onClose }: ReleaseDialogsProps) {
    const { apps } = useProjectApps(workspace, project_id)
    const { releases, updateRelease } = useProjectReleases(workspace, project_id)
    const { kind } = dialog
    const release = releases.find((candidate) => candidate.release_id === dialog.release.release_id) ?? dialog.release
    const save = useMutation({
        mutationFn: (change: ReleaseChange) => updateRelease(release.release_id, change),
        onSuccess: (reply) => {
            if (reply.version_hint)
                toast.add({ title: `Saved ${releaseLabel(reply.release)}`, description: reply.version_hint })
            onClose()
        },
    })
    const state = { isPending: save.isPending, error: save.error, onClose }

    switch (kind) {
        case "ship":
            return <ShipDialog workspace={workspace} project_id={project_id} release={release} onClose={onClose} />
        case "version":
            return <ChangeVersionDialog {...state} release={release} onSubmit={(version) => save.mutate({ version })} />
        case "name":
            return <RenameReleaseDialog {...state} release={release} onSubmit={(name) => save.mutate({ name })} />
        case "target_date":
            return (
                <TargetDateDialog
                    {...state}
                    release={release}
                    onSubmit={(target_date) => save.mutate({ target_date })}
                />
            )
        case "apps":
            return (
                <ChangeAppsDialog
                    {...state}
                    release={release}
                    apps={apps}
                    onSubmit={(next) => save.mutate({ apps: next })}
                />
            )
    }
}

type ShipDialogProps = Omit<ReleaseDialogsProps, "dialog"> & { release: ReleaseView }

function ShipDialog({ workspace, project_id, release, onClose }: ShipDialogProps) {
    const { shipRelease } = useProjectReleases(workspace, project_id)
    const { detail, isLoading, error } = useRelease(workspace, project_id, release.release_id)
    const ship = useMutation({
        mutationFn: (released_on: string) => shipRelease(release.release_id, released_on),
        onSuccess: () => {
            toast.add({ title: `Released ${releaseLabel(release)}`, type: "success" })
            onClose()
        },
    })

    return (
        <ReleaseDialog
            release={release}
            reasons={(detail?.readiness?.reasons ?? []).map((reason) => toReadinessReason(workspace, reason))}
            isChecking={isLoading}
            isPending={ship.isPending}
            error={ship.error ?? error}
            onOpenChange={(open) => !open && onClose()}
            onRelease={(released_on) => ship.mutate(released_on)}
        />
    )
}
