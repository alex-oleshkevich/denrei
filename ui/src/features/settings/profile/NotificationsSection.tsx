import { SettingsBox, SettingsGroup, SettingsRow } from "@denrei/kit/components/app/settings/layout"
import { Switch } from "@denrei/kit/components/ui/switch"

export type NotificationsSectionProps = {
    isEmailOnAgentStop: boolean
    onToggleEmailOnAgentStop: () => void
}

export function NotificationsSection({ isEmailOnAgentStop, onToggleEmailOnAgentStop }: NotificationsSectionProps) {
    return (
        <SettingsGroup title="Notifications">
            <SettingsBox>
                <SettingsRow
                    columns
                    title="Email me when an agent stops"
                    description="Sent a minute after it stops, unless you have Denrei open."
                    control={
                        <Switch
                            aria-label="Email me when an agent stops"
                            checked={isEmailOnAgentStop}
                            onCheckedChange={onToggleEmailOnAgentStop}
                        />
                    }
                />
            </SettingsBox>
        </SettingsGroup>
    )
}
