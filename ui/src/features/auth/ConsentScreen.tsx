import { Pill } from "@denrei/kit/components/app/pills"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { Button, buttonVariants } from "@denrei/kit/components/ui/button"
import { FieldError } from "@denrei/kit/components/ui/field"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { Link } from "@tanstack/react-router"
import { TriangleAlert } from "lucide-react"
import { type ReactNode, useState } from "react"
import { AuthLayout } from "@/layouts/AuthLayout"
import { ApiError } from "@/lib/api"

const NETWORK_ERROR_MESSAGE = "Could not reach the server. Try again."
export type ConsentScope = "read" | "write"

const SCOPE_OPTIONS: { value: ConsentScope; label: string }[] = [
    { value: "read", label: "Read only" },
    { value: "write", label: "Read and write" },
]

export type ConsentDecision = { workspace: string; scope: ConsentScope; allow: boolean }

type ConsentScreenProps = {
    clientName: string
    redirectHost?: string
    unverified?: boolean
    notice?: ReactNode
    canWrite: boolean
    workspaces: { slug: string; name: string }[]
    workspace: string
    onWorkspaceChange: (slug: string) => void
    onDecide: (decision: ConsentDecision) => Promise<void>
}

export function ConsentScreen({
    clientName,
    redirectHost,
    unverified = true,
    notice,
    canWrite,
    workspaces,
    workspace,
    onWorkspaceChange,
    onDecide,
}: ConsentScreenProps) {
    const [scope, setScope] = useState<ConsentScope>(canWrite ? "write" : "read")
    const [error, setError] = useState<string>()
    const [pending, setPending] = useState(false)

    const decide = async (allow: boolean) => {
        setPending(true)
        setError(undefined)
        try {
            await onDecide({ workspace, scope, allow })
        } catch (failure) {
            setError(failure instanceof ApiError ? failure.message : NETWORK_ERROR_MESSAGE)
            setPending(false)
        }
    }

    return (
        <AuthLayout title={`Connect ${clientName}`} description={`${clientName} wants to work in Denrei for you.`}>
            {(unverified || redirectHost) && (
                <div className="flex items-start gap-2 text-fg-secondary text-ui">
                    {unverified && <Pill icon={<TriangleAlert className="text-warning" />}>Unverified app</Pill>}
                    {redirectHost && (
                        <span className="min-w-0 break-words">After you decide, you go to {redirectHost}.</span>
                    )}
                </div>
            )}
            {notice && <p className="text-fg-secondary text-ui">{notice}</p>}
            <div className="flex flex-col gap-1.5 text-fg-secondary text-meta">
                Workspace
                <OptionSelect
                    label="Workspace"
                    value={workspace}
                    options={workspaces.map((option) => ({ value: option.slug, label: option.name }))}
                    onChange={onWorkspaceChange}
                    className="w-full"
                />
            </div>
            <div className="flex flex-col gap-1.5 text-fg-secondary text-meta">
                Access
                <OptionSelect
                    label="Access"
                    value={scope}
                    options={canWrite ? SCOPE_OPTIONS : SCOPE_OPTIONS.slice(0, 1)}
                    onChange={setScope}
                    className="w-full"
                />
            </div>
            {error && <FieldError>{error}</FieldError>}
            <div className="flex gap-2">
                <Button size="lg" variant="outline" className="flex-1" disabled={pending} onClick={() => decide(false)}>
                    Deny
                </Button>
                <Button size="lg" className="flex-1" disabled={pending} onClick={() => decide(true)}>
                    Allow
                </Button>
            </div>
        </AuthLayout>
    )
}

export function ConsentLoadingScreen() {
    return (
        <AuthLayout title="Loading request">
            <Skeleton className="h-8 w-full" />
        </AuthLayout>
    )
}

export function ConsentInvalidScreen() {
    return (
        <AuthLayout
            title="Invalid request"
            description="This link is not a valid connection request. Start again from the app."
        >
            <Link to="/" className={buttonVariants({ variant: "outline", size: "lg" })}>
                Go to Denrei
            </Link>
        </AuthLayout>
    )
}
