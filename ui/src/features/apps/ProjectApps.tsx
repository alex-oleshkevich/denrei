import type { PersonData } from "@denrei/kit/components/app/people"
import { NotFoundState } from "@denrei/kit/components/app/route-states"
import { SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { cn } from "@denrei/kit/lib/utils"
import { useMutation } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { ChevronLeft } from "lucide-react"
import { type ReactNode, useMemo, useState } from "react"
import { openOverlay, usePageCommandContext } from "@/commands"
import { useWorkspacePeople } from "@/features/issues"
import type { ProjectData } from "@/features/projects"
import { navItemClass } from "@/layouts/sidebar-nav"
import { type AppData, AppsSection } from "./AppsSection"
import { AppVersionHistory } from "./AppVersionHistory"
import { AppDialog, SetVersionDialog, type SetVersionInput } from "./app-dialogs"
import { type AppView, useAppVersions, useProjectApps } from "./apps-data"

type AppEdit = { kind: "rename" | "version"; app: AppData }

export type ProjectAppsProps = {
    workspace: string
    project: ProjectData
    /** The app whose version history is open; without it the page lists the apps. */
    app_id?: string
}

export function ProjectApps({ workspace, project, app_id }: ProjectAppsProps) {
    const { apps, isLoading, error, retry, renameApp, setAppVersion } = useProjectApps(workspace, project.project_id)
    const [edit, setEdit] = useState<AppEdit>()
    const app = apps.find((candidate) => candidate.app_id === app_id)
    const appsLink = <Link to="/$workspace/settings/projects/$key/apps" params={{ workspace, key: project.key }} />
    const rename = (renamed: AppData) => setEdit({ kind: "rename", app: renamed })
    const setVersion = (versioned: AppData) => setEdit({ kind: "version", app: versioned })
    const close = () => setEdit(undefined)

    let content: ReactNode
    if (app_id === undefined) {
        content = (
            <>
                <SettingsTitle title="Apps" description={`What ${project.name} ships, with each live version.`} />
                <AppsSection
                    apps={apps}
                    isLoading={isLoading}
                    error={error?.message}
                    onRetry={retry}
                    onNew={() => openOverlay("createApp")}
                    linkTo={(linked) => (
                        <Link
                            to="/$workspace/settings/projects/$key/apps"
                            params={{ workspace, key: project.key }}
                            search={{ app: linked.app_id }}
                        />
                    )}
                    onRename={rename}
                    onSetVersion={setVersion}
                />
            </>
        )
    } else if (app) {
        content = (
            <AppHistory
                workspace={workspace}
                projectKey={project.key}
                app={app}
                onRename={() => rename(app)}
                onSetVersion={() => setVersion(app)}
            />
        )
    } else if (isLoading) {
        content = <Skeleton className="h-48 w-full" />
    } else {
        content = (
            <NotFoundState
                line={error ? "Could not load apps." : "App not found"}
                home={appsLink}
                homeLabel="All apps"
                homeIcon={<ChevronLeft />}
            />
        )
    }

    return (
        <>
            {content}
            {edit?.kind === "rename" && <RenameAppDialog app={edit.app} onRename={renameApp} onClose={close} />}
            {edit?.kind === "version" && <LiveVersionDialog app={edit.app} onSave={setAppVersion} onClose={close} />}
        </>
    )
}

type AppHistoryProps = {
    workspace: string
    projectKey: string
    app: AppView
    onRename: () => void
    onSetVersion: () => void
}

const UNKNOWN_PERSON: PersonData = { name: "Someone", hue: "indigo" }

function AppHistory({ workspace, projectKey, app, onRename, onSetVersion }: AppHistoryProps) {
    const { versions, isLoading, error, retry } = useAppVersions(workspace, app.project_id, app.app_id)
    const { people } = useWorkspacePeople(workspace)
    usePageCommandContext({ app: { title: app.name, rename: onRename, setVersion: onSetVersion } })

    const rows = useMemo(() => {
        const personById = new Map(people.map((person) => [person.id, person]))
        const personOf = (user_id: string) => personById.get(user_id) ?? UNKNOWN_PERSON
        return versions.map((version) => {
            const actor = personOf(version.actor_id)
            const name = version.on_behalf_of
                ? `${actor.name} (for ${personOf(version.on_behalf_of).name})`
                : actor.name
            return { ...version, actor: { ...actor, name } }
        })
    }, [versions, people])

    return (
        <>
            <Link
                to="/$workspace/settings/projects/$key/apps"
                params={{ workspace, key: projectKey }}
                activeOptions={{ exact: true }}
                className={cn(navItemClass, "mb-4 ml-2 w-fit pr-2.5 text-fg-secondary")}
            >
                <ChevronLeft /> Apps
            </Link>
            <AppVersionHistory
                name={app.name}
                versions={rows}
                isLoading={isLoading}
                error={error?.message}
                onRetry={retry}
                onRename={onRename}
                onSetVersion={onSetVersion}
            />
        </>
    )
}

type RenameAppDialogProps = {
    app: AppData
    onRename: (app_id: string, name: string) => Promise<unknown>
    onClose: () => void
}

function RenameAppDialog({ app, onRename, onClose }: RenameAppDialogProps) {
    const rename = useMutation({ mutationFn: (name: string) => onRename(app.app_id, name), onSuccess: onClose })
    return (
        <AppDialog
            app={app}
            isPending={rename.isPending}
            error={rename.error}
            onSubmit={rename.mutate}
            onClose={onClose}
        />
    )
}

type LiveVersionDialogProps = {
    app: AppData
    onSave: (app_id: string, input: SetVersionInput) => Promise<unknown>
    onClose: () => void
}

function LiveVersionDialog({ app, onSave, onClose }: LiveVersionDialogProps) {
    const save = useMutation({
        mutationFn: (input: SetVersionInput) => onSave(app.app_id, input),
        onSuccess: onClose,
    })
    return (
        <SetVersionDialog
            app={app}
            isPending={save.isPending}
            error={save.error}
            onSubmit={save.mutate}
            onClose={onClose}
        />
    )
}
