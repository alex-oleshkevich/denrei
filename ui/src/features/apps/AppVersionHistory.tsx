import { EmptyState } from "@denrei/kit/components/app/chrome"
import { Person, type PersonData } from "@denrei/kit/components/app/people"
import { Pill } from "@denrei/kit/components/app/pills"
import { SettingsBox, SettingsGroup, SettingsRow } from "@denrei/kit/components/app/settings/layout"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { History, Plus } from "lucide-react"
import { formatDay } from "./format-day"

const SKELETON_ROW_IDS = ["first", "second", "third"]

export type AppVersionData = {
    app_version_id: string
    version: string
    /** Calendar day, "2026-12-20". */
    released_on: string
    created_at: string
    /** The release that set this version, or null when a person recorded it by hand. */
    release: string | null
    actor: PersonData
}

export type AppVersionHistoryProps = {
    versions: readonly AppVersionData[]
    isLoading?: boolean
    /** Message shown when the history failed to load. */
    error?: string
    onSetVersion: () => void
}

const newestFirst = (a: AppVersionData, b: AppVersionData) =>
    b.released_on.localeCompare(a.released_on) || b.created_at.localeCompare(a.created_at)

export function AppVersionHistory({ versions, isLoading = false, error, onSetVersion }: AppVersionHistoryProps) {
    const setVersionButton = (
        <Button onClick={onSetVersion}>
            <Plus />
            Set live version
        </Button>
    )
    const rows = [...versions].sort(newestFirst)

    return (
        <SettingsGroup title="Version history" actions={rows.length > 0 && setVersionButton}>
            {isLoading && (
                <SettingsBox>
                    {SKELETON_ROW_IDS.map((row_id) => (
                        <div key={row_id} className="flex min-h-14 items-center gap-3 p-4">
                            <Skeleton className="h-4 w-24" />
                            <Skeleton className="ml-auto h-4 w-20" />
                        </div>
                    ))}
                </SettingsBox>
            )}
            {error && (
                <p role="alert" className="py-10 text-center text-error text-ui">
                    {error}
                </p>
            )}
            {!isLoading && !error && rows.length === 0 && (
                <EmptyState
                    icon={<History />}
                    title="No version yet"
                    description="Record the version this app runs today. Releases add to this history when they ship."
                    action={setVersionButton}
                />
            )}
            {!isLoading && !error && rows.length > 0 && (
                <SettingsBox>
                    {rows.map((row, index) => (
                        <SettingsRow
                            key={row.app_version_id}
                            title={
                                <span className="flex items-center gap-2">
                                    {row.version}
                                    {index === 0 && <Pill tone="brand">Live</Pill>}
                                </span>
                            }
                            description={row.release ?? "Set by hand"}
                            control={
                                <>
                                    <time dateTime={row.released_on} className="text-fg-tertiary text-ui">
                                        {formatDay(row.released_on)}
                                    </time>
                                    <span className="flex w-32 items-center gap-2 @max-md/card:w-auto">
                                        <Person person={row.actor} size={20} />
                                        <span className="truncate text-fg-secondary text-ui @max-md/card:sr-only">
                                            {row.actor.name}
                                        </span>
                                    </span>
                                </>
                            }
                            columns
                        />
                    ))}
                </SettingsBox>
            )}
        </SettingsGroup>
    )
}
