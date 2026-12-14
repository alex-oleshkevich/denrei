import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { Button, buttonVariants } from "@denrei/kit/components/ui/button"
import { FieldError } from "@denrei/kit/components/ui/field"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { Switch } from "@denrei/kit/components/ui/switch"
import { Link } from "@tanstack/react-router"
import { type ReactNode, useState } from "react"
import { type ProjectAccess, ProjectAccessField, type ProjectData } from "@/features/projects"
import { AuthLayout } from "@/layouts/AuthLayout"
import { ApiError } from "@/lib/api"

const NETWORK_ERROR_MESSAGE = "Could not reach the server. Try again."
const PROJECTS_ERROR_MESSAGE = "Could not load projects. Try again."
export type ConsentScope = "read" | "write"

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
    projectKey?: string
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
    projectKey,
    workspaces,
    workspace,
    onWorkspaceChange,
    projects,
    isLoadingProjects,
    isProjectsError,
    onDecide,
}: ConsentScreenProps) {
    const [canChange, setCanChange] = useState(true)
    const [projectAccess, setProjectAccess] = useState<ProjectAccess>(null)
    const [error, setError] = useState<string>()
    const [pending, setPending] = useState(false)

    const scopedProject = projectKey ? projects.find((project) => project.key === projectKey) : undefined
    const projectMissing = Boolean(projectKey) && !isLoadingProjects && !isProjectsError && !scopedProject
    const scope: ConsentScope = canWrite && canChange ? "write" : "read"
    const workspaceName = workspaces.find((option) => option.slug === workspace)?.name

    const decide = async (allow: boolean) => {
        setPending(true)
        setError(undefined)
        try {
            await onDecide({
                workspace,
                scope,
                project_ids: allow ? (projectKey ? [scopedProject?.project_id ?? ""] : projectAccess) : null,
                allow,
            })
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
        <AuthLayout
            title={`Connect ${clientName}`}
            description={`It wants to work in ${workspaces.length === 1 ? workspaceName : "Denrei"} for you.`}
        >
            {notice && <p className="text-fg-secondary text-ui">{notice}</p>}
            {workspaces.length > 1 && (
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
            )}
            {canWrite && (
                <div className="flex items-center justify-between text-fg-secondary text-meta">
                    Can make changes
                    <Switch
                        size="sm"
                        aria-label="Can make changes"
                        checked={canChange}
                        onCheckedChange={setCanChange}
                    />
                </div>
            )}
            {projectKey ? (
                <>
                    {isLoadingProjects && <Skeleton className="h-8 w-full" />}
                    {scopedProject && (
                        <p className="text-fg-secondary text-meta">
                            Project: {scopedProject.name} ({scopedProject.key})
                        </p>
                    )}
                    {isProjectsError && <FieldError>{PROJECTS_ERROR_MESSAGE}</FieldError>}
                    {projectMissing && <FieldError>This workspace has no project {projectKey}.</FieldError>}
                </>
            ) : (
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
            )}
            {error && <FieldError>{error}</FieldError>}
            <div className="flex gap-2">
                <Button size="lg" variant="outline" className="flex-1" disabled={pending} onClick={() => decide(false)}>
                    Deny
                </Button>
                <Button
                    size="lg"
                    className="flex-1"
                    disabled={pending || (projectKey ? !scopedProject : projectAccess?.length === 0)}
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
