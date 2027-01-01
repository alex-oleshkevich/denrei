import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import { PickerList, PickerPopover } from "@denrei/kit/components/app/pickers"
import { RemovableChips } from "@denrei/kit/components/app/removable-chips"
import { TabPills } from "@denrei/kit/components/app/responsive"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { cn } from "@denrei/kit/lib/utils"
import { useBlocker } from "@tanstack/react-router"
import { ArrowLeft, Maximize2, Minimize2, PanelRightOpen, Plus, Workflow, X } from "lucide-react"
import { Activity, lazy, type RefObject, Suspense, useCallback, useRef, useState } from "react"
import { CommandButton, CommandsEnabled, type PlanTab, useIsCommandAvailable, usePageCommandContext } from "@/commands"
import { usePlanDiscussion } from "@/features/plans/PlanChat"
import type { PlanPageProps } from "@/features/plans/PlanPage"
import type { PlanSelection } from "@/features/plans/plan-pane"
import { usePlans } from "@/features/plans/plans-data"
import {
    SessionConversation,
    type SessionConversationHandle,
    type SessionConversationProps,
} from "@/features/sessions/SessionConversation"
import { type TrackerView, useWorkAreaRequests } from "@/features/sessions/sessions-data"
import { assistantDraft, chatKeyOf, useAssistantChat } from "@/lib/assistant-store"
import { UnsavedChanges, type UnsavedTabs } from "@/lib/use-unsaved-guard"

const PlanPage = lazy(() => import("@/features/plans/PlanPage").then(({ PlanPage }) => ({ default: PlanPage })))
const TrackerTab = lazy(() => import("./TrackerTab"))

type WorkTab = { id: string; tracker?: TrackerView; title?: string }

function trackerId(view: TrackerView) {
    switch (view.kind) {
        case "unavailable":
            return view.kind
        case "issue":
            return `issue:${view.project_id}:${view.issue_id}`
        case "release":
            return `release:${view.project_id}:${view.release_id}`
        case "epic":
            return `epic:${view.project_id}:${view.epic_id}`
        case "issues":
        case "kanban":
            return `${view.kind}:${view.project_id}:${view.epic_id ?? ""}:${!!view.blocked}`
    }
}

type PlanTabViewProps = Pick<PlanPageProps, "workspace" | "planId"> & {
    discussion?: Omit<NonNullable<PlanPageProps["discussion"]>, "onSelect">
    onSelect: (planId: string, selection: readonly PlanSelection[]) => void
}

function PlanTabView({ planId, discussion, onSelect, workspace }: PlanTabViewProps) {
    const [tab, setTab] = useState<PlanTab>("board")
    const [page, setPage] = useState<string>()
    const select = useCallback((items: readonly PlanSelection[]) => onSelect(planId, items), [onSelect, planId])
    return (
        <Suspense fallback={<Skeleton role="status" aria-label="Loading plan" className="m-4 h-10" />}>
            <PlanPage
                workspace={workspace}
                planId={planId}
                discussion={discussion && { ...discussion, onSelect: select }}
                tab={tab}
                onTabChange={setTab}
                page={page}
                onPageChange={setPage}
            />
        </Suspense>
    )
}

export function WorkAreaActions() {
    const canOpen = useIsCommandAvailable("work-open")
    return (
        <>
            {canOpen && (
                <CommandButton commandId="work-open" variant="ghost" size="icon">
                    <PanelRightOpen />
                </CommandButton>
            )}
            <CommandButton commandId="work-pick" variant="ghost" size="icon">
                <Plus />
            </CommandButton>
        </>
    )
}

type WorkAreaProps = SessionConversationProps & { ref: RefObject<SessionConversationHandle | null> }

