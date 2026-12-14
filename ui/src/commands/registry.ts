import { copyToClipboard } from "@denrei/kit/lib/clipboard"
import type { Hotkey } from "@tanstack/react-hotkeys"
import type { UseNavigateResult } from "@tanstack/react-router"
import { navigationCommands } from "./navigation"
import { openOverlay, toggleOverlay } from "./overlay-store"

export type CommandSection = "Navigation" | "General" | "Members" | "Issue" | "Criterion" | "List" | "Session"
export type CommandScope =
    | "global"
    | "members"
    | "projects"
    | "issues"
    | "issue"
    | "criterion"
    | "issueList"
    | "pages"
    | "page"
    | "sessions"
    | "session"
    | "sessionOptions"

export type SessionPickerKind = "model" | "effort"

export type IssuePickerKind =
    | "status"
    | "priority"
    | "type"
    | "assignee"
    | "delegate"
    | "reporter"
    | "labels"
    | "parent"
    | "epic"
    | "blocked_by"
    | "blocks"
    | "related"
    | "duplicate_of"

export type CriterionStatus = "open" | "passed" | "failed"

export type PaletteProject = { key: string; name: string }

export type CommandContext = {
    members?: { invite(): void }
    projects?: { create(): void; list: readonly PaletteProject[] }
    issues?: { create(): void }
    sessions?: { create(): void }
    session?: { canStop: boolean; stop(): void }
    sessionOptions?: { openPicker(kind: SessionPickerKind): void }
    issueList?: { moveCursor(step: 1 | -1): void; openFocused(): void; peekFocused(): void }
    issue?: {
        key: string
        isDeleted: boolean
        previousKey?: string
        nextKey?: string
        remove(): void
        restore(): void
        addSubIssue(): void
        addCriterion?(): void
        openPicker(kind: IssuePickerKind): void
        pickers?: readonly IssuePickerKind[]
    }
    criterion?: {
        status: CriterionStatus
        isFirst: boolean
        isLast: boolean
        mark(status: CriterionStatus): void
        edit(): void
        move(offset: -1 | 1): void
        remove(): void
    }
    pages?: { create(): void }
    page?: { rename(): void; copyLink(): void; newSubpage(): void; duplicate(): void; isTrashed: boolean }
}

export type CommandEnv = {
    navigate: UseNavigateResult<string>
    workspace?: string
    projectKey?: string
    toggleTheme(): void
    signOut?(): void
}

export type CommandRunContext = CommandEnv & CommandContext
export type CommandRun = Required<CommandRunContext>

export type Command = {
    id: string
    title: string
    section: CommandSection
    hotkey?: Hotkey
    keywords?: readonly string[]
    scope: CommandScope
    inOverlay?: true
    destructive?: true
    startsGroup?: true
    when?(ctx: CommandRunContext): boolean
    run(ctx: CommandRun): void
}

const isLiveIssue = ({ issue }: CommandRunContext) => issue?.isDeleted === false

const criterionMarkRows: readonly (readonly [id: string, status: CriterionStatus, hotkey: Hotkey])[] = [
    ["criterion-mark-passed", "passed", "V"],
    ["criterion-mark-failed", "failed", "X"],
    ["criterion-mark-open", "open", "O"],
]

const criterionMarkCommands: readonly Command[] = criterionMarkRows.map(([id, status, hotkey]) => ({
    id,
    title: `Mark criterion ${status}`,
    section: "Criterion",
    hotkey,
    scope: "criterion",
    when: ({ criterion }) => criterion?.status !== status,
    run: ({ criterion }) => criterion.mark(status),
}))

const goToIssue =
    (neighbor: "previousKey" | "nextKey") =>
    ({ navigate, workspace, issue }: CommandRun) =>
        navigate({ to: "/$workspace/issue/$key", params: { workspace, key: issue[neighbor] as string } })

