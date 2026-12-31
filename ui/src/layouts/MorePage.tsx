import { type Hue, hueFor, InitialMark } from "@denrei/kit/components/app/initial-mark"
import { Person } from "@denrei/kit/components/app/people"
import { useTheme } from "@denrei/kit/theme"
import { Link } from "@tanstack/react-router"
import {
    Check,
    LayoutTemplate,
    LogOut,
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

export type MorePageProps = {
    workspace: MoreWorkspace
    workspaces: readonly MoreWorkspace[]
    user: { user_id: string; name: string }
    projects: readonly MoreProject[]
    favorites: readonly { id: string; label: ReactNode; icon: ReactNode; render: ReactElement }[]
    canSignOut: boolean
}

const initialOf = (name: string) => name.charAt(0).toUpperCase()

export function MorePage({ workspace, workspaces, user, projects, favorites, canSignOut }: MorePageProps) {
    const [isWorkspaceOpen, setIsWorkspaceOpen] = useState(false)
    const isDark = useTheme().resolvedTheme === "dark"
    const runCommand = useRunCommand()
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
            isExpanded: isWorkspaceOpen,
            render: <button type="button" onClick={() => setIsWorkspaceOpen((open) => !open)} />,
        },
        ...(isWorkspaceOpen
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
        ...projects.map((project) => ({
            id: project.key,
            label: project.name,
            icon: <InitialMark name={project.name} hue={project.hue} />,
            render: (
                <Link
                    to="/$workspace/projects/$key/$section"
                    params={{ ...params, key: project.key, section: "overview" }}
                />
            ),
        })),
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
