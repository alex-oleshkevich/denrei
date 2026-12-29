import { SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { useTheme } from "@denrei/kit/theme"
import { createFileRoute } from "@tanstack/react-router"
import { useAuthAdapter } from "@/auth/adapter"
import { useEmailOnAgentStop } from "@/auth/queries"
import { AppearanceSection, NotificationsSection } from "@/features/settings"
import { SettingsPage } from "@/layouts/SettingsLayout"

function ProfilePage() {
    const { theme, setTheme } = useTheme()
    const emailOnAgentStop = useEmailOnAgentStop(useAuthAdapter().getToken)

    return (
        <SettingsPage>
            <SettingsTitle title="Profile" description="Your name, email and password will be edited here." />
            <AppearanceSection theme={theme} onChangeTheme={setTheme} />
            {emailOnAgentStop && (
                <NotificationsSection
                    isEmailOnAgentStop={emailOnAgentStop.isOn}
                    onToggleEmailOnAgentStop={emailOnAgentStop.toggle}
                />
            )}
        </SettingsPage>
    )
}

export const Route = createFileRoute("/$workspace/settings/profile")({
    staticData: { title: "Profile · Settings" },
    component: ProfilePage,
})