const issuePickerRows: readonly (readonly [
    id: string,
    title: string,
    kind: IssuePickerKind,
    hotkey?: Hotkey,
    keywords?: readonly string[],
])[] = [
    ["issue-status", "Change status…", "status", "S", ["state"]],
    ["issue-priority", "Change priority…", "priority", "P"],
    ["issue-type", "Change type…", "type", "T"],
    ["issue-assignee", "Change assignee…", "assignee", "A", ["assign", "owner"]],
    ["issue-delegate", "Change delegate…", "delegate", "D"],
    ["issue-reporter", "Change reporter…", "reporter", "R"],
    ["issue-labels", "Change labels…", "labels", "L", ["tags"]],
    ["issue-parent", "Set parent…", "parent"],
    ["issue-epic", "Set epic…", "epic"],
    ["issue-blocked-by", "Add blocker…", "blocked_by", undefined, ["depends", "dependency"]],
    ["issue-blocks", "Add blocked issue…", "blocks"],
    ["issue-related", "Add related issue…", "related"],
    ["issue-duplicate-of", "Mark as duplicate…", "duplicate_of"],
]

const issuePickerCommands: readonly Command[] = issuePickerRows.map(([id, title, kind, hotkey, keywords]) => ({
    id,
    startsGroup: id === "issue-blocked-by" ? true : undefined,
    title,
    section: "Issue",
    hotkey,
    keywords,
    scope: "issue",
    when: (ctx) => isLiveIssue(ctx) && (ctx.issue?.pickers?.includes(kind) ?? true),
    run: ({ issue }) => issue.openPicker(kind),
}))

