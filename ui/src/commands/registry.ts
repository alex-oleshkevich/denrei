import { copyToClipboard } from "@denrei/kit/lib/clipboard"
import type { Hotkey } from "@tanstack/react-hotkeys"
import type { UseNavigateResult } from "@tanstack/react-router"
import { canManageWorkspace, hasWorkspace, navigationCommands } from "./navigation"
import { type CreateIssueEpic, type CreateIssueRelease, openOverlay, toggleOverlay } from "./overlay-store"
import { type PlanBoardContext, type PlanPlayContext, planBoardCommands } from "./plan-board-commands"
import { planCommands } from "./plan-commands"
import { type PlanDesignContext, planDesignCommands } from "./plan-design-commands"
import { type PlanFactContext, type PlanReferencesContext, planFactsCommands } from "./plan-facts-commands"
import {
    type MockupCommentContext,
    type MockupContext,
    type MockupsPageContext,
    planMockupCommands,
} from "./plan-mockup-commands"

export type CommandSection =
    | "Navigation"
    | "General"
    | "Members"
    | "Issue"
    | "Label"
    | "Criterion"
    | "List"
    | "Session"
    | "Epic"
    | "Release"
    | "Environment"
    | "Page"
    | "MCP server"
    | "Webhook"
    | "Loop"
    | "Plan"
    | "Board"
    | "Mockup"
    | "Screen"
    | "App"
export type CommandScope =
    | "global"
    | "members"
    | "agents"
    | "projects"
    | "projectSettings"
    | "issue"
    | "criterion"
    | "issueList"
    | "pages"
    | "page"
    | "assistant"
    | "workArea"
    | "session"
    | "sessionQuestion"
    | "sessionSend"
    | "sessionEdit"
    | "waitingMessage"
    | "epics"
    | "epic"
    | "loop"
    | "loops"
    | "loopList"
    | "planList"
    | "plan"
    | "newPlan"
    | "planChat"
    | "planReply"
    | "planChange"
    | "planRound"
    | "planItem"
    | "planCriterion"
    | "planScratchpad"
    | "planBoard"
    | "planPlay"
    | "planDesign"
    | "mockup"
    | "mockupComment"
    | "mockupsPage"
    | "planFact"
    | "planReferences"
    | "release"
    | "environments"
    | "environment"
    | "app"
    | "label"
    | "labels"
    | "releaseStatuses"
    | "deliveryStatuses"
    | "mcpServers"
    | "mcpServer"
    | "secretEntry"
    | "secretAccess"
    | "webhook"
    | "webhookDelivery"
    | "shell"
    | "github"
    | "codeHost"
    | "overview"

export type SendMode = "queue" | "steer"

export type PlanTab = "board" | "outline" | "facts" | "scratchpad"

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
    | "release"
    | "apps"
    | "blocked_by"
    | "blocks"
    | "related"
    | "duplicate_of"

export type EpicPickerKind = "lead" | "start_date" | "target_date" | "hue" | "issues" | "pages"

export type PagePickerKind = "moveTo"

export type LoopPickerKind = "agent" | "project" | "owner" | "recurrence"
export type ReleaseDialogKind = "status" | "ship" | "version" | "name" | "target_date" | "apps" | "delivery"

export type CriterionStatus = "open" | "passed" | "failed"

export type PaletteProject = { key: string; name: string }

export type PaletteWorkspace = { slug: string; name: string; role: string }

