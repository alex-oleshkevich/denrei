import { type Hue, hueFor, InitialMark } from "@denrei/kit/components/app/initial-mark"
import { Person } from "@denrei/kit/components/app/people"
import { useTheme } from "@denrei/kit/theme"
import { Link } from "@tanstack/react-router"
import {
    Check,
    LayoutTemplate,
    LogOut,
    type LucideIcon,
    Moon,
    Plug,
    Plus,
    Repeat2,
    Settings,
    Sparkles,
    Sun,
    Workflow,
} from "lucide-react"
import { type ReactElement, type ReactNode, useState } from "react"
import { useRunCommand } from "@/commands"
import { MenuList, type MenuListRow, type MenuListSection } from "./MenuList"
import { ShellHeader } from "./PanelLayout"

type MoreWorkspace = { name: string; slug: string }

type MoreProject = { project_id: string; key: string; name: string; hue: Hue }

type MoreProjectSection = {
    id: "overview" | "issues" | "epics" | "releases" | "environments" | "pages" | "sessions"
    label: string
    icon: LucideIcon
}

export type MorePageProps = {
    workspace: MoreWorkspace
    workspaces: readonly MoreWorkspace[]
    user: { user_id: string; name: string }
    projects: readonly MoreProject[]
    projectSections: readonly MoreProjectSection[]
    favorites: readonly { id: string; label: ReactNode; icon: ReactNode; render: ReactElement }[]
    canSignOut: boolean
}

const initialOf = (name: string) => name.charAt(0).toUpperCase()

// Outlives the page, so going back from a project section finds the project still open.
let lastExpandedId: string | undefined

export function MorePage({
    workspace,
    workspaces,
    user,
    projects,
    projectSections,
    favorites,
    canSignOut,
}: MorePageProps) {
    const [expandedId, setExpandedId] = useState(lastExpandedId)
    const isDark = useTheme().resolvedTheme === "dark"
    const runCommand = useRunCommand()
    const toggleExpanded = (id: string) => {
        lastExpandedId = expandedId === id ? undefined : id
        setExpandedId(lastExpandedId)
    }
    const params = { workspace: workspace.slug }

    const workspaceRows: MenuListRow[] = [
        {
            id: "workspace",
            label: workspace.name,
            icon: (
                <span className="size-4 grid place-items-center rounded-sm bg-brand font-bold text-brand-foreground text-glyph-xs">
                    {initialOf(workspace.name)}
                </span>
            ),
            chevron: "expand",
            isExpanded: expandedId === "workspace",
            render: <button type="button" onClick={() => toggleExpanded("workspace")} />,
        },
        ...(expandedId === "workspace"
            ? [
                  ...workspaces.map((other) => ({
                      id: `workspace:${other.slug}`,
                      label: other.name,
                      icon: other.slug === workspace.slug ? <Check /> : undefined,
                      chevron: "none" as const,
                      isIndented: true,
                      render: <Link to="/$workspace/" params={{ workspace: other.slug }} />,
                  })),
                  {
                      id: "workspace:new",
                      label: "Create workspace",
                      icon: <Plus />,
                      chevron: "none" as const,
                      isIndented: true,
                      render: <button type="button" onClick={() => runCommand("create-workspace")} />,
                  },
              ]
            : []),
    ]

    const projectRows: MenuListRow[] = [
        ...projects.flatMap((project) => [
            {
                id: project.key,
                label: project.name,
                icon: <InitialMark name={project.name} hue={project.hue} />,
                chevron: "expand" as const,
                isExpanded: expandedId === project.key,
                render: <button type="button" onClick={() => toggleExpanded(project.key)} />,
            },
            ...(expandedId === project.key
                ? [
                      ...projectSections.map((section) => ({
                          id: `${project.key}:${section.id}`,
                          label: section.label,
                          icon: <section.icon />,
                          isIndented: true,
                          render: (
                              <Link
                                  to="/$workspace/projects/$key/$section"
                                  params={{ ...params, key: project.key, section: section.id }}
                              />
                          ),
                      })),
                      {
                          id: `${project.key}:settings`,
                          label: "Project settings",
                          icon: <Settings />,
                          isIndented: true,
                          render: (
                              <Link to="/$workspace/settings/projects/$key" params={{ ...params, key: project.key }} />
                          ),
                      },
                  ]
                : []),
        ]),
        {
            id: "new-project",
            label: "New project",
            icon: <Plus />,
            chevron: "none",
            render: <button type="button" onClick={() => runCommand("new-project")} />,
        },
    ]

    const sections: MenuListSection[] = [
        { id: "workspace", rows: workspaceRows },
        ...(favorites.length > 0 ? [{ id: "favorites", heading: "Favorites", rows: favorites }] : []),
        { id: "projects", heading: "Projects", rows: projectRows },
        {
            id: "app",
            rows: [
                {
                    id: "assistant",
                    label: "Assistant",
                    icon: <Sparkles />,
                    render: <Link to="/$workspace/assistant" params={params} />,
                },
                {
                    id: "loops",
                    label: "Loops",
                    icon: <Repeat2 />,
                    render: <Link to="/$workspace/loops" params={params} />,
                },
                {
                    id: "plans",
                    label: "Plans",
                    icon: <Workflow />,
                    render: <Link to="/$workspace/plans" params={params} />,
                },
                {
                    id: "mockups",
                    label: "Mockups",
                    icon: <LayoutTemplate />,
                    render: <Link to="/$workspace/mockups" params={params} />,
                },
                {
                    id: "connect",
                    label: "Connect an agent",
                    icon: <Plug />,
                    render: <Link to="/$workspace/connect" params={params} />,
                },
                {
                    id: "settings",
                    label: "Settings",
                    icon: <Settings />,
                    render: <Link to="/$workspace/settings" params={params} />,
                },
            ],
        },
        {
            id: "account",
            rows: [
                {
                    id: "profile",
                    label: user.name,
                    icon: <Person person={{ name: user.name, hue: hueFor(user.user_id) }} size={16} />,
                    render: <Link to="/$workspace/settings/profile" params={params} />,
                },
                {
                    id: "theme",
                    label: isDark ? "Light theme" : "Dark theme",
                    icon: isDark ? <Sun /> : <Moon />,
                    chevron: "none",
                    render: <button type="button" onClick={() => runCommand("toggle-theme")} />,
                },
                ...(canSignOut
                    ? [
                          {
                              id: "sign-out",
                              label: "Sign out",
                              icon: <LogOut />,
                              chevron: "none" as const,
                              render: <button type="button" onClick={() => runCommand("sign-out")} />,
                          },
                      ]
                    : []),
            ],
        },
    ]

    return (
        <>
            <ShellHeader crumbs={[{ label: "More" }]} />
            <div className="min-h-0 flex-1 overflow-auto bg-settings-panel">
                <MenuList sections={sections} />
            </div>
        </>
    )
}
