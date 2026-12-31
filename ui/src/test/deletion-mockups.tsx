import { SettingsBox, SettingsGroup, SettingsRow, SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { TypeToConfirmDialog } from "@denrei/kit/components/app/type-to-confirm-dialog"
import { Button } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { useTheme } from "@denrei/kit/theme"
import type { RouteComponent } from "@tanstack/react-router"
import { Trash2 } from "lucide-react"
import { useState } from "react"
import { fn } from "storybook/test"
import { LINK_CLASS, WorkspaceNameScreen } from "@/features/auth"
import { AppearanceSection, WorkspaceSection } from "@/features/settings"
import { SettingsPage } from "@/layouts/SettingsLayout"
import { sampleUser } from "./sample-data"

type MockableRoute = {
    options: { component?: RouteComponent }
    update: (options: { component?: RouteComponent }) => unknown
}

export const showInRoute = (route: MockableRoute, component: RouteComponent) => ({
    beforeEach() {
        const original = route.options.component
        route.update({ component })
        return () => {
            route.update({ component: original })
        }
    },
})

export type OwnedWorkspace = { slug: string; name: string; successor_name: string | null }

export type DeletedWorkspace = { slug: string; name: string; restorable_until: string }

export type WorkspaceSettingsMockupProps = { workspaceName: string; isOwner?: boolean; isDialogOpen?: boolean }

export function WorkspaceSettingsMockup({
    workspaceName,
    isOwner = true,
    isDialogOpen = false,
}: WorkspaceSettingsMockupProps) {
    const [isDeleting, setIsDeleting] = useState(isDialogOpen)

    return (
        <SettingsPage>
            <SettingsTitle title="Workspace" description="The clock loops run on and how long sessions stay open." />
            <WorkspaceSection
                timezone="Europe/Warsaw"
                sessionCloseDays={3}
                canManage
                onChangeCloseDays={fn()}
                onChangeTimezone={fn()}
            />
            {isOwner && (
                <SettingsGroup title="Danger zone">
                    <SettingsBox>
                        <SettingsRow
                            columns
                            icon={<Trash2 />}
                            title="Delete workspace"
                            description="Delete this workspace and everything in it"
                            control={
                                <Button variant="ghost" onClick={() => setIsDeleting(true)}>
                                    Delete…
                                </Button>
                            }
                        />
                    </SettingsBox>
                    <TypeToConfirmDialog
                        open={isDeleting}
                        onOpenChange={setIsDeleting}
                        title={`Delete ${workspaceName}?`}
                        phrase={workspaceName}
                        confirmLabel="Delete workspace"
                        onConfirm={async () => undefined}
                    >
                        Everyone loses access and its agents stop. For 30 days you can restore it, and its address stays
                        taken. After that, everything in it is deleted for good.
                    </TypeToConfirmDialog>
                </SettingsGroup>
            )}
        </SettingsPage>
    )
}

export type DeleteAccountDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    ownedWorkspaces: readonly OwnedWorkspace[]
    error?: string
}

export function DeleteAccountDialog({ open, onOpenChange, ownedWorkspaces, error }: DeleteAccountDialogProps) {
    return (
        <TypeToConfirmDialog
            open={open}
            onOpenChange={onOpenChange}
            title="Delete your account?"
            phrase={sampleUser.email}
            confirmLabel="Delete account"
            onConfirm={async () => {
                if (!error) return
                toast.add({ title: error, type: "error" })
                throw new Error(error)
            }}
        >
            Your name, email address and sign-in are deleted at once. What you wrote stays, without your name. This
            cannot be undone.
            {ownedWorkspaces.map((workspace) => (
                <span key={workspace.slug} className="mt-2 block wrap-anywhere">
                    <strong className="font-medium text-fg-primary">{workspace.name}</strong>
                    {workspace.successor_name
                        ? `: ${workspace.successor_name} becomes the owner`
                        : ": deleted for good after 30 days in the trash"}
                </span>
            ))}
        </TypeToConfirmDialog>
    )
}

export type ProfileMockupProps = Pick<DeleteAccountDialogProps, "ownedWorkspaces" | "error"> & {
    isDialogOpen?: boolean
}

export function ProfileMockup({ ownedWorkspaces, error, isDialogOpen = false }: ProfileMockupProps) {
    const { theme, setTheme } = useTheme()
    const [isDeleting, setIsDeleting] = useState(isDialogOpen)

    return (
        <SettingsPage>
            <SettingsTitle title="Profile" description="How Denrei looks for you." />
            <AppearanceSection theme={theme} onChangeTheme={setTheme} />
            <SettingsGroup title="Danger zone">
                <SettingsBox>
                    <SettingsRow
                        columns
                        icon={<Trash2 />}
                        title="Delete account"
                        description="Delete your name, email address and sign-in"
                        control={
                            <Button variant="ghost" onClick={() => setIsDeleting(true)}>
                                Delete…
                            </Button>
                        }
                    />
                </SettingsBox>
                <DeleteAccountDialog
                    open={isDeleting}
                    onOpenChange={setIsDeleting}
                    ownedWorkspaces={ownedWorkspaces}
                    error={error}
                />
            </SettingsGroup>
        </SettingsPage>
    )
}

export type NewWorkspaceMockupProps = {
    deletedWorkspaces?: readonly DeletedWorkspace[]
    hasWorkspaces?: boolean
    isDialogOpen?: boolean
}

export function NewWorkspaceMockup({
    deletedWorkspaces = [],
    hasWorkspaces = false,
    isDialogOpen = false,
}: NewWorkspaceMockupProps) {
    const [isDeleting, setIsDeleting] = useState(isDialogOpen)

    return (
        <>
            <WorkspaceNameScreen
                defaultName="Sample's workspace"
                onSubmit={fn(async () => undefined)}
                footer={
                    <div className="flex flex-col gap-3 wrap-anywhere max-md:gap-6">
                        {deletedWorkspaces.map((workspace) => (
                            <p key={workspace.slug}>
                                {workspace.name} is in the trash until {workspace.restorable_until}.{" "}
                                <button type="button" aria-label={`Restore ${workspace.name}`} className={LINK_CLASS}>
                                    Restore
                                </button>
                            </p>
                        ))}
                        {hasWorkspaces ? (
                            <p>
                                <a href="/" className={LINK_CLASS}>
                                    Cancel
                                </a>
                            </p>
                        ) : (
                            <p>
                                <button type="button" className={LINK_CLASS} onClick={() => setIsDeleting(true)}>
                                    Delete account
                                </button>
                            </p>
                        )}
                    </div>
                }
            />
            <DeleteAccountDialog
                open={isDeleting}
                onOpenChange={setIsDeleting}
                ownedWorkspaces={deletedWorkspaces.map(({ slug, name }) => ({ slug, name, successor_name: null }))}
            />
        </>
    )
}
