import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { Button, buttonVariants } from "@denrei/kit/components/ui/button"
import { FieldError } from "@denrei/kit/components/ui/field"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { Link } from "@tanstack/react-router"
import { type ReactNode, useState } from "react"
import { type ProjectAccess, ProjectAccessField, type ProjectData } from "@/features/projects"
import { AuthLayout } from "@/layouts/AuthLayout"
import { ApiError } from "@/lib/api"

const NETWORK_ERROR_MESSAGE = "Could not reach the server. Try again."
const PROJECTS_ERROR_MESSAGE = "Could not load projects. Try again."
export type ConsentScope = "read" | "write"

const SCOPE_OPTIONS: { value: ConsentScope; label: string }[] = [
    { value: "read", label: "Read only" },
    { value: "write", label: "Read and write" },
]

export type ConsentDecision = {
    workspace: string
    scope: ConsentScope
    project_ids: ProjectAccess
    allow: boolean
}

type ConsentScreenProps = {
    clientName: string
    notice?: ReactNode
    canWrite: boolean
    workspaces: { slug: string; name: string }[]
    workspace: string
    onWorkspaceChange: (slug: string) => void
    projects: readonly ProjectData[]
    isLoadingProjects?: boolean
    isProjectsError?: boolean
    onDecide: (decision: ConsentDecision) => Promise<void>
}

export function ConsentScreen({
    clientName,
    notice,
    canWrite,
    workspaces,
    workspace,
    onWorkspaceChange,
    projects,
    isLoadingProjects,
    isProjectsError,
    onDecide,
}: ConsentScreenProps) {
    const [scope, setScope] = useState<ConsentScope>(canWrite ? "write" : "read")
    const [projectAccess, setProjectAccess] = useState<ProjectAccess>(null)
    const [error, setError] = useState<string>()
    const [pending, setPending] = useState(false)

    const decide = async (allow: boolean) => {
        setPending(true)
        setError(undefined)
        try {
            await onDecide({ workspace, scope, project_ids: allow ? projectAccess : null, allow })
        } catch (failure) {
            setError(failure instanceof ApiError ? failure.message : NETWORK_ERROR_MESSAGE)
            setPending(false)
        }
    }

    const changeWorkspace = (slug: string) => {
        setProjectAccess(null)
        onWorkspaceChange(slug)
    }

    return (
        <AuthLayout title={`Connect ${clientName}`} description={`${clientName} wants to work in Denrei for you.`}>
            {notice && <p className="text-fg-secondary text-ui">{notice}</p>}
            <div className="flex flex-col gap-1.5 text-fg-secondary text-meta">
                Workspace
                <OptionSelect
                    label="Workspace"
                    value={workspace}
                    options={workspaces.map((option) => ({ value: option.slug, label: option.name }))}
                    onChange={changeWorkspace}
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
            <div className="flex flex-col gap-1.5 text-fg-secondary text-meta">
                Projects
                <ProjectAccessField
                    projects={projects}
                    value={projectAccess}
                    onChange={setProjectAccess}
                    isLoading={isLoadingProjects}
                    error={isProjectsError ? PROJECTS_ERROR_MESSAGE : undefined}
                />
            </div>
            {error && <FieldError>{error}</FieldError>}
            <div className="flex gap-2">
                <Button size="lg" variant="outline" className="flex-1" disabled={pending} onClick={() => decide(false)}>
                    Deny
                </Button>
                <Button
                    size="lg"
                    className="flex-1"
                    disabled={pending || projectAccess?.length === 0}
                    onClick={() => decide(true)}
                >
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
