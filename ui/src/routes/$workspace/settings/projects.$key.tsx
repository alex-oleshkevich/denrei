import { ErrorState, NotFoundState } from "@denrei/kit/components/app/route-states"
import { SettingsBox, SettingsGroup, SettingsRow } from "@denrei/kit/components/app/settings/layout"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { Switch } from "@denrei/kit/components/ui/switch"
import { toast } from "@denrei/kit/components/ui/toast"
import { createFileRoute, Link, Outlet, useNavigate } from "@tanstack/react-router"
import {
    Boxes,
    CircleDashed,
    GitMerge,
    KeyRound,
    Lightbulb,
    ListChecks,
    MessageSquareReply,
    Tag,
    Wrench,
} from "lucide-react"
import { useMemo, useRef, useState } from "react"
import { usePageCommandContext } from "@/commands"
import {
    type ProjectChange,
    ProjectDangerZone,
    type ProjectData,
    ProjectGeneralSettings,
    useWorkspaceProjects,
    VersionSchemeSettings,
} from "@/features/projects"
import { useProjectReleases } from "@/features/releases"
import { RepositoriesSection, type RepositoryPicking, useAvailableRepositories, useGithub } from "@/features/settings"
import { SettingsPage } from "@/layouts/SettingsLayout"
import { useWorkspaceAccess } from "@/layouts/use-live-sync"
import { MANAGER_ROLES } from "@/lib/roles"

export const Route = createFileRoute("/$workspace/settings/projects/$key")({
    staticData: { title: "Project · Settings" },
    component: ProjectSettingsRoute,
})