export function WorkArea({ workspace, session, ref, actions, newSession }: WorkAreaProps) {
    const mobile = useIsMobile()
    const [picking, setPicking] = useState(false)
    const [expanded, setExpanded] = useState(false)
    const [view, setView] = useState<"hidden" | "work" | "chat">("hidden")
    const [tabs, setTabs] = useState<WorkTab[]>([])
    const [active, setActive] = useState<string>()
    const [contexts, setContexts] = useState<Record<string, readonly PlanSelection[] | null>>({})
    const [keptPlan, setKeptPlan] = useState<string>()
    const [confirming, setConfirming] = useState(false)
    const [pending] = useState<UnsavedTabs>(() => new Map())
    const isDirty = useCallback((id: string) => [...pending.values()].includes(id), [pending])
    const bar = useRef<HTMLDivElement>(null)
    const { plans, isLoading, error, retry } = usePlans(workspace, picking || tabs.some((tab) => !tab.tracker))
    const titleOf = (id: string) => plans.find((plan) => plan.plan_id === id)?.title ?? "Plan"
    const visible = view === "work"
    const chatHidden = visible && (mobile || expanded)

    const focusTab = () =>
        requestAnimationFrame(() => bar.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus())
    const open = (target: string | TrackerView) => {
        const id = typeof target === "string" ? target : trackerId(target)
        const tracker = typeof target === "string" ? undefined : target
        setPicking(false)
        setTabs((current) => {
            if (!current.some((tab) => tab.id === id)) return [...current, { id, tracker }]
            return tracker ? current.map((tab) => (tab.id === id ? { ...tab, tracker } : tab)) : current
        })
        setActive(id)
        setView("work")
        focusTab()
    }

    const chatKey = chatKeyOf(workspace, session.project?.project_id)
    const docked = useAssistantChat(chatKey) === session.session_id
    const attachedPlan = useWorkAreaRequests(session, open)
    const activeTracker = tabs.find((tab) => tab.id === active)?.tracker
    const activePlan = view === "hidden" || activeTracker ? undefined : active
    const openIssue = useRef<((key: string) => void) | null>(null)
    const { turnEnds, outsideChanges, round } = usePlanDiscussion(workspace, activePlan, session, ref, {
        roundPlanId: attachedPlan,
        isDirty,
    })
    const mounted =
        keptPlan && keptPlan === attachedPlan && !tabs.some((tab) => tab.id === keptPlan)
            ? [...tabs, { id: keptPlan, tracker: undefined }]
            : tabs
    const rename = useCallback((id: string, title: string) => {
        setTabs((current) => current.map((tab) => (tab.id === id ? { ...tab, title } : tab)))
    }, [])
    const select = useCallback((id: string, items: readonly PlanSelection[] | null) => {
        setContexts((current) => {
            if (current[id] === null && !items?.length) return current
            return { ...current, [id]: items }
        })
    }, [])

    const subject = activePlan && contexts[activePlan] !== null ? activePlan : null
    const selected = subject ? (contexts[subject] ?? []) : []
    const context = subject && (
        <RemovableChips
            aria-label="The message is about"
            chips={[
                { id: "subject", label: titleOf(subject), icon: <Workflow /> },
                ...selected.map(({ item_id, label }) => ({ id: item_id, label })),
            ]}
            onRemove={(id) => select(subject, id === "subject" ? null : selected.filter((item) => item.item_id !== id))}
        />
    )

    const back = () => {
        // On a phone Back is the only way to type about the open tab.
        setView(mobile ? "chat" : "hidden")
        setExpanded(false)
        requestAnimationFrame(() => ref.current?.focus())
    }

    const discussion = {
        sessionId: session.session_id,
        onAsk: (text: string) => {
            if (mobile) back()
            else setExpanded(false)
            requestAnimationFrame(() => ref.current?.fill(text))
        },
        showEntry: (entryId: string) => {
            if (chatHidden) back()
            requestAnimationFrame(() => ref.current?.showEntry(entryId))
        },
    }

    const close = () => {
        if (active) {
            setContexts((current) => {
                const next = { ...current }
                delete next[active]
                return next
            })
        }
        if (active && active === attachedPlan) setKeptPlan(active)
        const remaining = tabs.filter((tab) => tab.id !== active)
        const next = remaining[tabs.findIndex((tab) => tab.id === active)] ?? remaining.at(-1)
        setTabs(remaining)
        setActive(next?.id)
        if (next) focusTab()
        else back()
    }

    const requestClose = () => {
        if (active && active !== attachedPlan && isDirty(active)) setConfirming(true)
        else close()
    }

    // Phone Back hides the work area before the departure guard runs.
    useBlocker({
        disabled: !visible || (!mobile && !activeTracker),
        enableBeforeUnload: false,
        shouldBlockFn: ({ action, current, next }) => {
            if (activeTracker && next.params.workspace === workspace && (action === "PUSH" || action === "REPLACE")) {
                if (next.routeId === "/$workspace/issue/$key") {
                    openIssue.current?.(next.params.key)
                    return true
                }
                if (next.routeId === "/$workspace/projects/$key/$section" && activeTracker.kind !== "unavailable") {
                    if (next.params.section === "issues") open({ kind: "issues", project_id: activeTracker.project_id })
                    else back()
                    return true
                }
                if (next.routeId === "/$workspace/projects/$key/releases/" || next.routeId === "/$workspace/") {
                    back()
                    return true
                }
            }
            if (!mobile) return false
            const parent =
                current.routeId === "/$workspace/sessions/$session_id"
                    ? "/$workspace/sessions/"
                    : "/$workspace/assistant/"
            if (action !== "BACK" && (next.routeId !== parent || next.params.workspace !== workspace)) return false
            back()
            return true
        },
    })

    const leaving = useBlocker({
        enableBeforeUnload: false,
        withResolver: true,
        shouldBlockFn: ({ current, next }) => pending.size > 0 && current.pathname !== next.pathname,
    })

    const target = active ?? attachedPlan
    usePageCommandContext({
        workArea: {
            pick: () => setPicking(true),
            open: !visible && target ? () => open(target) : undefined,
            back: visible ? back : undefined,
            expand: visible && !mobile ? () => setExpanded(!expanded) : undefined,
            close: visible ? requestClose : undefined,
        },
    })

    return (
        <>
            <PickerPopover title="Open a plan beside chat" align="end" open={picking} onOpenChange={setPicking}>
                {error ? (
                    <Button variant="ghost" onClick={retry}>
                        {error}
                    </Button>
                ) : (
                    <PickerList
                        options={plans.map((plan) => ({
                            value: plan.plan_id,
                            label: plan.title,
                            meta: plan.project?.key,
                        }))}
                        isSelected={(id) => id === active}
                        onSelect={open}
                        placeholder="Find a plan…"
                        emptyText={isLoading ? "Loading plans…" : "No plans found"}
                    />
                )}
            </PickerPopover>
            <div className="flex min-h-0 flex-1">
                <CommandsEnabled value={!chatHidden}>
                    <div data-keys-pass className={cn("flex min-w-0 flex-1 flex-col", chatHidden && "hidden")}>
                        {outsideChanges}
                        <SessionConversation
                            ref={ref}
                            workspace={workspace}
                            session={session}
                            draft={docked ? assistantDraft(chatKey) : undefined}
                            newSession={newSession}
                            actions={actions}
                            context={context}
                            about={{
                                plan_id: subject,
                                plan_item_ids: selected.length ? selected.map(({ item_id }) => item_id) : undefined,
                            }}
                            turnEnds={turnEnds}
                            beforeDock={
                                <Activity mode={activePlan === attachedPlan && !chatHidden ? "visible" : "hidden"}>
                                    {round}
                                </Activity>
                            }
                        />
                    </div>
                </CommandsEnabled>
                <section
                    aria-label="Work area"
                    className={cn(
                        "@container/panel flex min-w-0 flex-col",
                        !visible && "hidden",
                        chatHidden ? "flex-1" : "w-3/5 border-line-secondary border-l",
                    )}
                >
                    <div
                        ref={bar}
                        className="flex h-toolbar shrink-0 items-center gap-1 border-line-secondary border-b px-2 max-md:h-header"
                    >
                        <CommandButton commandId="work-back" size="icon-sm" variant="ghost">
                            <ArrowLeft />
                        </CommandButton>
                        {active && (
                            <TabPills
                                aria-label="Open tabs"
                                items={tabs.map(({ id, tracker, title }) => ({
                                    value: id,
                                    label: tracker ? (title ?? "Loading…") : titleOf(id),
                                }))}
                                className="min-w-0 flex-1 overflow-x-auto [&>button]:max-w-48 [&>button]:truncate"
                                value={active}
                                onChange={setActive}
                            />
                        )}
                        {!mobile && (
                            <CommandButton commandId="work-expand" size="icon-sm" variant="ghost">
                                {expanded ? <Minimize2 /> : <Maximize2 />}
                            </CommandButton>
                        )}
                        <CommandButton commandId="work-close" size="icon-sm" variant="ghost">
                            <X />
                        </CommandButton>
                    </div>
                    {mounted.map(({ id, tracker }) => {
                        const shown = visible && id === active
                        return (
                            <CommandsEnabled key={id} value={shown}>
                                <UnsavedChanges value={{ pending, tabId: id }}>
                                    <div
                                        className={cn(
                                            "@container/main flex min-h-0 flex-1 flex-col",
                                            !shown && "hidden",
                                        )}
                                    >
                                        {tracker ? (
                                            <Suspense fallback={<Skeleton role="status" aria-label="Loading view" />}>
                                                <TrackerTab
                                                    workspace={workspace}
                                                    tabId={id}
                                                    view={tracker}
                                                    open={open}
                                                    openIssue={openIssue}
                                                    rename={rename}
                                                />
                                            </Suspense>
                                        ) : (
                                            <PlanTabView
                                                workspace={workspace}
                                                planId={id}
                                                discussion={tabs.some((tab) => tab.id === id) ? discussion : undefined}
                                                onSelect={select}
                                            />
                                        )}
                                    </div>
                                </UnsavedChanges>
                            </CommandsEnabled>
                        )
                    })}
                </section>
                <ConfirmDialog
                    open={confirming}
                    onOpenChange={setConfirming}
                    title="Close this tab?"
                    description="Some changes have not reached the server. Closing this tab may discard them."
                    confirmLabel="Close tab"
                    onConfirm={close}
                />
                <ConfirmDialog
                    open={leaving.status === "blocked"}
                    onOpenChange={(open) => !open && leaving.reset?.()}
                    title="Leave this conversation?"
                    description="Some changes in the work area have not reached the server. Leaving may discard them."
                    confirmLabel="Leave"
                    onConfirm={() => leaving.proceed?.()}
                />
            </div>
        </>
    )
}
