import { toast } from "@denrei/kit/components/ui/toast"
import { useState } from "react"
import { useDeliveryCategory, useProjectApps } from "@/features/apps"
import { LiveDeliveryDialog } from "./release-dialogs"
import { useReleaseLeftovers } from "./release-leftovers"
import { isOpenRelease } from "./release-parts"
import { type ReleaseView, useProjectReleases } from "./releases-data"

export type DeliveryRelease = Pick<ReleaseView, "release_id" | "version" | "name" | "stage" | "apps">

type Change = { app_id: string; delivery_status_id: string }

const report = (failure: unknown) =>
    toast.add({ title: failure instanceof Error ? failure.message : "Could not save the change", type: "error" })

/** Changes an app's delivery status, and asks first when the change releases the release. */
export function useDeliveryChange(
    workspace: string,
    project_id: string,
    release: DeliveryRelease,
    onDone?: () => void,
) {
    const { updateDelivery } = useProjectReleases(workspace, project_id)
    const categoryOf = useDeliveryCategory(workspace, project_id)
    const [asking, setAsking] = useState<Change>()

    const save = ({ app_id, delivery_status_id }: Change) => {
        updateDelivery(release.release_id, app_id, delivery_status_id).catch(report)
        onDone?.()
    }

    const releasesIt = async ({ app_id, delivery_status_id }: Change) => {
        if (!isOpenRelease(release)) return false
        const categories = await Promise.all(
            release.apps.map(async (app) => {
                if (app.app_id !== app_id) return categoryOf(app.app_id, app.delivery_status_id)
                const current = await categoryOf(app_id, app.delivery_status_id)
                // Only the step into live releases, as on the server.
                return current !== "live" && (await categoryOf(app_id, delivery_status_id))
            }),
        )
        return categories.every((category) => category === "live")
    }

    const pick = async (app_id: string, delivery_status_id: string) => {
        const change = { app_id, delivery_status_id }
        try {
            if (await releasesIt(change)) setAsking(change)
            else save(change)
        } catch (failure) {
            report(failure)
            onDone?.()
        }
    }

    const confirmation = asking && (
        <LiveDeliveryConfirmation
            workspace={workspace}
            project_id={project_id}
            release={release}
            app_id={asking.app_id}
            onConfirm={() => {
                setAsking(undefined)
                save(asking)
            }}
            onCancel={() => {
                setAsking(undefined)
                onDone?.()
            }}
        />
    )

    return { pick, confirmation }
}

type LiveDeliveryConfirmationProps = {
    workspace: string
    project_id: string
    release: DeliveryRelease
    app_id: string
    onConfirm: () => void
    onCancel: () => void
}

function LiveDeliveryConfirmation({
    workspace,
    project_id,
    release,
    app_id,
    onConfirm,
    onCancel,
}: LiveDeliveryConfirmationProps) {
    const { apps } = useProjectApps(workspace, project_id)
    const { unfinished, nextRelease, isChecking, error } = useReleaseLeftovers(
        workspace,
        project_id,
        release.release_id,
    )

    return (
        <LiveDeliveryDialog
            release={release}
            appName={apps.find((app) => app.app_id === app_id)?.name ?? "This app"}
            unfinished={unfinished}
            nextReleaseLabel={nextRelease?.label ?? null}
            isChecking={isChecking}
            error={error}
            onOpenChange={(open) => !open && onCancel()}
            onConfirm={onConfirm}
        />
    )
}
