import { safeUrl } from "@denrei/kit/lib/safe-url"
import { useDeliveryStatuses, useProjectApps } from "@/features/apps"
import { ReleaseAppProperty, type ReleaseAppPropertyProps } from "./ReleaseProperties"
import type { ReleaseAppRecord } from "./releases-data"
import { type DeliveryRelease, useDeliveryChange } from "./use-delivery-change"

export type ReleaseAppsProps = {
    workspace: string
    project_id: string
    release: DeliveryRelease
    disabled: boolean
}

export function ReleaseApps({ workspace, project_id, release, disabled }: ReleaseAppsProps) {
    const { apps } = useProjectApps(workspace, project_id)
    const { pick, confirmation } = useDeliveryChange(workspace, project_id, release)

    return (
        <>
            {release.apps.map((delivered) => {
                const app = apps.find((candidate) => candidate.app_id === delivered.app_id)
                return (
                    app && (
                        <DeliveredApp
                            key={app.app_id}
                            workspace={workspace}
                            project_id={project_id}
                            delivered={delivered}
                            app={app}
                            disabled={disabled}
                            onChange={(delivery_status_id) => void pick(app.app_id, delivery_status_id)}
                        />
                    )
                )
            })}
            {confirmation}
        </>
    )
}

type DeliveredAppProps = Pick<ReleaseAppPropertyProps, "disabled" | "onChange"> & {
    workspace: string
    project_id: string
    delivered: ReleaseAppRecord
    app: { app_id: string; name: string; live_version: string | null }
}

function DeliveredApp({ workspace, project_id, delivered, app, ...row }: DeliveredAppProps) {
    const { statuses, error, retry } = useDeliveryStatuses(workspace, project_id, app.app_id)

    return (
        <ReleaseAppProperty
            {...row}
            name={app.name}
            version={delivered.version}
            liveVersion={app.live_version}
            url={safeUrl(delivered.delivery_url ?? undefined)}
            status={statuses.find((status) => status.delivery_status_id === delivered.delivery_status_id)}
            statuses={statuses}
            onRetry={error ? retry : undefined}
        />
    )
}
