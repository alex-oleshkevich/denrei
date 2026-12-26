import { CollapsibleLabel } from "@denrei/kit/components/app/responsive"
import { NotFoundState } from "@denrei/kit/components/app/route-states"
import { Button } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { Link, useNavigate } from "@tanstack/react-router"
import { Plus } from "lucide-react"
import { useCallback, useMemo, useState } from "react"
import { type CommandContext, commandActions, commandIdsOf, openOverlay, usePageCommandContext } from "@/commands"
import { IssueListLoading, useWorkspacePeople } from "@/features/issues"
import { type ProjectData, ProjectHeader, useWorkspaceProjects } from "@/features/projects"
import { EnvironmentDialog, type EnvironmentDialogProps } from "./EnvironmentDialog"
import { EnvironmentFormDialog } from "./EnvironmentFormDialog"
import { EnvironmentsList } from "./EnvironmentsList"
import { DeleteEnvironmentDialog } from "./environment-dialogs"
import {
    type EnvironmentData,
    type IssueRef,
    useEnvironmentDeployments,
    useProjectEnvironments,
} from "./environments-data"

const ENVIRONMENT_COMMAND_IDS = commandIdsOf("environment")
const NO_ENVIRONMENTS: readonly EnvironmentData[] = []

type DialogState = { kind: "edit" | "delete"; environment_id: string }

export type EnvironmentsPageProps = {
    workspace: string
    projectKey: string
    /** The environment whose history is open. */
    environment_id?: string
    /** Owners and admins create, edit and delete environments. */
    canManage: boolean
}

export function EnvironmentsPage({ workspace, projectKey, environment_id, canManage }: EnvironmentsPageProps) {
    const { projects, isLoading } = useWorkspaceProjects(workspace)
    const project = projects.find((candidate) => candidate.key === projectKey)

    if (project) {
        return (
            <ProjectEnvironments
                key={project.project_id}
                workspace={workspace}
                project={project}
                environment_id={environment_id}
                canManage={canManage}
            />
        )
    }
    return (
        <>
            <ProjectHeader
                workspace={workspace}
                projectKey={projectKey}
                crumbs={isLoading ? [{ label: "Environments" }] : []}
            />
            {isLoading ? <IssueListLoading /> : <NotFoundState home={<Link to="/" />} />}
        </>
    )
}

type ProjectEnvironmentsProps = Omit<EnvironmentsPageProps, "projectKey"> & { project: ProjectData }

