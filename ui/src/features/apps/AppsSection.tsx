import { BlockState } from "@denrei/kit/components/app/block-state"
import { EmptyState } from "@denrei/kit/components/app/chrome"
import { SettingsBox, SettingsGroup, SettingsRow } from "@denrei/kit/components/app/settings/layout"
import { Button } from "@denrei/kit/components/ui/button"
import { Boxes, Plus } from "lucide-react"

export type AppData = {
    app_id: string
    name: string
    live_version: string | null
    live_released_on: string | null
}

export type AppsSectionProps = {
    apps: readonly AppData[]
    isLoading?: boolean
    error?: string
    onRetry?: () => void
    onNew: () => void
    onOpen: (app: AppData) => void
}

export function AppsSection({ apps, isLoading, error, onRetry, onNew, onOpen }: AppsSectionProps) {
    return (
        <SettingsGroup
            actions={
                <Button onClick={onNew}>
                    <Plus />
                    New app
                </Button>
            }
        >
            <SettingsBox>
                <BlockState
                    error={error}
                    errorTitle="Could not load apps"
                    onRetry={onRetry}
                    isLoading={isLoading}
                    loadingLabel="Loading apps"
                    empty={
                        apps.length === 0 && (
                            <EmptyState
                                icon={<Boxes />}
                                title="No apps yet"
                                description="Add what this project ships, such as an iOS app or a web service, to track its live version."
                            />
                        )
                    }
                >
                    {apps.map((app) => (
                        <SettingsRow
                            key={app.app_id}
                            render={<button type="button" onClick={() => onOpen(app)} />}
                            title={app.name}
                            description={app.live_version ? `Live ${app.live_version}` : "No version"}
                        />
                    ))}
                </BlockState>
            </SettingsBox>
        </SettingsGroup>
    )
}
