import { SettingsBox, SettingsGroup, SettingsRow } from "@denrei/kit/components/app/settings/layout"
import { OptionSelect, type SelectOption } from "@denrei/kit/components/app/settings/select"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"

export const CLOSE_DAY_CHOICES = [1, 3, 7, 14, 30] as const

const closeDayOptions: readonly SelectOption<string>[] = CLOSE_DAY_CHOICES.map((days) => ({
    value: String(days),
    label: days === 1 ? "1 day" : `${days} days`,
}))

const timezoneOptions: readonly SelectOption<string>[] = [
    ...new Set(["UTC", ...Intl.supportedValuesOf("timeZone")]),
].map((zone) => ({ value: zone, label: zone }))

// An alias such as US/Eastern set through the API is not in the list, yet must still show.
const timezoneOptionsWith = (current: string): readonly SelectOption<string>[] =>
    timezoneOptions.some((option) => option.value === current)
        ? timezoneOptions
        : [{ value: current, label: current }, ...timezoneOptions]

export type WorkspaceSectionProps = {
    sessionCloseDays: number
    timezone: string
    canManage: boolean
    isLoading?: boolean
    error?: string
    timezoneError?: string
    onRetry?: () => void
    onChangeCloseDays: (days: number) => void
    onChangeTimezone: (timezone: string) => void
}

export function WorkspaceSection({
    sessionCloseDays,
    timezone,
    canManage,
    isLoading = false,
    error,
    timezoneError,
    onRetry,
    onChangeCloseDays,
    onChangeTimezone,
}: WorkspaceSectionProps) {
    if (error) {
        return (
            <div className="flex flex-col items-center gap-3 py-10">
                <p role="alert" className="text-center text-error text-ui">
                    {error}
                </p>
                {onRetry && (
                    <Button variant="ghost" onClick={onRetry}>
                        Reload
                    </Button>
                )}
            </div>
        )
    }

    return (
        <>
            <SettingsGroup title="Schedule">
                <SettingsBox>
                    <SettingsRow
                        columns
                        title="Timezone"
                        description={
                            timezoneError ? (
                                <span role="alert" className="text-error">
                                    {timezoneError}
                                </span>
                            ) : (
                                "Loops run on this clock."
                            )
                        }
                        control={
                            isLoading ? (
                                <Skeleton className="h-control w-40" />
                            ) : canManage ? (
                                <OptionSelect
                                    label="Timezone"
                                    value={timezone}
                                    options={timezoneOptionsWith(timezone)}
                                    onChange={onChangeTimezone}
                                    align="end"
                                />
                            ) : (
                                <span className="text-fg-secondary text-ui">{timezone}</span>
                            )
                        }
                    />
                </SettingsBox>
            </SettingsGroup>
            <SettingsGroup title="Sessions">
                <SettingsBox>
                    <SettingsRow
                        columns
                        title="Close inactive sessions after"
                        description="A closed session is read-only."
                        control={
                            isLoading ? (
                                <Skeleton className="h-control w-24" />
                            ) : (
                                <OptionSelect
                                    label="Close inactive sessions after"
                                    value={String(sessionCloseDays)}
                                    options={closeDayOptions}
                                    onChange={(days) => onChangeCloseDays(Number(days))}
                                    align="end"
                                />
                            )
                        }
                    />
                </SettingsBox>
            </SettingsGroup>
        </>
    )
}
