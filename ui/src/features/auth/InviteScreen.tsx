import { Pill } from "@denrei/kit/components/app/pills"
import { Button, buttonVariants } from "@denrei/kit/components/ui/button"
import { FieldError } from "@denrei/kit/components/ui/field"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { Link } from "@tanstack/react-router"
import { type ReactNode, useState } from "react"
import { ROLE_LABEL } from "@/features/settings"
import { AuthLayout } from "@/layouts/AuthLayout"
import { ApiError } from "@/lib/api"

const NETWORK_ERROR_MESSAGE = "Could not reach the server. Try again."

export type InvitationPreview = {
    workspace: { name: string }
    email: string
    role: keyof typeof ROLE_LABEL
    invited_by_name: string
}

type InviteScreenProps = {
    invitation: InvitationPreview
    viewer: { email: string } | null
    signupOpen: boolean
    returnTo: string
    onAccept: () => Promise<unknown>
    onSignOut: () => void
}

export function InviteScreen({ invitation, viewer, signupOpen, returnTo, onAccept, onSignOut }: InviteScreenProps) {
    const { workspace, email, role, invited_by_name } = invitation
    const description = `${invited_by_name} invited ${email}.`
    const header = <InviteHeader role={role} />

    if (!viewer) {
        return (
            <AuthLayout title={`Join ${workspace.name}`} description={description}>
                {header}
                <Link to="/sign-in" search={{ redirect: returnTo }} className={buttonVariants({ size: "lg" })}>
                    Sign in to accept
                </Link>
                {signupOpen && (
                    <Link
                        to="/sign-up"
                        search={{ redirect: returnTo }}
                        className={buttonVariants({ variant: "outline", size: "lg" })}
                    >
                        Create an account
                    </Link>
                )}
            </AuthLayout>
        )
    }

    if (viewer.email.toLowerCase() !== email.toLowerCase()) {
        return (
            <AuthLayout
                title={`Join ${workspace.name}`}
                description={`This invitation was sent to ${email}, but you are signed in as ${viewer.email}.`}
                footer="Sign in with the invited address to accept it."
            >
                {header}
                <Button size="lg" variant="outline" onClick={onSignOut}>
                    Sign out
                </Button>
            </AuthLayout>
        )
    }

    return <AcceptCard workspaceName={workspace.name} description={description} header={header} onAccept={onAccept} />
}

type InviteHeaderProps = { role: InvitationPreview["role"] }

function InviteHeader({ role }: InviteHeaderProps) {
    return (
        <div className="flex items-center justify-between gap-3 text-fg-tertiary text-ui">
            Joining as
            <Pill>{ROLE_LABEL[role]}</Pill>
        </div>
    )
}

type AcceptCardProps = {
    workspaceName: string
    description: string
    header: ReactNode
    onAccept: () => Promise<unknown>
}

function AcceptCard({ workspaceName, description, header, onAccept }: AcceptCardProps) {
    const [error, setError] = useState<string>()
    const [accepting, setAccepting] = useState(false)

    const accept = async () => {
        setAccepting(true)
        setError(undefined)
        try {
            await onAccept()
        } catch (failure) {
            setError(failure instanceof ApiError ? failure.message : NETWORK_ERROR_MESSAGE)
            setAccepting(false)
        }
    }

    return (
        <AuthLayout title={`Join ${workspaceName}`} description={description}>
            {header}
            {error && <FieldError>{error}</FieldError>}
            <Button size="lg" disabled={accepting} onClick={accept}>
                {accepting ? "Joining…" : "Accept invitation"}
            </Button>
        </AuthLayout>
    )
}

export function InviteLoadingScreen() {
    return (
        <AuthLayout title="Loading invitation">
            <Skeleton className="h-8 w-full" />
        </AuthLayout>
    )
}

export function InviteUnavailableScreen() {
    return (
        <AuthLayout
            title="Invitation not available"
            description="It may have expired or been revoked. Ask the person who invited you for a new one."
        >
            <Link to="/" className={buttonVariants({ variant: "outline", size: "lg" })}>
                Go to Denrei
            </Link>
        </AuthLayout>
    )
}
