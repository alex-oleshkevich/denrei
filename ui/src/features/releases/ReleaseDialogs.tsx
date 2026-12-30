import { PickerList, PickerPopover } from "@denrei/kit/components/app/pickers"
import { toast } from "@denrei/kit/components/ui/toast"
import { useMutation, useQuery } from "@tanstack/react-query"
import { useRef, useState } from "react"
import type { ReleaseDialogKind } from "@/commands"
import { useDeliveryCategory, useDeliveryStatuses, useProjectApps } from "@/features/apps"
import { workspaceQueryKey } from "@/lib/live/sync"
import { DeliveryStatusPicker } from "./DeliveryStatusPicker"
import { ReleaseDialog } from "./ReleaseDialog"
import { ChangeAppsDialog, ChangeVersionDialog, RenameReleaseDialog, TargetDateDialog } from "./release-dialogs"
import { useReleaseLeftovers } from "./release-leftovers"
import { releaseLabel } from "./release-parts"
import { toReadinessReason } from "./release-refs"
import { type ReleaseChange, type ReleaseView, useProjectReleases } from "./releases-data"
import { useDeliveryChange } from "./use-delivery-change"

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
        case "delivery":
            return <DeliveryCommand workspace={workspace} project_id={project_id} release={release} onClose={onClose} />
    }
}

type ReleaseCommandProps = Omit<ReleaseDialogsProps, "dialog"> & { release: ReleaseView }

function ShipDialog({ workspace, project_id, release, onClose }: ReleaseCommandProps) {
    const { shipRelease } = useProjectReleases(workspace, project_id)
    const { apps } = useProjectApps(workspace, project_id)
    const categoryOf = useDeliveryCategory(workspace, project_id)
    const { reasons, unfinished, nextRelease, isChecking, error } = useReleaseLeftovers(
        workspace,
        project_id,
        release.release_id,
    )
    const deliveries = release.apps.map((app) => `${app.app_id}:${app.delivery_status_id}`)
    const notLive = useQuery({
        queryKey: workspaceQueryKey(workspace, "delivery-categories", ...deliveries),
        queryFn: async () => {
            const categories = await Promise.all(
                release.apps.map((app) => categoryOf(app.app_id, app.delivery_status_id)),
            )
            return release.apps.filter((_, index) => categories[index] !== "live").map((app) => app.app_id)
        },
    })
    const ship = useMutation({
        mutationFn: ({ released_on, move_to }: { released_on: string; move_to?: string }) =>
            shipRelease(release.release_id, released_on, move_to),
        onSuccess: () => {
            toast.add({ title: `Released ${releaseLabel(release)}`, type: "success" })
            onClose()
        },
    })

    return (
        <ReleaseDialog
            release={release}
            reasons={reasons.map((reason) => toReadinessReason(workspace, reason))}
            unfinished={unfinished}
            appsNotLive={apps.filter((app) => notLive.data?.includes(app.app_id)).map((app) => app.name)}
            nextReleaseLabel={nextRelease?.label ?? null}
            isChecking={isChecking || notLive.isLoading}
            isPending={ship.isPending}
            error={ship.error ?? error ?? notLive.error}
            onOpenChange={(open) => !open && onClose()}
            onRelease={(released_on, isMoving) =>
                ship.mutate({ released_on, move_to: isMoving ? nextRelease?.release_id : undefined })
            }
        />
    )
}

const hiddenTrigger = <button type="button" aria-label="Change delivery status" className="sr-only" />

function DeliveryCommand({ workspace, project_id, release, onClose }: ReleaseCommandProps) {
    const { apps } = useProjectApps(workspace, project_id)
    const { pick, confirmation } = useDeliveryChange(workspace, project_id, release, onClose)
    const [app_id, setAppId] = useState<string>()
    const delivered = release.apps.find((app) => app.app_id === app_id)

    if (confirmation) return confirmation
    if (delivered)
        return (
            <AppDeliveryPicker
                workspace={workspace}
                project_id={project_id}
                app_id={delivered.app_id}
                value={delivered.delivery_status_id}
                onPick={(delivery_status_id) => void pick(delivered.app_id, delivery_status_id)}
                onClose={onClose}
            />
        )
    return (
        <PickerPopover open onOpenChange={(open) => !open && onClose()} trigger={hiddenTrigger} title="Delivery status">
            <PickerList
                options={apps
                    .filter((app) => release.apps.some((candidate) => candidate.app_id === app.app_id))
                    .map((app) => ({ value: app.app_id, label: app.name }))}
                isSelected={() => false}
                onSelect={setAppId}
                placeholder="Change delivery status of…"
            />
        </PickerPopover>
    )
}

type AppDeliveryPickerProps = {
    workspace: string
    project_id: string
    app_id: string
    value: string
    onPick: (delivery_status_id: string) => void
    onClose: () => void
}

function AppDeliveryPicker({ workspace, project_id, app_id, value, onPick, onClose }: AppDeliveryPickerProps) {
    const { statuses } = useDeliveryStatuses(workspace, project_id, app_id)
    // A choice closes the picker too, and the command goes on to the confirmation.
    const hasPicked = useRef(false)
    const [isOpen, setOpen] = useState(true)

    return (
        <DeliveryStatusPicker
            open={isOpen}
            onOpenChange={(open) => {
                setOpen(open)
                if (!open && !hasPicked.current) onClose()
            }}
            value={value}
            statuses={statuses}
            onChange={(delivery_status_id) => {
                hasPicked.current = true
                onPick(delivery_status_id)
            }}
        >
            {hiddenTrigger}
        </DeliveryStatusPicker>
    )
}
