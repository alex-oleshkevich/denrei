import { ShieldCheck } from "lucide-react"
import { SettingsBox, SettingsGroup, SettingsRow } from "./settings/layout"

export type PermissionListProps = {
    permissions: readonly { name: string; access: string }[]
}

export function PermissionList({ permissions }: PermissionListProps) {
    return (
        <SettingsGroup title="Permissions requested">
            <SettingsBox role="list">
                {permissions.map(({ name, access }) => (
                    <SettingsRow
                        key={name}
                        role="listitem"
                        icon={<ShieldCheck aria-hidden />}
                        title={name}
                        control={<span className="text-fg-secondary text-ui">{access}</span>}
                        columns
                    />
                ))}
            </SettingsBox>
        </SettingsGroup>
    )
}
