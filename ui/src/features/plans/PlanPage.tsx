import { CollapsibleLabel } from "@denrei/kit/components/app/responsive"
import { ErrorState, NotFoundState } from "@denrei/kit/components/app/route-states"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { SidePane, type SidePaneHandle, type SidePaneProps } from "@denrei/kit/components/app/side-pane"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { toast } from "@denrei/kit/components/ui/toast"
import { Tooltip, TooltipContent, TooltipTrigger } from "@denrei/kit/components/ui/tooltip"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { Link, useNavigate } from "@tanstack/react-router"
import { MessageSquare, Workflow } from "lucide-react"
import { type ComponentType, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { type PlanTab, usePageCommandContext } from "@/commands"
import { ProjectPicker, useWorkspaceProjects } from "@/features/projects"
import type { SessionConversationHandle } from "@/features/sessions"
import { DetailLoading } from "@/layouts/DetailLoading"
import { ShellHeader } from "@/layouts/PanelLayout"
import { DocumentTitle } from "@/lib/document-title"
import { CreatePlanDialog, type CreatePlanDialogProps } from "./CreatePlanDialog"
import { usePlanFacts } from "./facts/facts-data"
import { type OutlineField, OutlinePane } from "./OutlinePane"
import { PlanChat } from "./PlanChat"
import { PlanDock } from "./PlanDock"
import { PlanToolbar } from "./PlanToolbar"
import { createBlockerOf } from "./plan-order"
import type { PlanPaneProps, PlanSelection } from "./plan-pane"
import {
    type NewPlanItem,
    type PlanItemChange,
    type PlanReply,
    type PlanView,
    usePlan,
    usePlanActions,
} from "./plans-data"
import { PlanReferencesButton } from "./references/PlanReferencesButton"
import { type PlanCommands, planMenuActions, usePlanRemoval } from "./use-plan-commands"

export type PlanPageProps = {
    workspace: string
    planId: string
    tab: PlanTab
    onTabChange: (tab: PlanTab) => void
    /** The open page of the board. Nothing for the first. */
    page?: string
    onPageChange?: (page: string | undefined) => void
    /** Only the chat and the open tab, without the sidebar and the header. */
    isZen?: boolean
    onZenChange?: (isZen: boolean) => void
    /** The plan was started with a message, so its chat opens once. */
    opensChat?: boolean
    onChatOpened?: () => void
    discussion?: Pick<PlanPaneProps, "onSelect" | "onAsk"> & {
        sessionId: string
        showEntry: (entryId: string) => void
    }
}

export function PlanPage({ workspace, planId, isZen, ...view }: PlanPageProps) {
    const { plan, isLoading, notFound, error, retry } = usePlan(workspace, planId)
    const home = <Link to="/$workspace/plans" params={{ workspace }} />
    const plansCrumb = { id: "plans", label: "Plans", render: home }

    if (plan && !notFound)
        return <PlanScreen key={plan.plan_id} workspace={workspace} plan={plan} isZen={isZen} {...view} />

    if (isLoading)
        return isZen !== false ? (
            <PaneSkeleton />
        ) : (
            <DetailLoading label="Loading plan" parents={[plansCrumb]} phoneTitle="Plans" />
        )

    return (
        <>
            {isZen !== undefined && (
                <ShellHeader crumbs={[plansCrumb, { id: planId, label: notFound ? "Plan not found" : "Plan" }]} />
            )}
            {notFound ? (
                <NotFoundState line="Plan not found" home={home} homeLabel="Back to plans" homeIcon={<Workflow />} />
            ) : (
                <ErrorState
                    line={error}
                    onReload={retry}
                    home={home}
                    homeLabel="Back to plans"
                    homeIcon={<Workflow />}
                />
            )}
        </>
    )
}

const PANES: Record<Exclude<PlanTab, "outline">, ComponentType<PlanPaneProps>> = {
    board: lazy(() => import("./board/BoardPane")),
    facts: lazy(() => import("./facts/FactsPane")),
    scratchpad: lazy(() => import("./scratchpad/ScratchpadPane")),
}

function PaneSkeleton() {
    return (
        <div role="status" aria-label="Loading" className="flex flex-col gap-3 p-6">
            <Skeleton className="h-6 w-1/3" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
        </div>
    )
}

type PlanFrameProps = SidePaneProps & { embedded: boolean }

function PlanFrame({ embedded, ...props }: PlanFrameProps) {
    return embedded ? props.children : <SidePane {...props} />
}

type PlanScreenProps = Omit<PlanPageProps, "planId"> & { plan: PlanView }

function PlanScreen({
    workspace,
    plan,
    tab,
    onTabChange,
    page,
    onPageChange,
    isZen,
    onZenChange,
    opensChat,
    onChatOpened,
    discussion,
}: PlanScreenProps) {
    const { plan_id, title, project, session_id } = plan
    const embedded = isZen === undefined
    const navigate = useNavigate()
    const isMobile = useIsMobile()
    const actions = usePlanActions(workspace)
    const removePlan = usePlanRemoval(actions)
    const { projects } = useWorkspaceProjects(workspace)
    const [isCreating, setCreating] = useState(false)
    const [isPickingProject, setPickingProject] = useState(false)
    const [isChatSheetOpen, setChatSheetOpen] = useState(false)
    const [toolbar, setToolbar] = useState<HTMLElement | null>(null)
    const [selection, setSelection] = useState<readonly PlanSelection[]>([])
    const [reveal, setReveal] = useState<readonly string[]>()
    const [focusField, setFocusField] = useState<OutlineField>()
    const chat = useRef<SidePaneHandle>(null)
    const conversation = useRef<SessionConversationHandle>(null)
    const createBlocker = createBlockerOf(plan)
    const clearFocusField = useCallback(() => setFocusField(undefined), [])
    const clearReveal = useCallback(() => setReveal(undefined), [])

    useEffect(() => {
        if (!opensChat) return
        // The pane knows its place after the next draw.
        const frame = requestAnimationFrame(() => {
            chat.current?.open()
            onChatOpened?.()
        })
        return () => cancelAnimationFrame(frame)
    }, [opensChat, onChatOpened])

    const edits = useMemo(
        () => ({
            onAdd: (item: NewPlanItem) => void actions.addItem(plan_id, item),
            onChange: (itemId: string, change: PlanItemChange) => actions.changeItem(plan_id, itemId, change),
            onRemove: async (itemId: string, itemTitle: string) => {
                if ((await actions.removeItem(plan_id, itemId)) !== true) return
                toast.add({
                    title: `Removed “${itemTitle}” from the plan`,
                    actionProps: { children: "Undo", onClick: () => void actions.restoreItem(plan_id, itemId) },
                })
            },
        }),
        [actions, plan_id],
    )

    const toggleChat = () => chat.current?.toggle()

    const showMessage = (entry_id: string, sourceSessionId: string) => {
        // The pane holds the newest chat of the plan only, so an earlier one opens on its session page.
        if (sourceSessionId !== (discussion?.sessionId ?? session_id)) {
            void navigate({
                to: "/$workspace/sessions/$session_id",
                params: { workspace, session_id: sourceSessionId },
                search: { entry: entry_id },
            })
            return
        }
        if (discussion) return discussion.showEntry(entry_id)
        chat.current?.open()
        conversation.current?.showEntry(entry_id)
    }

    const changeTab = (next: PlanTab) => {
        if (discussion) discussion.onSelect([])
        else setSelection([])
        onTabChange(next)
    }

    const editOutline = (field: OutlineField) => {
        if (tab !== "outline") changeTab("outline")
        setFocusField(field)
    }

    const showReply = ({ board_item_ids, has_facts }: PlanReply) => {
        setChatSheetOpen(false)
        const next = board_item_ids.length > 0 ? "board" : has_facts ? "facts" : "outline"
        if (tab !== next) changeTab(next)
        setReveal(board_item_ids)
    }

    const commands: PlanCommands = {
        plan_id,
        title,
        create: createBlocker ? undefined : () => setCreating(true),
        // The chat sheet covers the fields these two put focus in.
        addEpic: isChatSheetOpen ? undefined : () => editOutline("epic"),
        rename: isChatSheetOpen ? undefined : () => editOutline("title"),
        pickProject: () => setPickingProject(true),
        toggleChat: embedded ? undefined : toggleChat,
        toggleZen: onZenChange && (() => onZenChange(!isZen)),
        tab,
        openTab: changeTab,
        remove: () => {
            if (!embedded) void navigate({ to: "/$workspace/plans", params: { workspace } })
            removePlan(plan)
        },
    }
    usePageCommandContext({ plan: commands })

    const Pane = PANES[tab === "outline" ? "board" : tab]

    return (
        <>
            {!embedded && <DocumentTitle parts={[title, "Plans"]} />}
            {!embedded && !isZen && (
                <ShellHeader
                    crumbs={[
                        { id: "plans", label: "Plans", render: <Link to="/$workspace/plans" params={{ workspace }} /> },
                        { id: plan_id, label: title },
                    ]}
                    // The outline starts with the title itself.
                    phoneTitle={tab === "outline" ? "Plans" : title}
                    actions={
                        <>
                            {!isMobile && (
                                <>
                                    <Button variant="ghost" onClick={toggleChat} className="@4xl/panel:hidden">
                                        <MessageSquare />
                                        <CollapsibleLabel>Chat</CollapsibleLabel>
                                    </Button>
                                    <CreateButton blocker={createBlocker} onClick={() => setCreating(true)} />
                                </>
                            )}
                            <RowMenu
                                label="Plan actions"
                                className="size-8"
                                getActions={() => planMenuActions(workspace, commands)}
                            />
                        </>
                    }
                />
            )}
            {isZen ? <h1 className="sr-only">{title}</h1> : <h2 className="sr-only">{title}</h2>}
            <PlanFrame
                embedded={embedded}
                ref={chat}
                label="Chat"
                icon={<MessageSquare />}
                storageKey="plan-chat"
                isSheetOpen={isChatSheetOpen}
                onSheetOpenChange={setChatSheetOpen}
                isBare={isZen}
                pane={
                    <PlanChat
                        ref={conversation}
                        workspace={workspace}
                        planId={plan_id}
                        tab={tab}
                        selection={selection}
                        onSelect={setSelection}
                        sessionId={session_id}
                        projectId={project?.project_id}
                        onStart={(input, carryTo) => actions.startSession(plan_id, input, carryTo)}
                        onOpen={() => chat.current?.open()}
                        onShow={isChatSheetOpen ? showReply : undefined}
                    />
                }
            >
                <PlanToolbar
                    tab={tab}
                    onTabChange={changeTab}
                    controlsRef={setToolbar}
                    references={<PlanReferencesButton workspace={workspace} planId={plan_id} />}
                    isZen={!!isZen}
                    onZenChange={onZenChange}
                    onToggleChat={toggleChat}
                />
                <div className="flex min-h-0 flex-1 flex-col overflow-auto">
                    {tab === "outline" ? (
                        <OutlinePane
                            workspace={workspace}
                            plan={plan}
                            {...edits}
                            onRename={(next) => void actions.rename(plan_id, next)}
                            focusField={focusField}
                            onFieldFocused={clearFocusField}
                        />
                    ) : (
                        <Suspense fallback={<PaneSkeleton />}>
                            <Pane
                                workspace={workspace}
                                plan={plan}
                                {...edits}
                                toolbar={toolbar}
                                page={page}
                                onPageChange={onPageChange}
                                reveal={reveal}
                                onRevealed={clearReveal}
                                onSelect={discussion?.onSelect ?? setSelection}
                                onAsk={
                                    session_id && !embedded
                                        ? (text) => {
                                              chat.current?.open()
                                              conversation.current?.fill(text)
                                          }
                                        : discussion?.onAsk
                                }
                                onShowMessage={embedded && !discussion ? undefined : showMessage}
                            />
                        </Suspense>
                    )}
                </div>
            </PlanFrame>
            {isMobile && !embedded && !isZen && (
                <PlanDock blocker={createBlocker} onOpenChat={toggleChat} onCreate={() => setCreating(true)} />
            )}
            <ProjectPicker
                projects={projects}
                value={project?.project_id ?? ""}
                open={isPickingProject}
                onOpenChange={setPickingProject}
                onChange={(projectId) => {
                    const picked = projects.find(({ project_id }) => project_id === projectId)
                    if (picked) void actions.setProject(plan_id, picked)
                }}
            />
            {isCreating && (
                <CreateDialog
                    onOpenChange={setCreating}
                    workspace={workspace}
                    plan={plan}
                    projects={projects}
                    onMoveToNow={(itemId) => void actions.changeItem(plan_id, itemId, { is_later: false })}
                    onCreate={(input) => actions.createIssues(plan_id, input)}
                    onUndo={(batch) => void actions.undoCreate(plan_id, batch)}
                />
            )}
        </>
    )
}

type CreateDialogProps = Omit<CreatePlanDialogProps, "open" | "facts">

/** The dialog with the facts, which load only while it is open. */
function CreateDialog(props: CreateDialogProps) {
    const { facts } = usePlanFacts(props.workspace, props.plan.plan_id)

    return <CreatePlanDialog {...props} open facts={facts ?? []} />
}

type CreateButtonProps = { blocker: string | undefined; onClick: () => void }

function CreateButton({ blocker, onClick }: CreateButtonProps) {
    const button = (
        <Button disabled={blocker !== undefined} aria-description={blocker} onClick={onClick}>
            Create
        </Button>
    )
    if (blocker === undefined) return button

    return (
        <Tooltip>
            <TooltipTrigger render={<span className="inline-flex" />}>{button}</TooltipTrigger>
            <TooltipContent>{blocker}</TooltipContent>
        </Tooltip>
    )
}