export type CommandContext = {
    members?: { invite(): void }
    agents?: { create(): void }
    projects?: { create(): void; list: readonly PaletteProject[] }
    projectSettings?: {
        toggleCloseOnMerge(): void
        toggleRequirePassedCriteria(): void
        toggleWakeOnCiErrors(): void
        toggleWakeOnReviews?(): void
        addRepository?(): void
        removeRepository?(): void
    }
    epics?: { create(): void }
    app?: { title: string; rename(): void; setVersion(): void; openDeliveryStatuses(): void }
    labels?: { create(): void }
    label?: { isTrashed: boolean; remove(): void; restore(): void }
    overview?: { canEdit: boolean; canWrite: boolean; write(): void; chooseWriter(): void }
    releaseStatuses?: { create(category: "planning" | "stabilizing"): void }
    deliveryStatuses?: { create(category: "pending" | "active" | "live" | "failed"): void }
    mcpServers?: { create(): void }
    secretEntry?: { edit(): void; check(): void; remove(): void }
    secretAccess?: { refresh(): void }
    mcpServer?: {
        allTools: boolean
        canReconnect: boolean
        canChangeClient: boolean
        refresh(): void
        reconnect(): void
        changeClient(): void
        setAllTools(all_tools: boolean): void
        remove(): void
    }
    webhook?: {
        isEnabled: boolean
        edit(): void
        sendTest(): void
        setEnabled(is_enabled: boolean): void
        replaceSecret(): void
        remove(): void
    }
    webhookDelivery?: { resend(): void }
    loops?: { create(): void }
    loopsPage?: { isShown: true }
    loopList?: { moveCursor(step: 1 | -1): void; open(): void }
    plansPage?: { isShown: true }
    planList?: { moveCursor(step: 1 | -1): void; open(): void }
    shell?: { workspaces: readonly PaletteWorkspace[]; toggleSidebar?(): void }
    github?: { connect(): void; signIn(): void }
    codeHost?: { disconnect(): void }
    sessionList?: { isShown: true }
    session?: { title: string; canStop: boolean; stop(): void; canRelease: boolean; release(): void }
    sessionQuestion?: { answer(): void }
    sessionSend?: { mode: SendMode; send(mode: SendMode): void }
    sessionEdit?: { cancel(): void }
    waitingMessage?: {
        canSteer: boolean
        canEdit: boolean
        canRemove: boolean
        isFirst: boolean
        isLast: boolean
        steer(): void
        edit(): void
        move(offset: -1 | 1): void
        remove(): void
    }
    issueList?: { moveCursor(step: 1 | -1): void; openFocused(): void; peekFocused(): void }
    issue?: {
        key: string
        title: string
        isDeleted: boolean
        previousKey?: string
        nextKey?: string
        openNeighbor?(key: string): void
        remove?(): void
        restore?(): void
        addSubIssue(): void
        addCriterion?(): void
        runAgain?(): void
        openPicker(kind: IssuePickerKind): void
        pickers?: readonly IssuePickerKind[]
    }
    criterion?: {
        status: CriterionStatus
        isFirst: boolean
        isLast: boolean
        mark(status: CriterionStatus): void
        goToComment?(): void
        edit(): void
        move(offset: -1 | 1): void
        remove(): void
    }
    pages?: { create(): void }
    epic?: {
        epic_id: string
        projectKey: string
        issuePreset: CreateIssueEpic
        previousId?: string
        nextId?: string
        openNeighbor?(epicId: string): void
        isTrashed?: true
        openPicker?(kind: EpicPickerKind): void
        remove?(): void
        restore?(): void
    }
    loop?: {
        loop_id: string
        title: string
        isEnabled: boolean
        canEdit: boolean
        canChangeOwner: boolean
        runBlocker?: string
        run(): void
        setEnabled(isEnabled: boolean): void
        openPicker?(kind: LoopPickerKind): void
        duplicate(): void
        remove(): void
    }
    plan?: {
        plan_id: string
        title: string
        create?(): void
        addEpic?(): void
        toggleChat?(): void
        toggleZen?(): void
        tab?: PlanTab
        openTab?(tab: PlanTab): void
        rename?(): void
        pickProject?(): void
        remove(): void
    }
    newPlan?: { startEmpty(): void; isGrilled: boolean; toggleGrill(): void }
    planChat?: {
        /** The chat of the plan has ended, so a new one can take its place. */
        startNew?(): void
        /** Opens the chat and puts the text in the message box. */
        ask?(prompt: string): void
    }
    /** The newest reply of the agent whose changes to the plan can be undone, or the one a button stands on. */
    planReply?: { undo(): void; show?(): void }
    /** The newest change of an agent that this chat does not show. */
    planChange?: { undo(): void }
    /** The question that the agent asks above the message box. */
    planRound?: { isLast: boolean; goOn?(): void; goBack?(): void; acceptAll(): void; draft(): void }
    planBoard?: PlanBoardContext
    planPlay?: PlanPlayContext
    planDesign?: PlanDesignContext
    mockup?: MockupContext
    mockupComment?: MockupCommentContext
    mockupsPage?: MockupsPageContext
    planFact?: PlanFactContext
    planReferences?: PlanReferencesContext
    /** The criterion of a draft issue that has focus. */
    planCriterion?: { remove(): void }
    /** Notes of the scratchpad that an earlier visit could not save. */
    planScratchpad?: { restore(): void; discard(): void }
    planItem?: {
        isFirst?: boolean
        isLast?: boolean
        /** Only an issue is in Now or Later. */
        isLater?: boolean
        /** Focus is in a field or button of the line, which takes Enter and Backspace itself. */
        isFocusInside?: boolean
        toggle?(): void
        move?(offset: -1 | 1): void
        moveToEpic?(): void
        setLater?(is_later: boolean): void
        pickEpic?(): void
        dropEpic?(): void
        remove?(): void
    }
    release?: {
        release_id: string
        projectKey: string
        title: string
        stage: "planning" | "stabilizing" | "released" | "canceled"
        /** A release that shipped once is never canceled or deleted. */
        wasReleased: boolean
        isTrashed: boolean
        hasApps: boolean
        /** The release is the screen's subject, so its hotkeys work. */
        isSubject?: true
        issuePreset?: CreateIssueRelease
        addIssues?(): void
        openDialog(kind: ReleaseDialogKind): void
        cancel(): void
        reopen(): void
        remove(): void
        restore(): void
    }
    environments?: { create(): void }
    environment?: {
        environment_id: string
        projectKey: string
        title: string
        url: string | null
        pullRequestUrl: string | null
        logUrl: string | null
        open(): void
        edit?(): void
        remove?(): void
    }
    assistant?: { ask(): void; startNew?(): void; openFull?(): void }
    workArea?: { projectId?: string; pick(): void; open?(): void; back?(): void; expand?(): void; close?(): void }
    page?: {
        title: string
        isTrashed: boolean
        isFullWidth?: boolean
        isFavorite?: boolean
        toggleFavorite?(): void
        restore?(): void
        deleteForever?(): void
        rename?(): void
        newSubpage?(): void
        duplicate?(): void
        openPicker?(kind: PagePickerKind): void
        copyLink?(): void
        copyText?(): void
        toggleFullWidth?(): void
        trash?(): void
        moveUp?(): void
        moveDown?(): void
    }
}

export type CommandEnv = {
    navigate: UseNavigateResult<string>
    workspace?: string
    projectKey?: string
    toggleTheme(): void
    installApp?(): void
    signOut?(): void
    emailOnAgentStop?: { isOn: boolean; toggle(): void }
}

export type CommandRunContext = CommandEnv & CommandContext
export type CommandRun = Required<CommandRunContext>

export type CreateCommandId =
    | "new-issue"
    | "new-epic"
    | "new-page"
    | "new-session"
    | "new-loop"
    | "new-release"
    | "new-plan"
    | "new-mockup"
    | "new-environment"

export type Command = {
    id: string
    title: string
    section: CommandSection
    hotkey?: Hotkey
    /** A second key for the same action, such as Delete beside Backspace. */
    otherHotkey?: Hotkey
    hotkeyWhen?(ctx: CommandRunContext): boolean
    keywords?: readonly string[]
    scope: CommandScope
    inOverlay?: true
    destructive?: true
    startsGroup?: true
    hiddenOnPhone?: true
    movesFocus?: true
    ignoresRepeat?: true
    checked?(ctx: CommandRunContext): boolean
    when?(ctx: CommandRunContext): boolean
    run(ctx: CommandRun): void
}

const issueUrl = (workspace: string, key: string) => `${location.origin}/${workspace}/issue/${key}`

const isLiveIssue = ({ issue }: CommandRunContext) => issue?.isDeleted === false

const isLivePage = ({ page }: CommandRunContext) => page?.isTrashed === false

const isLiveEpic = ({ epic }: CommandRunContext) => epic !== undefined && !epic.isTrashed

const isLiveRelease = ({ release }: CommandRunContext) => release?.isTrashed === false

const isOpenRelease = (ctx: CommandRunContext) =>
    isLiveRelease(ctx) && (ctx.release?.stage === "planning" || ctx.release?.stage === "stabilizing")

const releaseDialogRows: readonly (readonly [
    id: string,
    title: string,
    kind: ReleaseDialogKind,
    when: (ctx: CommandRunContext) => boolean,
    keywords?: readonly string[],
])[] = [
    ["release-rename", "Rename…", "name", isLiveRelease, ["name"]],
    ["release-change-version", "Change version…", "version", isOpenRelease],
    ["release-target-date", "Set target date…", "target_date", isLiveRelease],
    ["release-change-apps", "Change apps…", "apps", isOpenRelease],
    [
        "release-delivery",
        "Change delivery status…",
        "delivery",
        (ctx) => isLiveRelease(ctx) && ctx.release?.stage !== "canceled" && ctx.release?.hasApps === true,
        ["deploy", "app", "live"],
    ],
]

