import type { Hotkey } from "@tanstack/react-hotkeys"
import type { UseNavigateResult } from "@tanstack/react-router"
import {
    Copy,
    FileSearch,
    Keyboard,
    Link,
    LogOut,
    type LucideIcon,
    Moon,
    Pencil,
    Plus,
    Search,
    Settings,
    UserPlus,
    Users,
} from "lucide-react"
import { openOverlay, toggleOverlay } from "./overlay-store"

export type CommandSection = "Navigation" | "General" | "Members"
export type CommandScope = "global" | "members" | "projects" | "issues" | "issue" | "pages" | "page"

export type CommandContext = {
    members?: { invite(): void }
    projects?: { create(): void }
    issues?: { create(): void }
    issue?: { markDuplicate(): void }
    pages?: { create(): void }
    page?: { rename(): void; copyLink(): void; newSubpage(): void; duplicate(): void; isTrashed: boolean }
}

export type CommandEnv = {
    navigate: UseNavigateResult<string>
    workspace?: string
    toggleTheme(): void
    signOut?(): void
}

export type CommandRunContext = CommandEnv & CommandContext
type CommandRun = Required<CommandRunContext>

export type Command = {
    id: string
    title: string
    section: CommandSection
    icon: LucideIcon
    hotkey?: Hotkey
    scope: CommandScope
    inOverlay?: true
    when?(ctx: CommandRunContext): boolean
    run(ctx: CommandRun): void
}

const hasWorkspace = (ctx: CommandRunContext) => ctx.workspace !== undefined

const goTo =
    (to: "/$workspace/settings" | "/$workspace/settings/members") =>
    ({ navigate, workspace }: CommandRun) =>
        navigate({ to, params: { workspace } })

export const commands: readonly Command[] = [
    {
        id: "go-settings",
        title: "Go to settings",
        section: "Navigation",
        icon: Settings,
        hotkey: ["G", "S"],
        scope: "global",
        when: hasWorkspace,
        run: goTo("/$workspace/settings"),
    },
    {
        id: "go-members",
        title: "Go to members",
        section: "Navigation",
        icon: Users,
        hotkey: ["G", "M"],
        scope: "global",
        when: hasWorkspace,
        run: goTo("/$workspace/settings/members"),
    },
    {
        id: "go-page",
        title: "Go to page…",
        section: "Navigation",
        icon: FileSearch,
        scope: "global",
        when: hasWorkspace,
        run: () => openOverlay("goToPage"),
    },
    {
        id: "open-command-menu",
        title: "Open command menu",
        section: "General",
        icon: Search,
        hotkey: "Mod+K",
        scope: "global",
        inOverlay: true,
        run: () => toggleOverlay("command"),
    },
    {
        id: "toggle-theme",
        title: "Toggle theme",
        section: "General",
        icon: Moon,
        hotkey: "Mod+Shift+L",
        scope: "global",
        run: ({ toggleTheme }) => toggleTheme(),
    },
    {
        id: "show-shortcuts",
        title: "Show keyboard shortcuts",
        section: "General",
        icon: Keyboard,
        hotkey: "?",
        scope: "global",
        run: () => openOverlay("shortcuts"),
    },
    {
        id: "sign-out",
        title: "Sign out",
        section: "General",
        icon: LogOut,
        scope: "global",
        when: ({ signOut }) => signOut !== undefined,
        run: ({ signOut }) => signOut(),
    },
    {
        id: "invite-members",
        title: "Invite members",
        section: "Members",
        icon: UserPlus,
        hotkey: "I",
        scope: "members",
        run: ({ members }) => members.invite(),
    },
    {
        id: "new-issue",
        title: "New issue",
        section: "General",
        icon: Plus,
        hotkey: "C",
        scope: "issues",
        run: ({ issues }) => issues.create(),
    },
    {
        id: "mark-duplicate",
        title: "Mark as duplicate…",
        section: "General",
        icon: Copy,
        scope: "issue",
        run: ({ issue }) => issue.markDuplicate(),
    },
    {
        id: "new-page",
        title: "New page",
        section: "General",
        icon: Plus,
        hotkey: "N",
        scope: "pages",
        run: ({ pages }) => pages.create(),
    },
    {
        id: "rename-page",
        title: "Rename page",
        section: "General",
        icon: Pencil,
        hotkey: "F2",
        scope: "page",
        run: ({ page }) => page.rename(),
    },
    {
        id: "new-subpage",
        title: "New subpage",
        section: "General",
        icon: Plus,
        scope: "page",
        run: ({ page }) => page.newSubpage(),
    },
    {
        id: "duplicate-page",
        title: "Duplicate page",
        section: "General",
        icon: Copy,
        scope: "page",
        when: ({ page }) => page?.isTrashed === false,
        run: ({ page }) => page.duplicate(),
    },
    {
        id: "copy-page-link",
        title: "Copy page link",
        section: "General",
        icon: Link,
        scope: "page",
        run: ({ page }) => page.copyLink(),
    },
    {
        id: "new-project",
        title: "New project",
        section: "General",
        icon: Plus,
        scope: "projects",
        run: ({ projects }) => projects.create(),
    },
]
