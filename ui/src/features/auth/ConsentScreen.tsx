import { InitialMark } from "@denrei/kit/components/app/initial-mark"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { Button, buttonVariants } from "@denrei/kit/components/ui/button"
import { FieldError } from "@denrei/kit/components/ui/field"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { Switch } from "@denrei/kit/components/ui/switch"
import { Link } from "@tanstack/react-router"
import { Check, TriangleAlert, X } from "lucide-react"
import { type ReactNode, useState } from "react"
import { type ProjectAccess, ProjectAccessField, type ProjectData } from "@/features/projects"
import { AuthLayout } from "@/layouts/AuthLayout"
import { ApiError } from "@/lib/api"

const NETWORK_ERROR_MESSAGE = "Could not reach the server. Try again."
const PROJECTS_ERROR_MESSAGE = "Could not load projects. Try again."
const AGENTS_ERROR_MESSAGE = "Could not load agents. Try again."
export type ConsentScope = "read" | "write"

export type ConsentDecision = {
    workspace: string
    scope: ConsentScope
    project_ids: ProjectAccess
    agent_id?: string
    allow: boolean
}

export type ConsentAgent = { user_id: string; name: string }

export type ConsentScreenProps = {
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
    agents?: readonly ConsentAgent[]
    isLoadingAgents?: boolean
    isAgentsError?: boolean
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
    agents,
    isLoadingAgents,
    isAgentsError,
    onDecide,
}: ConsentScreenProps) {
    const [canChange, setCanChange] = useState(true)
    const [projectAccess, setProjectAccess] = useState<ProjectAccess>(null)
    const [chosenAgentId, setChosenAgentId] = useState<string>()
    const [error, setError] = useState<string>()
    const [agentError, setAgentError] = useState<string>()
    const [pending, setPending] = useState(false)

    const scopedProject = projectKey ? projects.find((project) => project.key === projectKey) : undefined
    const projectMissing = Boolean(projectKey) && !isLoadingProjects && !isProjectsError && !scopedProject
    const agent = agents && (agents.find((option) => option.user_id === chosenAgentId) ?? agents[0])
    const scope: ConsentScope = agents || (canWrite && canChange) ? "write" : "read"
    const workspaceName = workspaces.find((option) => option.slug === workspace)?.name

    const decide = async (allow: boolean) => {
        setPending(true)
        setError(undefined)
        setAgentError(undefined)
        try {
            await onDecide({
                workspace,
                scope,
                project_ids: allow && !agents ? (projectKey ? [scopedProject?.project_id ?? ""] : projectAccess) : null,
                ...(agent && { agent_id: agent.user_id }),
                allow,
            })
        } catch (failure) {
            if (failure instanceof ApiError && failure.fields.agent_id) setAgentError(failure.fields.agent_id)
            else setError(failure instanceof ApiError ? failure.message : NETWORK_ERROR_MESSAGE)
            setPending(false)
        }
    }

    const changeWorkspace = (slug: string) => {
        setProjectAccess(null)
        setChosenAgentId(undefined)
        setAgentError(undefined)
        onWorkspaceChange(slug)
    }

    return (
        <AuthLayout
            title={`Connect ${clientName}`}
            description={`It wants to work in ${workspaces.length === 1 ? workspaceName : "Denrei"} for you.`}
            footer={
                <Link
                    to="/$workspace/settings/api-keys"
                    params={{ workspace }}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline underline-offset-2 hover:text-fg-primary max-md:inline-flex max-md:min-h-touch max-md:items-center"
                >
                    Manage API keys and connections
                </Link>
            }
        >
            {notice && <ConsentNotice>{notice}</ConsentNotice>}
            {agent && (
                <ConsentNotice>
                    Members of {workspaceName} can run {agent.name} on this machine.
                </ConsentNotice>
            )}
            <div className="flex flex-col divide-y divide-line-primary">
                {workspaces.length > 1 && (
                    <ConsentSection title="Workspace">
                        <OptionSelect
                            label="Workspace"
                            value={workspace}
                            options={workspaces.map((option) => ({ value: option.slug, label: option.name }))}
                            onChange={changeWorkspace}
                            className="w-full"
                        />
                    </ConsentSection>
                )}
                {agents ? (
                    <ConsentSection title="Act as">
                        {isLoadingAgents ? (
                            <Skeleton className="h-8 w-full" />
                        ) : isAgentsError ? (
                            <FieldError>{AGENTS_ERROR_MESSAGE}</FieldError>
                        ) : agent ? (
                            <OptionSelect
                                label="Act as"
                                value={agent.user_id}
                                options={agents.map((option) => ({ value: option.user_id, label: option.name }))}
                                onChange={(next) => {
                                    setChosenAgentId(next)
                                    setAgentError(undefined)
                                }}
                                className="w-full"
                            />
                        ) : (
                            <p className="text-fg-tertiary text-ui">No agents yet. Add one in Settings → Agents.</p>
                        )}
                        {agentError && <FieldError>{agentError}</FieldError>}
                    </ConsentSection>
                ) : projectKey ? (
                    <ConsentSection title="Project">
                        {isLoadingProjects && <Skeleton className="h-5 w-full" />}
                        {scopedProject && (
                            <p className="flex min-w-0 items-center gap-2 text-ui">
                                <InitialMark name={scopedProject.name} hue={scopedProject.hue} className="size-5" />
                                <span className="truncate font-medium text-fg-primary">{scopedProject.name}</span>
                                <span className="tabular text-fg-tertiary text-meta">{scopedProject.key}</span>
                            </p>
                        )}
                        {isProjectsError && <FieldError>{PROJECTS_ERROR_MESSAGE}</FieldError>}
                        {projectMissing && <FieldError>This workspace has no project {projectKey}.</FieldError>}
                    </ConsentSection>
                ) : (
                    <ConsentSection title="Projects">
                        <ProjectAccessField
                            projects={projects}
                            value={projectAccess}
                            onChange={setProjectAccess}
                            isLoading={isLoadingProjects}
                            error={isProjectsError ? PROJECTS_ERROR_MESSAGE : undefined}
                        />
                    </ConsentSection>
                )}
                <ConsentSection title="Access">
                    <ul className="flex flex-col gap-2 text-ui">
                        <li className="flex items-center gap-2 text-fg-primary">
                            <Check aria-hidden className="size-4 shrink-0 text-brand" />
                            Can read issues, epics and pages
                        </li>
                        {agents ? (
                            <li className="flex items-center gap-2 text-fg-primary">
                                <Check aria-hidden className="size-4 shrink-0 text-brand" />
                                Can make changes
                            </li>
                        ) : canWrite ? (
                            <li className="flex items-center gap-2">
                                {canChange ? (
                                    <Check aria-hidden className="size-4 shrink-0 text-brand" />
                                ) : (
                                    <X aria-hidden className="size-4 shrink-0 text-fg-tertiary" />
                                )}
                                <span
                                    className={`min-w-0 flex-1 ${canChange ? "text-fg-primary" : "text-fg-tertiary"}`}
                                >
                                    Can make changes
                                </span>
                                <Switch
                                    aria-label="Can make changes"
                                    checked={canChange}
                                    onCheckedChange={setCanChange}
                                />
                            </li>
                        ) : (
                            <li className="flex items-center gap-2 text-fg-tertiary">
                                <X aria-hidden className="size-4 shrink-0" />
                                Cannot make changes
                            </li>
                        )}
                    </ul>
                </ConsentSection>
            </div>
            {error && <FieldError>{error}</FieldError>}
            <div className="flex gap-2">
                <Button size="lg" variant="outline" className="flex-1" disabled={pending} onClick={() => decide(false)}>
                    Deny
                </Button>
                <Button
                    size="lg"
                    className="flex-1"
                    disabled={pending || (agents ? !agent : projectKey ? !scopedProject : projectAccess?.length === 0)}
                    onClick={() => decide(true)}
                >
                    Allow
                </Button>
            </div>
        </AuthLayout>
    )
}

type ConsentNoticeProps = {
    children: ReactNode
}

function ConsentNotice({ children }: ConsentNoticeProps) {
    return (
        <p className="flex gap-2 rounded-md bg-band px-3 py-2 text-fg-secondary text-ui">
            <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-hue-amber-solid" />
            <span>{children}</span>
        </p>
    )
}

type ConsentSectionProps = {
    title: string
    children: ReactNode
}

function ConsentSection({ title, children }: ConsentSectionProps) {
    return (
        <section className="flex flex-col gap-2 py-3 first:pt-0">
            <h2 className="font-medium text-fg-tertiary text-meta">{title}</h2>
            {children}
        </section>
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