const releaseDialogCommands: readonly Command[] = releaseDialogRows.map(([id, title, kind, when, keywords]) => ({
    id,
    title,
    section: "Release",
    keywords,
    scope: "release",
    startsGroup: id === "release-rename" ? true : undefined,
    when,
    run: ({ release }) => release.openDialog(kind),
}))

const releaseCommands: readonly Command[] = [
    {
        id: "release-add-issues",
        title: "Add issues…",
        section: "Release",
        scope: "release",
        when: (ctx) => isOpenRelease(ctx) && ctx.release?.addIssues !== undefined,
        run: ({ release }) => release.addIssues?.(),
    },
    {
        id: "release-ship",
        title: "Release…",
        section: "Release",
        keywords: ["ship", "publish"],
        scope: "release",
        when: isOpenRelease,
        run: ({ release }) => release.openDialog("ship"),
    },
    {
        id: "release-status",
        title: "Change status…",
        section: "Release",
        hotkey: "S",
        hotkeyWhen: ({ release }) => release?.isSubject === true,
        keywords: ["stage", "freeze", "staging"],
        scope: "release",
        when: isLiveRelease,
        run: ({ release }) => release.openDialog("status"),
    },
    {
        id: "release-reopen",
        title: "Reopen",
        section: "Release",
        keywords: ["stage"],
        scope: "release",
        when: (ctx) => isLiveRelease(ctx) && !isOpenRelease(ctx),
        run: ({ release }) => release.reopen(),
    },
    ...releaseDialogCommands,
    {
        id: "release-copy-link",
        title: "Copy link",
        section: "Release",
        keywords: ["url", "share"],
        scope: "release",
        startsGroup: true,
        run: ({ release, workspace }) =>
            void copyToClipboard(
                `${location.origin}/${workspace}/projects/${release.projectKey}/releases/${release.release_id}`,
                "release link",
            ),
    },
    {
        id: "release-restore",
        title: "Restore",
        section: "Release",
        keywords: ["undelete", "untrash"],
        scope: "release",
        when: ({ release }) => release?.isTrashed === true,
        run: ({ release }) => release.restore(),
    },
    {
        id: "release-cancel",
        title: "Cancel release",
        section: "Release",
        destructive: true,
        scope: "release",
        startsGroup: true,
        when: (ctx) => isOpenRelease(ctx) && ctx.release?.wasReleased === false,
        run: ({ release }) => release.cancel(),
    },
    {
        id: "release-delete",
        title: "Delete release",
        section: "Release",
        keywords: ["remove", "trash"],
        destructive: true,
        scope: "release",
        when: (ctx) => isLiveRelease(ctx) && ctx.release?.wasReleased === false,
        run: ({ release }) => release.remove(),
    },
]

const openInNewTab = (url: string | null) => {
    if (url) window.open(url, "_blank", "noopener,noreferrer")
}

const environmentCommands: readonly Command[] = [
    {
        id: "new-environment",
        title: "New environment",
        section: "General",
        keywords: ["create", "deploy", "preview", "staging"],
        scope: "environments",
        run: ({ environments }) => environments.create(),
    },
    {
        id: "environment-open",
        title: "Open environment",
        section: "Environment",
        keywords: ["deployments", "history"],
        scope: "environment",
        run: ({ environment }) => environment.open(),
    },
    {
        id: "environment-open-url",
        title: "Open URL",
        section: "Environment",
        keywords: ["address", "visit", "preview", "test"],
        scope: "environment",
        when: ({ environment }) => Boolean(environment?.url),
        run: ({ environment }) => openInNewTab(environment.url),
    },
    {
        id: "environment-open-pull-request",
        title: "Open pull request",
        section: "Environment",
        keywords: ["github", "pr"],
        scope: "environment",
        when: ({ environment }) => Boolean(environment?.pullRequestUrl),
        run: ({ environment }) => openInNewTab(environment.pullRequestUrl),
    },
    {
        id: "environment-view-log",
        title: "View log",
        section: "Environment",
        keywords: ["ci", "output", "error"],
        scope: "environment",
        when: ({ environment }) => Boolean(environment?.logUrl),
        run: ({ environment }) => openInNewTab(environment.logUrl),
    },
    {
        id: "environment-copy-link",
        title: "Copy environment link",
        section: "Environment",
        keywords: ["url", "share"],
        scope: "environment",
        run: ({ environment, workspace }) =>
            void copyToClipboard(
                `${location.origin}/${workspace}/projects/${environment.projectKey}/environments?environment=${environment.environment_id}`,
                "environment link",
            ),
    },
    {
        id: "environment-edit",
        title: "Edit…",
        section: "Environment",
        keywords: ["rename", "address"],
        scope: "environment",
        startsGroup: true,
        when: ({ environment }) => environment?.edit !== undefined,
        run: ({ environment }) => environment.edit?.(),
    },
    {
        id: "environment-delete",
        title: "Delete environment",
        section: "Environment",
        keywords: ["remove"],
        destructive: true,
        scope: "environment",
        startsGroup: true,
        when: ({ environment }) => environment?.remove !== undefined,
        run: ({ environment }) => environment.remove?.(),
    },
]

const goToEpic =
    (neighbor: "previousId" | "nextId") =>
    ({ navigate, workspace, epic }: CommandRun) => {
        const epic_id = epic[neighbor] as string
        if (epic.openNeighbor) return epic.openNeighbor(epic_id)
        return navigate({
            to: "/$workspace/projects/$key/epics/$epic_id",
            params: { workspace, key: epic.projectKey, epic_id },
        })
    }

const epicPickerRows: readonly (readonly [id: string, title: string, kind: EpicPickerKind])[] = [
    ["epic-lead", "Change lead…", "lead"],
    ["epic-start-date", "Set start date…", "start_date"],
    ["epic-target-date", "Set target date…", "target_date"],
    ["epic-hue", "Change color…", "hue"],
    ["epic-add-issues", "Add issues…", "issues"],
    ["epic-add-page", "Add page…", "pages"],
]

const epicPickerCommands: readonly Command[] = epicPickerRows.map(([id, title, kind]) => ({
    id,
    title,
    section: "Epic",
    scope: "epic",
    when: ({ epic }) => epic?.openPicker !== undefined,
    run: ({ epic }) => epic.openPicker?.(kind),
}))

const canEditLoop = ({ loop }: CommandRunContext) => loop?.canEdit === true

const loopPickerRows: readonly (readonly [id: string, title: string, kind: LoopPickerKind])[] = [
    ["loop-agent", "Change agent…", "agent"],
    ["loop-project", "Change project…", "project"],
    ["loop-owner", "Change owner…", "owner"],
    ["loop-repeat", "Change repeat…", "recurrence"],
]