function ProjectSettingsRoute() {
    const { workspace, key } = Route.useParams()
    const { user } = Route.useRouteContext()
    const navigate = useNavigate()
    const hasAccess = useWorkspaceAccess(workspace)
    const {
        projects,
        isLoading,
        error,
        updateProject,
        setCloseOnMerge,
        setRequirePassedCriteria,
        setWakeOnCiErrors,
        setWakeOnReviews,
        addRepository,
        removeRepository,
        deleteProject,
    } = useWorkspaceProjects(workspace)
    const rekeyedProjectId = useRef<string | undefined>(undefined)
    const project =
        projects.find((candidate) => candidate.key === key) ??
        projects.find((candidate) => candidate.project_id === rekeyedProjectId.current)
    const home = <Link to="/" />
    const role = user.workspaces.find((membership) => membership.slug === workspace)?.role ?? ""
    const canManage = MANAGER_ROLES.includes(role)
    const github = useGithub(workspace)
    const isConnected = github.isLoading
        ? undefined
        : github.error !== undefined || github.accounts.some((account) => account.state === "active")
    const [picking, setPicking] = useState<RepositoryPicking>()
    const available = useAvailableRepositories(workspace, project?.project_id, picking === "add")

    const saveOrToast = async (save: (current: ProjectData) => Promise<unknown>) => {
        if (!project) return
        try {
            await save(project)
        } catch (error) {
            toast.add({ title: error instanceof Error ? error.message : "Something went wrong", type: "error" })
        }
    }
    const toggleCloseOnMerge = () =>
        saveOrToast(({ project_id, close_on_merge }) => setCloseOnMerge(project_id, !close_on_merge))
    const toggleRequirePassedCriteria = () =>
        saveOrToast(({ project_id, require_passed_criteria }) =>
            setRequirePassedCriteria(project_id, !require_passed_criteria),
        )
    const toggleWakeOnCiErrors = () =>
        saveOrToast(({ project_id, wake_on_ci_errors }) => setWakeOnCiErrors(project_id, !wake_on_ci_errors))
    const toggleWakeOnReviews = () =>
        saveOrToast(({ project_id, wake_on_reviews }) => setWakeOnReviews(project_id, !wake_on_reviews))
    const hasRepository = project !== undefined && project.repositories.length > 0
    const canToggleReviews = hasRepository || project?.wake_on_reviews
    usePageCommandContext({
        projectSettings: project && {
            toggleCloseOnMerge,
            toggleRequirePassedCriteria,
            toggleWakeOnCiErrors,
            toggleWakeOnReviews: canToggleReviews ? toggleWakeOnReviews : undefined,
            addRepository: canManage && isConnected ? () => setPicking("add") : undefined,
            removeRepository: canManage && project.repositories.length > 0 ? () => setPicking("remove") : undefined,
        },
    })

    if (!hasAccess) {
        return (
            <ErrorState
                line="You no longer have access to this workspace."
                onReload={() => location.reload()}
                home={home}
            />
        )
    }
    if (error) return <ErrorState line="Could not load projects." onReload={() => location.reload()} home={home} />
    if (isLoading)
        return (
            <SettingsPage>
                <Skeleton className="h-6 w-48" />
                <Skeleton className="mt-6 h-48 w-full" />
            </SettingsPage>
        )
    if (!project) return <NotFoundState home={home} />

    const save = async (change: ProjectChange) => {
        rekeyedProjectId.current = project.project_id
        try {
            const saved = await updateProject(project.project_id, change)
            toast.add({ title: "Project updated" })
            if (saved.key !== key) await navigate({ to: Route.to, params: { workspace, key: saved.key } })
        } finally {
            rekeyedProjectId.current = undefined
        }
    }

    const remove = async () => {
        try {
            await deleteProject(project.project_id)
        } catch (error) {
            toast.add({ title: error instanceof Error ? error.message : "Something went wrong", type: "error" })
            throw error
        }
        await navigate({ to: "/$workspace/", params: { workspace } })
        toast.add({ title: `Deleted ${project.name}` })
    }

    return (
        <SettingsPage>
            <ProjectGeneralSettings key={project.project_id} project={project} onSave={save} />
            <ProjectVersions key={project.project_id} workspace={workspace} project={project} onSave={save} />
            <RepositoriesSection
                repositories={project.repositories}
                projects={projects}
                canManage={canManage}
                isConnected={isConnected}
                settingsLink={<Link to="/$workspace/settings/integrations/github" params={{ workspace }} />}
                available={available.repositories}
                hasLoadError={available.hasLoadError}
                onRetry={available.retry}
                picking={picking}
                onPickingChange={setPicking}
                onAdd={(link) => void saveOrToast(({ project_id }) => addRepository(project_id, link))}
                onRemove={(repository_id) =>
                    void saveOrToast(({ project_id }) => removeRepository(project_id, repository_id))
                }
            />
            <SettingsGroup title="Issues">
                <SettingsBox>
                    <SettingsRow
                        icon={<GitMerge />}
                        title="Close on PR merge"
                        description="Move an issue to Done when its last open pull request merges."
                        columns
                        control={
                            <Switch
                                aria-label="Close on PR merge"
                                checked={project.close_on_merge}
                                onCheckedChange={toggleCloseOnMerge}
                            />
                        }
                    />
                    <SettingsRow
                        icon={<Wrench />}
                        title="Fix CI errors"
                        description="Wake the issue's agent when checks fail on its pull request."
                        columns
                        control={
                            <Switch
                                aria-label="Fix CI errors"
                                checked={project.wake_on_ci_errors}
                                onCheckedChange={toggleWakeOnCiErrors}
                            />
                        }
                    />
                    <SettingsRow
                        icon={<MessageSquareReply />}
                        title="Act on reviews"
                        description={
                            hasRepository
                                ? "Wake the issue's agent when a person with write access reviews its pull request."
                                : "Link a repository to this project first."
                        }
                        columns
                        control={
                            <Switch
                                aria-label="Act on reviews"
                                checked={project.wake_on_reviews}
                                disabled={!canToggleReviews}
                                onCheckedChange={toggleWakeOnReviews}
                            />
                        }
                    />
                    <SettingsRow
                        icon={<ListChecks />}
                        title="Require passed criteria"
                        description="Agents can move an issue to In Review or Done only when every criterion is passed."
                        columns
                        control={
                            <Switch
                                aria-label="Require passed criteria"
                                checked={project.require_passed_criteria}
                                onCheckedChange={toggleRequirePassedCriteria}
                            />
                        }
                    />
                    <SettingsRow
                        icon={<Tag />}
                        title="Labels"
                        description={`Labels only ${project.name} issues can use`}
                        render={
                            <Link
                                to="/$workspace/settings/projects/$key/labels"
                                params={{ workspace, key: project.key }}
                            />
                        }
                    />
                    <SettingsRow
                        icon={<CircleDashed />}
                        title="Statuses"
                        description={`The steps that releases of ${project.name} go through`}
                        render={
                            <Link
                                to="/$workspace/settings/projects/$key/statuses"
                                params={{ workspace, key: project.key }}
                            />
                        }
                    />
                    <SettingsRow
                        icon={<Boxes />}
                        title="Apps"
                        description={`What ${project.name} ships, with each live version`}
                        render={
                            <Link
                                to="/$workspace/settings/projects/$key/apps"
                                params={{ workspace, key: project.key }}
                            />
                        }
                    />
                    {MANAGER_ROLES.includes(role) && (
                        <SettingsRow
                            icon={<KeyRound />}
                            title="Secrets"
                            description="Control which credentials agents can use."
                            render={
                                <Link
                                    to="/$workspace/settings/projects/$key/secrets"
                                    params={{ workspace, key: project.key }}
                                />
                            }
                        />
                    )}
                    <SettingsRow
                        icon={<Lightbulb />}
                        title="Agent memories"
                        description="Agents read pinned memories and decisions."
                        render={
                            <Link
                                to="/$workspace/settings/projects/$key/memories"
                                params={{ workspace, key: project.key }}
                            />
                        }
                    />
                </SettingsBox>
            </SettingsGroup>
            {MANAGER_ROLES.includes(role) && <ProjectDangerZone projectName={project.name} onDelete={remove} />}
            <Outlet />
        </SettingsPage>
    )
}

type ProjectVersionsProps = {
    workspace: string
    project: ProjectData
    onSave: (change: ProjectChange) => Promise<unknown>
}

function ProjectVersions({ workspace, project, onSave }: ProjectVersionsProps) {
    const { releases } = useProjectReleases(workspace, project.project_id)
    const versions = useMemo(
        () => releases.filter((release) => release.stage !== "canceled").map((release) => release.version),
        [releases],
    )
    return (
        <VersionSchemeSettings
            scheme={project.version_scheme}
            calverFormat={project.calver_format}
            versions={versions}
            onSave={onSave}
        />
    )
}