function ProjectEnvironments({ workspace, project, environment_id: linkedId, canManage }: ProjectEnvironmentsProps) {
    const environments = useProjectEnvironments(workspace, project.project_id)
    const { people } = useWorkspacePeople(workspace)
    const navigate = useNavigate()
    const [dialog, setDialog] = useState<DialogState>()
    const [cursorId, setCursorId] = useState<string>()
    // The dialog opens from state, and the URL follows after the paint: a navigation takes longer than one frame.
    const [openId, setOpenId] = useState(linkedId)
    const [followedId, setFollowedId] = useState(linkedId)
    if (linkedId !== followedId) {
        setFollowedId(linkedId)
        setOpenId(linkedId)
    }
    const rows = environments.data ?? NO_ENVIRONMENTS
    const actors = useMemo(() => Object.fromEntries(people.map((person) => [person.id, person])), [people])
    const issueLink = useCallback(
        (issue: IssueRef) => <Link to="/$workspace/issue/$key" params={{ workspace, key: issue.issue_key }} />,
        [workspace],
    )

    // The open dialog reads the live row, so a report or a deletion elsewhere shows at once.
    const activeId = dialog?.environment_id ?? openId
    const environment = rows.find((row) => row.environment_id === activeId)

    const showEnvironment = useCallback(
        (environment_id: string | undefined) => {
            setOpenId(environment_id)
            const updateUrl = () =>
                void navigate({
                    to: "/$workspace/projects/$key/environments",
                    params: { workspace, key: project.key },
                    search: { environment: environment_id },
                })
            requestAnimationFrame(() => setTimeout(updateUrl))
        },
        [navigate, workspace, project.key],
    )
    const getCommands = useCallback(
        (environment_id?: string): CommandContext["environment"] => {
            const row = rows.find((candidate) => candidate.environment_id === environment_id)
            if (!row) return undefined
            const openDialog = (kind: DialogState["kind"]) => () =>
                setDialog({ kind, environment_id: row.environment_id })
            return {
                environment_id: row.environment_id,
                projectKey: project.key,
                title: row.name,
                url: row.url,
                pullRequestUrl: row.pull_request_url,
                logUrl: row.latest_deployment?.log_url ?? null,
                open: () => showEnvironment(row.environment_id),
                // The next report finds a preview by its name, so a preview keeps it.
                edit: canManage && !row.pull_request_url ? openDialog("edit") : undefined,
                remove: canManage ? openDialog("delete") : undefined,
            }
        },
        [rows, canManage, project.key, showEnvironment],
    )
    const getActions = useCallback(
        (environment_id: string) =>
            commandActions(ENVIRONMENT_COMMAND_IDS, { workspace, environment: getCommands(environment_id) }),
        [workspace, getCommands],
    )
    usePageCommandContext({ environment: getCommands(environment?.environment_id ?? cursorId) })
    const close = () => setDialog(undefined)

    return (
        <>
            <ProjectHeader
                workspace={workspace}
                projectKey={project.key}
                crumbs={[{ label: "Environments" }]}
                create={
                    canManage && (
                        <Button variant="ghost" onClick={() => openOverlay("createEnvironment")}>
                            <Plus />
                            <CollapsibleLabel>New environment</CollapsibleLabel>
                        </Button>
                    )
                }
            />
            <EnvironmentsList
                environments={rows}
                actors={actors}
                issueLink={issueLink}
                isLoading={environments.isLoading}
                error={environments.error?.message}
                onRetry={() => void environments.refetch()}
                onNew={canManage ? () => openOverlay("createEnvironment") : undefined}
                onOpen={showEnvironment}
                onCursor={setCursorId}
                getActions={getActions}
            />
            {!dialog && environment && (
                <EnvironmentHistory
                    workspace={workspace}
                    environment={environment}
                    actors={actors}
                    issueLink={issueLink}
                    onClose={() => showEnvironment(undefined)}
                />
            )}
            {dialog?.kind === "edit" && environment && (
                <EditEnvironmentDialog workspace={workspace} environment={environment} onClose={close} />
            )}
            {dialog?.kind === "delete" && environment && (
                <DeleteEnvironmentDialog
                    environment={environment}
                    onConfirm={() =>
                        environments.remove.mutate(environment.environment_id, {
                            onSuccess: () => toast.add({ title: `Deleted ${environment.name}` }),
                            onError: ({ message }) => toast.add({ title: message, type: "error" }),
                        })
                    }
                    onClose={close}
                />
            )}
        </>
    )
}

type EditEnvironmentDialogProps = { workspace: string; environment: EnvironmentData; onClose: () => void }

function EditEnvironmentDialog({ workspace, environment, onClose }: EditEnvironmentDialogProps) {
    const { save } = useProjectEnvironments(workspace, environment.project_id)
    // A deployment can report a new URL while the form is open, so only what the person changed is sent.
    const [opened] = useState(environment)
    const { environment_id } = environment
    return (
        <EnvironmentFormDialog
            environment={environment}
            isPending={save.isPending}
            error={save.error}
            onSubmit={({ name, url }) =>
                save.mutate(
                    {
                        environment_id,
                        input: {
                            name: name === opened.name ? undefined : name,
                            url: url === opened.url ? undefined : url,
                        },
                    },
                    { onSuccess: onClose },
                )
            }
            onClose={onClose}
        />
    )
}

type EnvironmentHistoryProps = Omit<
    EnvironmentDialogProps,
    "deployments" | "onShowOlder" | "olderState" | "isLoading" | "error" | "onRetry"
> & {
    workspace: string
}

function EnvironmentHistory({ workspace, environment, ...props }: EnvironmentHistoryProps) {
    const history = useEnvironmentDeployments(workspace, environment.project_id, environment.environment_id)
    return (
        <EnvironmentDialog
            {...props}
            environment={environment}
            deployments={history.data?.pages.flatMap((page) => page.deployments) ?? []}
            onShowOlder={history.hasNextPage ? () => void history.fetchNextPage() : undefined}
            olderState={history.isFetchingNextPage ? "loading" : history.isFetchNextPageError ? "failed" : "idle"}
            isLoading={history.isLoading}
            error={history.data ? undefined : history.error?.message}
            onRetry={() => void history.refetch()}
        />
    )
}
