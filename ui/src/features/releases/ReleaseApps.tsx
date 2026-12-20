import { BlockState } from "@denrei/kit/components/app/block-state"
import { Boxes } from "lucide-react"
import { useId } from "react"
import type { ReleaseAppVersion } from "./releases-data"

export type ReleaseAppsProps = {
    apps: readonly ReleaseAppVersion[]
    isLoading?: boolean
    error?: string
    onRetry?: () => void
}

export function ReleaseApps({ apps, isLoading, error, onRetry }: ReleaseAppsProps) {
    const headingId = useId()
    return (
        <section aria-labelledby={headingId} className="flex flex-col gap-2">
            <h2 id={headingId} className="font-medium text-fg-tertiary text-ui">
                Apps
            </h2>
            {error || isLoading || apps.length === 0 ? (
                <BlockState
                    error={error}
                    errorTitle="Could not load apps"
                    onRetry={onRetry}
                    isLoading={isLoading}
                    loadingLabel="Loading apps"
                    isEmpty={apps.length === 0}
                    emptyIcon={<Boxes />}
                    emptyTitle="No apps in this release"
                />
            ) : (
                <ul className="flex flex-col divide-y divide-line-primary rounded-lg border border-line-primary">
                    {apps.map((app) => (
                        <li
                            key={app.app_id}
                            className="wrap-anywhere flex min-h-row flex-wrap items-center gap-x-2 gap-y-0.5 px-4 py-2 text-ui"
                        >
                            <span className="font-medium text-fg-primary">{app.name}</span>
                            <span className="tabular text-fg-secondary">{app.version}</span>
                            <span aria-hidden className="text-fg-tertiary">
                                ·
                            </span>
                            <span className="tabular text-fg-tertiary">
                                {app.live_version ? `live ${app.live_version}` : "no live version"}
                            </span>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    )
}
