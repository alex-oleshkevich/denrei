import { SettingsBox, SettingsGroup, SettingsRow } from "@denrei/kit/components/app/settings/layout"
import { OptionSelect, type SelectOption } from "@denrei/kit/components/app/settings/select"
import type { ThemeChoice } from "@denrei/kit/theme"

const themeOptions: readonly SelectOption<ThemeChoice>[] = [
    { value: "light", label: "Light" },
    { value: "dark", label: "Dark" },
    { value: "system", label: "System" },
]

export type AppearanceSectionProps = {
    theme: ThemeChoice
    onChangeTheme: (theme: ThemeChoice) => void
}

export function AppearanceSection({ theme, onChangeTheme }: AppearanceSectionProps) {
    return (
        <SettingsGroup title="Appearance">
            <SettingsBox>
                <SettingsRow
                    columns
                    title="Theme"
                    description="Light, dark, or follow the system."
                    control={
                        <OptionSelect
                            label="Theme"
                            value={theme}
                            options={themeOptions}
                            onChange={onChangeTheme}
                            align="end"
                        />
                    }
                />
            </SettingsBox>
        </SettingsGroup>
    )
}