const loopPickerCommands: readonly Command[] = loopPickerRows.map(([id, title, kind]) => ({
    id,
    title,
    section: "Loop",
    startsGroup: id === "loop-agent" ? true : undefined,
    scope: "loop",
    when: (ctx) =>
        canEditLoop(ctx) && ctx.loop?.openPicker !== undefined && (kind !== "owner" || ctx.loop.canChangeOwner),
    run: ({ loop }) => loop.openPicker?.(kind),
}))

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
    ({ navigate, workspace, issue }: CommandRun) => {
        const key = issue[neighbor] as string
        if (issue.openNeighbor) return issue.openNeighbor(key)
        return navigate({ to: "/$workspace/issue/$key", params: { workspace, key } })
    }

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
    ["issue-release", "Set release…", "release", undefined, ["version"]],
    ["issue-apps", "Change apps…", "apps"],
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
        id: "turn-on-agent-stop-email",
        title: "Turn on agent stop emails",
        section: "General",
        keywords: ["notifications", "mail", "profile"],
        scope: "global",
        when: ({ emailOnAgentStop }) => emailOnAgentStop?.isOn === false,
        run: ({ emailOnAgentStop }) => emailOnAgentStop.toggle(),
    },
    {
        id: "turn-off-agent-stop-email",
        title: "Turn off agent stop emails",
        section: "General",
        keywords: ["notifications", "mail", "profile"],
        scope: "global",
        when: ({ emailOnAgentStop }) => emailOnAgentStop?.isOn === true,
        run: ({ emailOnAgentStop }) => emailOnAgentStop.toggle(),
    },
    {
        id: "show-shortcuts",
        hiddenOnPhone: true,
        title: "Show keyboard shortcuts",
        section: "General",
        keywords: ["help", "keys", "hotkeys", "keyboard"],
        hotkey: "?",
        scope: "global",
        run: () => openOverlay("shortcuts"),
    },
    {
        id: "install-app",
        title: "Install as app",
        section: "General",
        keywords: ["pwa", "desktop", "home screen", "window"],
        scope: "global",
        when: ({ installApp }) => installApp !== undefined,
        run: ({ installApp }) => installApp(),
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
        id: "ask-assistant",
        title: "Ask assistant",
        section: "General",
        keywords: ["agent", "chat", "ai"],
        hotkey: "Mod+J",
        scope: "assistant",
        movesFocus: true,
        ignoresRepeat: true,
        run: ({ assistant }) => assistant.ask(),
    },
    {
        id: "assistant-chat-new",
        title: "New assistant chat",
        section: "General",
        keywords: ["agent", "start"],
        scope: "assistant",
        movesFocus: true,
        when: ({ assistant }) => assistant?.startNew !== undefined,
        run: ({ assistant }) => assistant.startNew?.(),
    },
    {
        id: "assistant-chat-open",
        title: "Open assistant chat in full",
        section: "General",
        keywords: ["agent", "expand", "session"],
        scope: "assistant",
        when: ({ assistant, sessionEdit }) => assistant?.openFull !== undefined && !sessionEdit,
        run: ({ assistant }) => assistant.openFull?.(),
    },
    {
        id: "work-pick",
        title: "Open a plan beside chat",
        section: "Session",
        scope: "workArea",
        movesFocus: true,
        run: ({ workArea }) => workArea.pick(),
    },
    {
        id: "work-open",
        title: "Show work area",
        section: "Session",
        scope: "workArea",
        when: ({ workArea }) => !!workArea?.open,
        run: ({ workArea }) => workArea.open?.(),
    },
    {
        id: "work-back",
        title: "Back to chat",
        section: "Session",
        scope: "workArea",
        when: ({ workArea }) => !!workArea?.back,
        run: ({ workArea }) => workArea.back?.(),
    },
    {
        id: "work-expand",
        title: "Toggle expanded work area",
        section: "Session",
        scope: "workArea",
        hiddenOnPhone: true,
        when: ({ workArea }) => !!workArea?.expand,
        run: ({ workArea }) => workArea.expand?.(),
    },
    {
        id: "work-close",
        title: "Close current tab",
        section: "Session",
        scope: "workArea",
        when: ({ workArea }) => !!workArea?.close,
        run: ({ workArea }) => workArea.close?.(),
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
        hotkeyWhen: ({ sessionList, loopsPage, plansPage, mockupsPage }) =>
            !sessionList && !loopsPage && !plansPage && !mockupsPage,
        scope: "global",
        when: (ctx) => !ctx.release?.isSubject || isOpenRelease(ctx),
        run: ({ epic, release, workArea }) =>
            openOverlay("createIssue", {
                projectId: workArea?.projectId,
                epic: epic?.isTrashed ? undefined : epic?.issuePreset,
                release: release?.issuePreset,
            }),
    },
    {
        id: "new-epic",
        title: "New epic",
        section: "General",
        keywords: ["create", "initiative"],
        scope: "epics",
        run: ({ epics }) => epics.create(),
    },
    {
        id: "new-release",
        title: "New release",
        section: "General",
        keywords: ["create", "version"],
        scope: "global",
        when: hasWorkspace,
        run: () => openOverlay("createRelease"),
    },
    {
        id: "new-app",
        title: "New app",
        section: "General",
        keywords: ["create"],
        scope: "global",
        when: hasWorkspace,
        run: () => openOverlay("createApp"),
    },
    {
        id: "rename-app",
        title: "Rename app",
        section: "App",
        scope: "app",
        movesFocus: true,
        run: ({ app }) => app.rename(),
    },
    {
        id: "set-app-version",
        title: "Set live version",
        section: "App",
        keywords: ["release", "deploy"],
        scope: "app",
        movesFocus: true,
        run: ({ app }) => app.setVersion(),
    },
    {
        id: "app-delivery-statuses",
        title: "Delivery statuses",
        section: "App",
        keywords: ["rollout", "pipeline", "ci"],
        scope: "app",
        run: ({ app }) => app.openDeliveryStatuses(),
    },
    {
        id: "new-agent",
        title: "New agent",
        section: "General",
        keywords: ["create", "bot", "runner"],
        scope: "agents",
        run: ({ agents }) => agents.create(),
    },
    {
        id: "toggle-sidebar",
        hiddenOnPhone: true,
        title: "Toggle sidebar",
        section: "General",
        keywords: ["collapse", "expand", "navigation"],
        scope: "shell",
        when: ({ shell }) => shell?.toggleSidebar !== undefined,
        run: ({ shell }) => shell.toggleSidebar?.(),
    },
    {
        id: "create-workspace",
        title: "Create workspace",
        section: "General",
        keywords: ["new"],
        scope: "shell",
        run: ({ navigate }) => navigate({ to: "/new" }),
    },
    {
        id: "new-label",
        title: "New label",
        section: "General",
        keywords: ["create", "tag"],
        scope: "labels",
        run: ({ labels }) => labels.create(),
    },
    {
        id: "write-overview",
        title: "Write a new page",
        section: "General",
        keywords: ["overview", "summary", "briefing"],
        scope: "overview",
        when: ({ overview }) => overview?.canWrite === true,
        run: ({ overview }) => overview.write(),
    },
    {
        id: "choose-overview-writer",
        title: "Choose who writes this page",
        section: "General",
        keywords: ["overview", "agent", "schedule", "instructions"],
        scope: "overview",
        when: ({ overview }) => overview?.canEdit === true,
        run: ({ overview }) => overview.chooseWriter(),
    },
    {
        id: "add-secret-provider",
        title: "Add secret provider",
        section: "General",
        scope: "global",
        when: canManageWorkspace,
        run: ({ navigate, workspace }) =>
            navigate({ to: "/$workspace/settings/secret-providers", params: { workspace }, search: { add: true } }),
    },
    {
        id: "add-secret",
        title: "Add project secret",
        section: "General",
        scope: "global",
        when: (ctx) => canManageWorkspace(ctx) && !!ctx.projectKey,
        run: ({ navigate, workspace, projectKey }) =>
            navigate({
                to: "/$workspace/settings/projects/$key/secrets",
                params: { workspace, key: projectKey },
                search: { add: true },
            }),
    },
    {
        id: "secret-edit",
        title: "Edit",
        section: "General",
        scope: "secretEntry",
        run: ({ secretEntry }) => secretEntry.edit(),
    },
    {
        id: "secret-check",
        title: "Check connection",
        section: "General",
        scope: "secretEntry",
        run: ({ secretEntry }) => secretEntry.check(),
    },
    {
        id: "secret-remove",
        title: "Delete",
        section: "General",
        scope: "secretEntry",
        destructive: true,
        run: ({ secretEntry }) => secretEntry.remove(),
    },
    {
        id: "secret-access-refresh",
        title: "Refresh access log",
        section: "General",
        keywords: ["reload", "secrets", "audit"],
        scope: "secretAccess",
        run: ({ secretAccess }) => secretAccess.refresh(),
    },
    {
        id: "new-planning-status",
        title: "New planning status",
        section: "General",
        keywords: ["create", "release"],
        scope: "releaseStatuses",
        run: ({ releaseStatuses }) => releaseStatuses.create("planning"),
    },
    {
        id: "new-stabilizing-status",
        title: "New stabilizing status",
        section: "General",
        keywords: ["create", "release", "freeze"],
        scope: "releaseStatuses",
        run: ({ releaseStatuses }) => releaseStatuses.create("stabilizing"),
    },
    ...(["pending", "active", "live", "failed"] as const).map(
        (category): Command => ({
            id: `new-${category}-status`,
            title: `New ${category} status`,
            section: "General",
            keywords: ["create", "delivery"],
            scope: "deliveryStatuses",
            run: ({ deliveryStatuses }) => deliveryStatuses.create(category),
        }),
    ),
    {
        id: "add-mcp-server",
        title: "Add MCP server",
        section: "General",
        keywords: ["create", "new", "integration", "tools"],
        hotkey: "M",
        scope: "mcpServers",
        run: ({ mcpServers }) => mcpServers.create(),
    },
    {
        id: "mcp-server-refresh",
        title: "Refresh",
        section: "MCP server",
        hotkey: "R",
        keywords: ["reload", "tools", "mcp"],
        scope: "mcpServer",
        run: ({ mcpServer }) => mcpServer.refresh(),
    },
    {
        id: "mcp-server-reconnect",
        title: "Reconnect",
        section: "MCP server",
        hotkey: "Shift+R",
        keywords: ["connect", "oauth", "headers", "sign in", "mcp"],
        scope: "mcpServer",
        when: ({ mcpServer }) => mcpServer?.canReconnect === true,
        run: ({ mcpServer }) => mcpServer.reconnect(),
    },
    {
        id: "mcp-server-change-client",
        title: "Change OAuth client",
        section: "MCP server",
        keywords: ["reconnect", "client id", "secret", "credentials", "mcp"],
        scope: "mcpServer",
        when: ({ mcpServer }) => mcpServer?.canChangeClient === true,
        run: ({ mcpServer }) => mcpServer.changeClient(),
    },
    {
        id: "mcp-server-choose-tools",
        title: "Choose tools",
        section: "MCP server",
        hotkey: "T",
        keywords: ["manual", "mcp"],
        scope: "mcpServer",
        when: ({ mcpServer }) => mcpServer?.allTools === true,
        run: ({ mcpServer }) => mcpServer.setAllTools(false),
    },
    {
        id: "mcp-server-expose-all-tools",
        title: "Expose all tools",
        section: "MCP server",
        hotkey: "Shift+T",
        keywords: ["automatic", "mcp"],
        scope: "mcpServer",
        when: ({ mcpServer }) => mcpServer?.allTools === false,
        run: ({ mcpServer }) => mcpServer.setAllTools(true),
    },
    {
        id: "mcp-server-remove",
        title: "Remove MCP server",
        section: "MCP server",
        hotkey: "Mod+Backspace",
        keywords: ["delete", "mcp"],
        scope: "mcpServer",
        destructive: true,
        startsGroup: true,
        movesFocus: true,
        run: ({ mcpServer }) => mcpServer.remove(),
    },
    {
        id: "new-webhook",
        title: "New webhook",
        section: "General",
        keywords: ["create", "add", "integration", "events"],
        scope: "global",
        when: canManageWorkspace,
        run: ({ navigate, workspace }) => navigate({ to: "/$workspace/settings/webhooks/new", params: { workspace } }),
    },
    {
        id: "webhook-edit",
        title: "Edit",
        section: "Webhook",
        hotkey: "E",
        keywords: ["rename", "address", "url", "webhook"],
        scope: "webhook",
        run: ({ webhook }) => webhook.edit(),
    },
    {
        id: "webhook-send-test",
        title: "Send test event",
        section: "Webhook",
        hotkey: "T",
        keywords: ["ping", "try", "webhook"],
        scope: "webhook",
        when: ({ webhook }) => webhook?.isEnabled === true,
        run: ({ webhook }) => webhook.sendTest(),
    },
    {
        id: "webhook-turn-on",
        title: "Turn on",
        section: "Webhook",
        keywords: ["enable", "resume", "webhook"],
        scope: "webhook",
        when: ({ webhook }) => webhook?.isEnabled === false,
        run: ({ webhook }) => webhook.setEnabled(true),
    },
    {
        id: "webhook-turn-off",
        title: "Turn off",
        section: "Webhook",
        keywords: ["disable", "pause", "webhook"],
        scope: "webhook",
        when: ({ webhook }) => webhook?.isEnabled === true,
        run: ({ webhook }) => webhook.setEnabled(false),
    },
    {
        id: "webhook-replace-secret",
        title: "Replace signing secret…",
        section: "Webhook",
        keywords: ["rotate", "key", "signature", "webhook"],
        scope: "webhook",
        run: ({ webhook }) => webhook.replaceSecret(),
    },
    {
        id: "webhook-remove",
        title: "Delete webhook",
        section: "Webhook",
        hotkey: "Mod+Backspace",
        keywords: ["remove", "webhook"],
        scope: "webhook",
        destructive: true,
        startsGroup: true,
        movesFocus: true,
        run: ({ webhook }) => webhook.remove(),
    },
    {
        id: "webhook-delivery-resend",
        title: "Send again",
        section: "Webhook",
        hotkey: "Shift+R",
        keywords: ["retry", "resend", "delivery", "webhook"],
        scope: "webhookDelivery",
        run: ({ webhookDelivery }) => webhookDelivery.resend(),
    },
    {
        id: "new-session",
        title: "New session",
        section: "General",
        keywords: ["create", "start", "agent"],
        hotkey: "C",
        hotkeyWhen: ({ sessionList }) => sessionList !== undefined,
        scope: "global",
        when: hasWorkspace,
        run: ({ navigate, workspace, projectKey }) =>
            navigate({ to: "/$workspace/sessions/new", params: { workspace }, search: { project: projectKey } }),
    },
    {
        id: "new-chat",
        title: "New chat",
        section: "General",
        keywords: ["create", "assistant", "agent", "ask"],
        scope: "global",
        when: hasWorkspace,
        run: ({ navigate, workspace }) => navigate({ to: "/$workspace/assistant", params: { workspace } }),
    },
    {
        id: "new-loop",
        title: "New loop",
        section: "General",
        keywords: ["create", "schedule", "recurring", "agent"],
        hotkey: "C",
        hotkeyWhen: ({ loopsPage }) => loopsPage !== undefined,
        scope: "loops",
        run: ({ loops }) => loops.create(),
    },
    {
        id: "loop-list-next",
        title: "Next loop",
        section: "List",
        hotkey: "J",
        scope: "loopList",
        run: ({ loopList }) => loopList.moveCursor(1),
    },
    {
        id: "loop-list-previous",
        title: "Previous loop",
        section: "List",
        hotkey: "K",
        scope: "loopList",
        run: ({ loopList }) => loopList.moveCursor(-1),
    },
    {
        id: "loop-open",
        title: "Open loop",
        section: "List",
        hotkey: "Enter",
        scope: "loopList",
        when: ({ loop }) => loop !== undefined,
        run: ({ loopList }) => loopList.open(),
    },
    {
        id: "loop-run",
        title: "Run now",
        section: "Loop",
        keywords: ["start"],
        hotkey: "R",
        scope: "loop",
        when: canEditLoop,
        run: ({ loop }) => loop.run(),
    },
    {
        id: "loop-duplicate",
        title: "Duplicate",
        section: "Loop",
        keywords: ["copy"],
        scope: "loop",
        when: canEditLoop,
        run: ({ loop }) => loop.duplicate(),
    },
    {
        id: "loop-turn-on",
        title: "Turn on",
        section: "Loop",
        keywords: ["enable", "resume"],
        hotkey: "Space",
        hotkeyWhen: ({ loopsPage }) => loopsPage !== undefined,
        ignoresRepeat: true,
        scope: "loop",
        when: (ctx) => canEditLoop(ctx) && ctx.loop?.isEnabled === false,
        run: ({ loop }) => loop.setEnabled(true),
    },
    {
        id: "loop-turn-off",
        title: "Turn off",
        section: "Loop",
        keywords: ["disable", "pause"],
        hotkey: "Space",
        hotkeyWhen: ({ loopsPage }) => loopsPage !== undefined,
        ignoresRepeat: true,
        scope: "loop",
        when: (ctx) => canEditLoop(ctx) && ctx.loop?.isEnabled === true,
        run: ({ loop }) => loop.setEnabled(false),
    },
    ...loopPickerCommands,
    {
        id: "loop-copy-link",
        title: "Copy loop link",
        section: "Loop",
        keywords: ["url", "share"],
        startsGroup: true,
        scope: "loop",
        run: ({ loop, workspace }) =>
            void copyToClipboard(`${location.origin}/${workspace}/loops/${loop.loop_id}`, "loop link"),
    },
    {
        id: "loop-delete",
        title: "Delete loop",
        section: "Loop",
        keywords: ["remove"],
        destructive: true,
        startsGroup: true,
        scope: "loop",
        when: canEditLoop,
        run: ({ loop }) => loop.remove(),
    },
    // A selected part of a screen takes its keys before the board does.
    ...planDesignCommands,
    ...planMockupCommands,
    ...planCommands,
    ...planBoardCommands,
    ...planFactsCommands,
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
        id: "session-release-queue",
        title: "Send waiting messages",
        section: "Session",
        keywords: ["resume", "continue", "queue"],
        scope: "session",
        when: ({ session }) => session?.canRelease === true,
        run: ({ session }) => session.release(),
    },
    {
        id: "session-answer",
        title: "Answer the question",
        section: "Session",
        keywords: ["reply", "choose", "option"],
        scope: "sessionQuestion",
        movesFocus: true,
        run: ({ sessionQuestion }) => sessionQuestion.answer(),
    },
    {
        id: "session-send-steer",
        title: "Send as steer",
        section: "Session",
        hotkey: "Mod+Shift+Enter",
        hotkeyWhen: ({ sessionSend }) => sessionSend?.mode === "queue",
        scope: "sessionSend",
        checked: ({ sessionSend }) => sessionSend?.mode === "steer",
        run: ({ sessionSend }) => sessionSend.send("steer"),
    },
    {
        id: "session-send-queue",
        title: "Send to queue",
        section: "Session",
        hotkey: "Mod+Shift+Enter",
        hotkeyWhen: ({ sessionSend }) => sessionSend?.mode === "steer",
        scope: "sessionSend",
        checked: ({ sessionSend }) => sessionSend?.mode === "queue",
        run: ({ sessionSend }) => sessionSend.send("queue"),
    },
    {
        id: "session-edit-cancel",
        title: "Cancel editing",
        section: "Session",
        scope: "sessionEdit",
        run: ({ sessionEdit }) => sessionEdit.cancel(),
    },
    {
        id: "waiting-message-steer",
        title: "Steer now",
        section: "Session",
        hotkey: "Mod+Enter",
        scope: "waitingMessage",
        when: ({ waitingMessage }) => waitingMessage?.canSteer === true,
        run: ({ waitingMessage }) => waitingMessage.steer(),
    },
    {
        id: "waiting-message-edit",
        title: "Edit message",
        section: "Session",
        hotkey: "Enter",
        movesFocus: true,
        scope: "waitingMessage",
        when: ({ waitingMessage }) => waitingMessage?.canEdit === true,
        run: ({ waitingMessage }) => waitingMessage.edit(),
    },
    {
        id: "waiting-message-move-up",
        title: "Move message up",
        section: "Session",
        hotkey: "Alt+ArrowUp",
        scope: "waitingMessage",
        when: ({ waitingMessage }) => waitingMessage?.isFirst === false,
        run: ({ waitingMessage }) => waitingMessage.move(-1),
    },
    {
        id: "waiting-message-move-down",
        title: "Move message down",
        section: "Session",
        hotkey: "Alt+ArrowDown",
        scope: "waitingMessage",
        when: ({ waitingMessage }) => waitingMessage?.isLast === false,
        run: ({ waitingMessage }) => waitingMessage.move(1),
    },
    {
        id: "waiting-message-remove",
        title: "Remove message",
        section: "Session",
        hotkey: "Mod+Backspace",
        destructive: true,
        startsGroup: true,
        scope: "waitingMessage",
        when: ({ waitingMessage }) => waitingMessage?.canRemove === true,
        run: ({ waitingMessage }) => waitingMessage.remove(),
    },
    {
        id: "list-next",
        hiddenOnPhone: true,
        title: "Next row",
        section: "List",
        hotkey: "J",
        scope: "issueList",
        run: ({ issueList }) => issueList.moveCursor(1),
    },
    {
        id: "list-previous",
        hiddenOnPhone: true,
        title: "Previous row",
        section: "List",
        hotkey: "K",
        scope: "issueList",
        run: ({ issueList }) => issueList.moveCursor(-1),
    },
    {
        id: "list-open",
        hiddenOnPhone: true,
        title: "Open issue",
        section: "List",
        hotkey: "Enter",
        scope: "issueList",
        run: ({ issueList }) => issueList.openFocused(),
    },
    {
        id: "list-peek",
        hiddenOnPhone: true,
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
        run: ({ issue, workspace }) => void copyToClipboard(issueUrl(workspace, issue.key), "issue link"),
    },
    {
        id: "issue-share-link",
        title: "Share link",
        section: "Issue",
        keywords: ["send"],
        scope: "issue",
        when: () => "share" in navigator,
        run: ({ issue, workspace }) =>
            // It rejects when the person closes the share sheet.
            void navigator
                .share({ title: `${issue.key} ${issue.title}`, url: issueUrl(workspace, issue.key) })
                .catch(() => undefined),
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
        movesFocus: true,
        keywords: ["acceptance", "criteria"],
        scope: "issue",
        when: (ctx) => isLiveIssue(ctx) && ctx.issue?.addCriterion !== undefined,
        run: ({ issue }) => issue.addCriterion?.(),
    },
    {
        id: "issue-run-again",
        title: "Run again",
        section: "Issue",
        keywords: ["retry", "restart", "session"],
        scope: "issue",
        when: (ctx) => isLiveIssue(ctx) && ctx.issue?.runAgain !== undefined,
        run: ({ issue }) => issue.runAgain?.(),
    },
    ...criterionMarkCommands,
    {
        id: "criterion-go-to-comment",
        title: "Go to comment",
        section: "Criterion",
        movesFocus: true,
        scope: "criterion",
        when: ({ criterion }) => criterion?.goToComment !== undefined,
        run: ({ criterion }) => criterion.goToComment?.(),
    },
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
        when: (context) => isLiveIssue(context) && context.issue?.remove !== undefined,
        run: ({ issue }) => issue.remove?.(),
    },
    {
        id: "issue-restore",
        title: "Restore",
        section: "Issue",
        keywords: ["undelete", "untrash"],
        scope: "issue",
        startsGroup: true,
        when: ({ issue }) => issue?.isDeleted === true && issue.restore !== undefined,
        run: ({ issue }) => issue.restore?.(),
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
    ...releaseCommands,
    ...environmentCommands,
    ...epicPickerCommands,
    {
        id: "epic-copy-link",
        title: "Copy epic link",
        section: "Epic",
        keywords: ["url", "share"],
        scope: "epic",
        when: isLiveEpic,
        run: ({ epic, workspace }) =>
            void copyToClipboard(
                `${location.origin}/${workspace}/projects/${epic.projectKey}/epics/${epic.epic_id}`,
                "epic link",
            ),
    },
    {
        id: "epic-previous",
        title: "Previous epic",
        section: "Epic",
        scope: "epic",
        startsGroup: true,
        when: ({ epic }) => epic?.previousId !== undefined,
        run: goToEpic("previousId"),
    },
    {
        id: "epic-next",
        title: "Next epic",
        section: "Epic",
        scope: "epic",
        when: ({ epic }) => epic?.nextId !== undefined,
        run: goToEpic("nextId"),
    },
    {
        id: "epic-delete",
        title: "Delete epic",
        section: "Epic",
        keywords: ["remove", "trash"],
        destructive: true,
        scope: "epic",
        startsGroup: true,
        when: isLiveEpic,
        run: ({ epic }) => epic.remove?.(),
    },
    {
        id: "label-delete",
        title: "Delete",
        section: "Label",
        keywords: ["remove", "trash"],
        destructive: true,
        scope: "label",
        when: ({ label }) => label?.isTrashed === false,
        run: ({ label }) => label.remove(),
    },
    {
        id: "label-restore",
        title: "Restore",
        section: "Label",
        keywords: ["undelete", "untrash"],
        scope: "label",
        when: ({ label }) => label?.isTrashed === true,
        run: ({ label }) => label.restore(),
    },
    {
        id: "epic-restore",
        title: "Restore",
        section: "Epic",
        keywords: ["undelete", "untrash"],
        scope: "epic",
        when: ({ epic }) => epic?.isTrashed === true,
        run: ({ epic }) => epic.restore?.(),
    },
    {
        id: "rename-page",
        title: "Rename",
        section: "Page",
        hotkey: "F2",
        scope: "page",
        movesFocus: true,
        when: (ctx) => isLivePage(ctx) && ctx.page?.rename !== undefined,
        run: ({ page }) => page.rename?.(),
    },
    {
        id: "new-subpage",
        title: "New subpage",
        section: "Page",
        keywords: ["child"],
        scope: "page",
        when: isLivePage,
        run: ({ page }) => page.newSubpage?.(),
    },
    {
        id: "duplicate-page",
        title: "Duplicate",
        section: "Page",
        keywords: ["copy"],
        scope: "page",
        when: isLivePage,
        run: ({ page }) => page.duplicate?.(),
    },
    {
        id: "page-move-to",
        title: "Move to…",
        section: "Page",
        keywords: ["parent", "relocate"],
        scope: "page",
        when: (ctx) => isLivePage(ctx) && ctx.page?.openPicker !== undefined,
        run: ({ page }) => page.openPicker?.("moveTo"),
    },
    {
        id: "copy-page-link",
        title: "Copy link",
        section: "Page",
        keywords: ["url", "share"],
        scope: "page",
        when: ({ page }) => page?.copyLink !== undefined,
        run: ({ page }) => page.copyLink?.(),
    },
    {
        id: "copy-page-text",
        title: "Copy my text",
        section: "Page",
        keywords: ["markdown", "sync", "save"],
        scope: "page",
        when: ({ page }) => page?.copyText !== undefined,
        run: ({ page }) => page.copyText?.(),
    },
    {
        id: "page-full-width",
        // A phone page is always full width.
        hiddenOnPhone: true,
        title: "Full width",
        section: "Page",
        keywords: ["wide", "layout"],
        scope: "page",
        checked: ({ page }) => page?.isFullWidth === true,
        when: (ctx) => isLivePage(ctx) && ctx.page?.toggleFullWidth !== undefined,
        run: ({ page }) => page.toggleFullWidth?.(),
    },
    {
        id: "page-favorite",
        title: "Favorite",
        section: "Page",
        keywords: ["star", "pin"],
        scope: "page",
        checked: ({ page }) => page?.isFavorite === true,
        when: (ctx) => isLivePage(ctx) && ctx.page?.toggleFavorite !== undefined,
        run: ({ page }) => page.toggleFavorite?.(),
    },
    {
        id: "page-restore",
        title: "Restore",
        section: "Page",
        keywords: ["undelete", "untrash"],
        scope: "page",
        when: ({ page }) => page?.isTrashed === true && page.restore !== undefined,
        run: ({ page }) => page.restore?.(),
    },
    {
        id: "page-delete-forever",
        title: "Delete forever…",
        section: "Page",
        destructive: true,
        scope: "page",
        when: ({ page }) => page?.isTrashed === true && page.deleteForever !== undefined,
        run: ({ page }) => page.deleteForever?.(),
    },
    {
        id: "page-move-up",
        title: "Move up",
        section: "Page",
        scope: "page",
        when: ({ page }) => page?.moveUp !== undefined,
        run: ({ page }) => page.moveUp?.(),
    },
    {
        id: "page-move-down",
        title: "Move down",
        section: "Page",
        scope: "page",
        when: ({ page }) => page?.moveDown !== undefined,
        run: ({ page }) => page.moveDown?.(),
    },
    {
        id: "page-trash",
        title: "Move to trash",
        section: "Page",
        keywords: ["delete"],
        destructive: true,
        scope: "page",
        startsGroup: true,
        when: isLivePage,
        run: ({ page }) => page.trash?.(),
    },
    {
        id: "connect-github",
        title: "Connect GitHub",
        section: "General",
        keywords: ["integration", "install", "git"],
        scope: "github",
        run: ({ github }) => github.connect(),
    },
    {
        id: "sign-in-with-github",
        title: "Sign in with GitHub",
        section: "General",
        keywords: ["integration", "installation", "git"],
        scope: "github",
        run: ({ github }) => github.signIn(),
    },
    {
        id: "disconnect-code-host",
        title: "Disconnect GitHub account",
        section: "General",
        keywords: ["integration", "remove", "git"],
        destructive: true,
        scope: "codeHost",
        run: ({ codeHost }) => codeHost.disconnect(),
    },
    {
        id: "new-project",
        title: "New project",
        section: "General",
        keywords: ["create"],
        scope: "projects",
        run: ({ projects }) => projects.create(),
    },
    {
        id: "toggle-close-on-merge",
        title: "Toggle close on PR merge",
        section: "General",
        keywords: ["github", "pull request", "done"],
        scope: "projectSettings",
        run: ({ projectSettings }) => projectSettings.toggleCloseOnMerge(),
    },
    {
        id: "toggle-require-passed-criteria",
        title: "Toggle require passed criteria",
        section: "General",
        keywords: ["acceptance", "review", "done", "agent"],
        scope: "projectSettings",
        run: ({ projectSettings }) => projectSettings.toggleRequirePassedCriteria(),
    },
    {
        id: "toggle-wake-on-ci-errors",
        title: "Toggle fix CI errors",
        section: "General",
        keywords: ["github", "pull request", "checks", "agent"],
        scope: "projectSettings",
        run: ({ projectSettings }) => projectSettings.toggleWakeOnCiErrors(),
    },
    {
        id: "toggle-wake-on-reviews",
        title: "Toggle act on reviews",
        section: "General",
        keywords: ["github", "pull request", "comments", "agent"],
        scope: "projectSettings",
        when: ({ projectSettings }) => projectSettings?.toggleWakeOnReviews !== undefined,
        run: ({ projectSettings }) => projectSettings.toggleWakeOnReviews?.(),
    },
    {
        id: "add-repository",
        title: "Add repository",
        section: "General",
        keywords: ["github", "git", "link"],
        scope: "projectSettings",
        when: ({ projectSettings }) => projectSettings?.addRepository !== undefined,
        run: ({ projectSettings }) => projectSettings.addRepository?.(),
    },
    {
        id: "remove-repository",
        title: "Remove repository",
        section: "General",
        keywords: ["github", "git", "unlink"],
        destructive: true,
        scope: "projectSettings",
        when: ({ projectSettings }) => projectSettings?.removeRepository !== undefined,
        run: ({ projectSettings }) => projectSettings.removeRepository?.(),
    },
]

export const subjectLabel = (ctx: CommandContext): string | undefined => {
    if (ctx.issue) return `${ctx.issue.key} ${ctx.issue.title}`
    return (
        ctx.epic?.issuePreset.title ??
        (ctx.release ?? ctx.environment ?? ctx.page ?? ctx.plan ?? ctx.session ?? ctx.loop ?? ctx.app)?.title
    )
}

export const commandIdsOf = (scope: CommandScope): string[] =>
    commands.filter((command) => command.scope === scope).map((command) => command.id)