export const commands: readonly Command[] = [
    ...navigationCommands,
    {
        id: "open-command-menu",
        title: "Open command menu",
        section: "General",
        hotkey: "Mod+K",
        scope: "global",
        inOverlay: true,
        run: () => toggleOverlay("command"),
    },
    {
        id: "toggle-theme",
        title: "Toggle theme",
        section: "General",
        keywords: ["dark", "light", "mode", "appearance", "theme"],
        hotkey: "Mod+Shift+L",
        scope: "global",
        run: ({ toggleTheme }) => toggleTheme(),
    },
    {
        id: "show-shortcuts",
        title: "Show keyboard shortcuts",
        section: "General",
        keywords: ["help", "keys", "hotkeys", "keyboard"],
        hotkey: "?",
        scope: "global",
        run: () => openOverlay("shortcuts"),
    },
    {
        id: "sign-out",
        title: "Sign out",
        section: "General",
        keywords: ["logout", "log out"],
        scope: "global",
        when: ({ signOut }) => signOut !== undefined,
        run: ({ signOut }) => signOut(),
    },
    {
        id: "invite-members",
        title: "Invite members",
        section: "Members",
        keywords: ["add people"],
        hotkey: "I",
        scope: "members",
        run: ({ members }) => members.invite(),
    },
    {
        id: "new-issue",
        title: "New issue",
        section: "General",
        keywords: ["create", "task", "bug"],
        hotkey: "C",
        scope: "issues",
        run: ({ issues }) => issues.create(),
    },
    {
        id: "new-session",
        title: "New session",
        section: "General",
        keywords: ["create", "start", "agent"],
        hotkey: "C",
        scope: "sessions",
        run: ({ sessions }) => sessions.create(),
    },
    {
        id: "session-stop",
        title: "Stop session",
        section: "Session",
        keywords: ["cancel", "halt"],
        scope: "session",
        when: ({ session }) => session?.canStop === true,
        run: ({ session }) => session.stop(),
    },
    {
        id: "session-model",
        title: "Change model…",
        section: "Session",
        scope: "sessionOptions",
        run: ({ sessionOptions }) => sessionOptions.openPicker("model"),
    },
    {
        id: "session-effort",
        title: "Change effort…",
        section: "Session",
        scope: "sessionOptions",
        run: ({ sessionOptions }) => sessionOptions.openPicker("effort"),
    },
    {
        id: "list-next",
        title: "Next row",
        section: "List",
        hotkey: "J",
        scope: "issueList",
        run: ({ issueList }) => issueList.moveCursor(1),
    },
    {
        id: "list-previous",
        title: "Previous row",
        section: "List",
        hotkey: "K",
        scope: "issueList",
        run: ({ issueList }) => issueList.moveCursor(-1),
    },
    {
        id: "list-open",
        title: "Open issue",
        section: "List",
        hotkey: "Enter",
        scope: "issueList",
        run: ({ issueList }) => issueList.openFocused(),
    },
    {
        id: "list-peek",
        title: "Peek issue",
        section: "List",
        hotkey: "Space",
        scope: "issueList",
        run: ({ issueList }) => issueList.peekFocused(),
    },
    ...issuePickerCommands,
    {
        id: "issue-copy-id",
        title: "Copy ID",
        section: "Issue",
        keywords: ["key"],
        scope: "issue",
        startsGroup: true,
        run: ({ issue }) => void copyToClipboard(issue.key, "issue ID"),
    },
    {
        id: "issue-copy-link",
        title: "Copy link",
        section: "Issue",
        keywords: ["url", "share"],
        scope: "issue",
        run: ({ issue, workspace }) =>
            void copyToClipboard(`${location.origin}/${workspace}/issue/${issue.key}`, "issue link"),
    },
    {
        id: "issue-add-sub-issue",
        title: "Add sub-issue",
        section: "Issue",
        keywords: ["child", "subtask"],
        scope: "issue",
        when: isLiveIssue,
        run: ({ issue }) => issue.addSubIssue(),
    },
    {
        id: "issue-add-criterion",
        title: "Add criterion",
        section: "Issue",
        keywords: ["acceptance", "criteria"],
        scope: "issue",
        when: (ctx) => isLiveIssue(ctx) && ctx.issue?.addCriterion !== undefined,
        run: ({ issue }) => issue.addCriterion?.(),
    },
    ...criterionMarkCommands,
    {
        id: "criterion-edit",
        title: "Edit criterion",
        section: "Criterion",
        hotkey: "Enter",
        scope: "criterion",
        run: ({ criterion }) => criterion.edit(),
    },
    {
        id: "criterion-move-up",
        title: "Move criterion up",
        section: "Criterion",
        hotkey: "Alt+ArrowUp",
        scope: "criterion",
        when: ({ criterion }) => criterion?.isFirst === false,
        run: ({ criterion }) => criterion.move(-1),
    },
    {
        id: "criterion-move-down",
        title: "Move criterion down",
        section: "Criterion",
        hotkey: "Alt+ArrowDown",
        scope: "criterion",
        when: ({ criterion }) => criterion?.isLast === false,
        run: ({ criterion }) => criterion.move(1),
    },
    {
        id: "criterion-delete",
        title: "Delete criterion",
        section: "Criterion",
        hotkey: "Mod+Backspace",
        destructive: true,
        scope: "criterion",
        startsGroup: true,
        run: ({ criterion }) => criterion.remove(),
    },
    {
        id: "issue-previous",
        title: "Previous issue",
        section: "Issue",
        scope: "issue",
        startsGroup: true,
        when: ({ issue }) => issue?.previousKey !== undefined,
        run: goToIssue("previousKey"),
    },
    {
        id: "issue-next",
        title: "Next issue",
        section: "Issue",
        scope: "issue",
        when: ({ issue }) => issue?.nextKey !== undefined,
        run: goToIssue("nextKey"),
    },
    {
        id: "issue-delete",
        title: "Delete",
        section: "Issue",
        keywords: ["remove", "trash"],
        destructive: true,
        scope: "issue",
        startsGroup: true,
        when: isLiveIssue,
        run: ({ issue }) => issue.remove(),
    },
    {
        id: "issue-restore",
        title: "Restore",
        section: "Issue",
        keywords: ["undelete", "untrash"],
        scope: "issue",
        startsGroup: true,
        when: ({ issue }) => issue?.isDeleted === true,
        run: ({ issue }) => issue.restore(),
    },
    {
        id: "new-page",
        title: "New page",
        section: "General",
        keywords: ["create", "doc"],
        hotkey: "N",
        scope: "pages",
        run: ({ pages }) => pages.create(),
    },
    {
        id: "rename-page",
        title: "Rename page",
        section: "General",
        hotkey: "F2",
        scope: "page",
        run: ({ page }) => page.rename(),
    },
    {
        id: "new-subpage",
        title: "New subpage",
        section: "General",
        keywords: ["child"],
        scope: "page",
        run: ({ page }) => page.newSubpage(),
    },
    {
        id: "duplicate-page",
        title: "Duplicate page",
        section: "General",
        keywords: ["copy"],
        scope: "page",
        when: ({ page }) => page?.isTrashed === false,
        run: ({ page }) => page.duplicate(),
    },
    {
        id: "copy-page-link",
        title: "Copy page link",
        section: "General",
        keywords: ["url", "share"],
        scope: "page",
        run: ({ page }) => page.copyLink(),
    },
    {
        id: "new-project",
        title: "New project",
        section: "General",
        keywords: ["create"],
        scope: "projects",
        run: ({ projects }) => projects.create(),
    },
]
