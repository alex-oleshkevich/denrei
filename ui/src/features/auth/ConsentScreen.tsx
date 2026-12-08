import { Pill } from "@denrei/kit/components/app/pills"
import { Button, buttonVariants } from "@denrei/kit/components/ui/button"
import { FieldError } from "@denrei/kit/components/ui/field"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { Link } from "@tanstack/react-router"
import { TriangleAlert } from "lucide-react"
import { type ReactNode, useState } from "react"
import { AuthLayout } from "@/layouts/AuthLayout"
import { ApiError } from "@/lib/api"

const NETWORK_ERROR_MESSAGE = "Could not reach the server. Try again."
const SELECT_CLASS =
    "h-8 w-full rounded-lg border border-line-secondary bg-panel px-2 text-fg-primary text-ui outline-none focus-visible:ring-2 focus-visible:ring-focus"

export type ConsentScope = "read" | "write"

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
            <label className="flex flex-col gap-1.5 text-fg-secondary text-meta">
                Workspace
                <select
                    className={SELECT_CLASS}
                    value={workspace}
                    onChange={(event) => onWorkspaceChange(event.target.value)}
                >
                    {workspaces.map((option) => (
                        <option key={option.slug} value={option.slug}>
                            {option.name}
                        </option>
                    ))}
                </select>
            </label>
            <label className="flex flex-col gap-1.5 text-fg-secondary text-meta">
                Access
                <select
                    className={SELECT_CLASS}
                    value={scope}
                    onChange={(event) => setScope(event.target.value as ConsentScope)}
                >
                    <option value="read">Read only</option>
                    {canWrite && <option value="write">Read and write</option>}
                </select>
            </label>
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
