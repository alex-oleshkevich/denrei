import { SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { useTheme } from "@denrei/kit/theme"
import { createFileRoute } from "@tanstack/react-router"
import { AppearanceSection } from "@/features/settings"
import { SettingsPage } from "@/layouts/SettingsLayout"

function ProfilePage() {
    const { theme, setTheme } = useTheme()

    return (
        <SettingsPage>
            <SettingsTitle title="Profile" description="Your name, email and password will be edited here." />
            <AppearanceSection theme={theme} onChangeTheme={setTheme} />
        </SettingsPage>
    )
}

export const Route = createFileRoute("/$workspace/settings/profile")({
    staticData: { title: "Profile · Settings" },
    component: ProfilePage,
})
