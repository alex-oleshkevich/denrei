import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { useAuthAdapter } from "@/auth/adapter"
import type { CommandEnv, PaletteProject, PaletteWorkspace } from "@/commands"
import { releaseLabel } from "@/features/releases"
import { settingsGroupsFor } from "@/layouts/settings-sections"
import { api } from "@/lib/api"
import { pageLink } from "@/lib/page-path"
import { MANAGER_ROLES } from "@/lib/roles"
import type { CommandMenuItem, CommandMenuSearchStatus } from "./CommandMenu"

export type SearchResults = {
    issues: { issue_id: string; key: string; title: string }[]
    epics: { epic_id: string; title: string; home: string }[]
    releases: { release_id: string; version: string; name: string | null; home: string }[]
    pages: { page_id: string; title: string; home: string }[]
    sessions: { session_id: string; title: string; project_key: string | null }[]
}

export type PaletteLink = CommandMenuItem & { open(): void }

type Navigate = CommandEnv["navigate"]

const WIKI_HOME = "wiki"
const PROJECT_SETTINGS = [
    { id: "general", title: "Project settings", path: "", extra: [] },
    { id: "repositories", title: "Repositories", path: "", extra: ["repository", "github", "git"] },
    { id: "labels", title: "Labels", path: "/labels", extra: ["tags"] },
    { id: "statuses", title: "Statuses", path: "/statuses", extra: ["release", "workflow"] },
    { id: "apps", title: "Apps", path: "/apps", extra: ["versions"] },
    { id: "memories", title: "Agent memories", path: "/memories", extra: ["memories", "decisions"] },
] as const

export function useWorkspaceSearch(
    workspace: string | undefined,
    query: string,
    projectKey: string | undefined,
): { results: SearchResults | undefined; status: CommandMenuSearchStatus } {
    const { getToken } = useAuthAdapter()
    const enabled = workspace !== undefined && query !== ""
    const { data, isError, isFetching } = useQuery({
        queryKey: ["workspace-search", workspace, query, projectKey],
        queryFn: () =>
            api<SearchResults>(
                "GET",
                `/api/workspaces/${encodeURIComponent(workspace ?? "")}/search?q=${encodeURIComponent(query)}${
                    projectKey ? `&project_key=${encodeURIComponent(projectKey)}` : ""
                }`,
                undefined,
                getToken,
            ),
        enabled,
        placeholderData: keepPreviousData,
        retry: false,
    })
    if (!enabled) return { results: undefined, status: "idle" }
    return { results: data, status: isError ? "failed" : isFetching ? "pending" : "idle" }
}

export function resourceItems(results: SearchResults, workspace: string, navigate: Navigate): PaletteLink[] {
    return [
        ...results.issues.map((issue) => ({
            id: `issue:${issue.issue_id}`,
            title: issue.title,
            section: "Issues",
            detail: `Issue · ${issue.key}`,
            open: () => navigate({ to: "/$workspace/issue/$key", params: { workspace, key: issue.key } }),
        })),
        ...results.epics.map((epic) => ({
            id: `epic:${epic.epic_id}`,
            title: epic.title,
            section: "Epics",
            detail: `Epic · ${epic.home}`,
            open: () =>
                navigate({
                    to: "/$workspace/projects/$key/epics/$epic_id",
                    params: { workspace, key: epic.home, epic_id: epic.epic_id },
                }),
        })),
        ...results.releases.map((release) => ({
            id: `release:${release.release_id}`,
            title: releaseLabel(release),
            section: "Releases",
            detail: `Release · ${release.home}`,
            open: () =>
                navigate({
                    to: "/$workspace/projects/$key/releases/$release_id",
                    params: { workspace, key: release.home, release_id: release.release_id },
                }),
        })),
        ...results.pages.map((page) => ({
            id: `page:${page.page_id}`,
            title: page.title,
            section: "Pages",
            detail: `Page · ${page.home === WIKI_HOME ? "Wiki" : page.home}`,
            open: () => navigate(pageLink(workspace, page)),
        })),
        ...results.sessions.map((session) => ({
            id: `session:${session.session_id}`,
            title: session.title,
            section: "Sessions",
            detail: session.project_key ? `Session · ${session.project_key}` : "Session",
            open: () =>
                navigate({
                    to: "/$workspace/sessions/$session_id",
                    params: { workspace, session_id: session.session_id },
                }),
        })),
    ]
}

export function placeItems(
    projects: readonly PaletteProject[],
    workspaces: readonly PaletteWorkspace[],
    workspace: string,
    navigate: Navigate,
): PaletteLink[] {
    const workspaceRows = workspaces
        .filter((other) => other.slug !== workspace)
        .map((other) => ({
            id: `workspace:${other.slug}`,
            title: `Switch to ${other.name}`,
            section: "Workspaces",
            detail: "Workspace",
            keywords: ["switch", "workspace", other.slug],
            open: () => navigate({ to: "/$workspace/", params: { workspace: other.slug } }),
        }))

    const projectRows = projects.map((project) => ({
        id: `project:${project.key}`,
        title: project.name,
        section: "Projects",
        detail: `Project · ${project.key}`,
        keywords: [project.key],
        open: () =>
            navigate({
                to: "/$workspace/projects/$key/$section",
                params: { workspace, key: project.key, section: "issues" },
            }),
    }))

    const role = workspaces.find((candidate) => candidate.slug === workspace)?.role ?? ""
    const settingsRows = settingsGroupsFor(MANAGER_ROLES.includes(role)).flatMap((group) =>
        group.items.flatMap((item) => {
            const open = () => navigate({ to: item.to, params: { workspace } })
            const sections: readonly { label: string; keywords: readonly string[] }[] =
                "sections" in item ? item.sections : []
            return [
                {
                    id: `settings:${item.to}`,
                    title: item.label,
                    section: "Settings",
                    detail: "Settings",
                    keywords: item.keywords,
                    open,
                },
                ...sections.map((section) => ({
                    id: `settings:${item.to}:${section.label}`,
                    title: section.label,
                    section: "Settings",
                    detail: `Settings · ${item.label}`,
                    keywords: section.keywords,
                    open,
                })),
            ]
        }),
    )

    const projectSettingsRows = projects.flatMap((project) =>
        PROJECT_SETTINGS.map((row) => ({
            id: `settings:${project.key}:${row.id}`,
            title: row.title,
            section: "Settings",
            detail: `Settings · ${project.key}`,
            keywords: [project.name, project.key, ...row.extra],
            open: () =>
                navigate({
                    to: `/$workspace/settings/projects/$key${row.path}`,
                    params: { workspace, key: project.key },
                }),
        })),
    )

    return [...workspaceRows, ...projectRows, ...settingsRows, ...projectSettingsRows]
}
