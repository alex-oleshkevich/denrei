import { CollapsibleSection } from "@denrei/kit/components/app/collapsible-section"

export type ReleaseAppData = { app_id: string; name: string; version: string; live_version: string | null }

export type ReleaseAppsProps = { apps: readonly ReleaseAppData[] }

export function ReleaseApps({ apps }: ReleaseAppsProps) {
    return (
        <CollapsibleSection title="Apps" storageKey="release-section:apps">
            {apps.length === 0 ? (
                <p className="text-fg-tertiary text-ui">No apps in this release.</p>
            ) : (
                <ul className="flex flex-col gap-1.5 text-ui">
                    {apps.map((app) => (
                        <li key={app.app_id} className="wrap-anywhere">
                            <span className="font-medium text-fg-primary">{app.name}</span>{" "}
                            <span className="tabular text-fg-secondary">{app.version}</span>
                            {app.live_version && (
                                <span className="tabular text-fg-tertiary"> · live {app.live_version}</span>
                            )}
                        </li>
                    ))}
                </ul>
            )}
        </CollapsibleSection>
    )
}
