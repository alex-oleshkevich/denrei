import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import { PickerList, PickerPopover } from "@denrei/kit/components/app/pickers"
import { TabPills } from "@denrei/kit/components/app/responsive"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { cn } from "@denrei/kit/lib/utils"
import { useBlocker } from "@tanstack/react-router"
import { ArrowLeft, Maximize2, Minimize2, PanelRightOpen, Plus, X } from "lucide-react"
import { lazy, type RefObject, Suspense, useRef, useState } from "react"
import { CommandButton, CommandsEnabled, type PlanTab, useIsCommandAvailable, usePageCommandContext } from "@/commands"
import { SelectionChips, usePlanDiscussion } from "@/features/plans/PlanChat"
import type { PlanPageProps } from "@/features/plans/PlanPage"
import type { PlanSelection } from "@/features/plans/plan-pane"
import { usePlans } from "@/features/plans/plans-data"
import {
    SessionConversation,
    type SessionConversationHandle,
    type SessionConversationProps,
} from "@/features/sessions/SessionConversation"
import { useAttachedPlan } from "@/features/sessions/sessions-data"
import { assistantDraft, chatKeyOf, useAssistantChat } from "@/lib/assistant-store"
import { UnsavedChanges, type UnsavedTabs } from "@/lib/use-unsaved-guard"

const PlanPage = lazy(() => import("@/features/plans/PlanPage").then(({ PlanPage }) => ({ default: PlanPage })))

type PlanTabViewProps = Pick<PlanPageProps, "workspace" | "planId" | "discussion">

function PlanTabView(props: PlanTabViewProps) {
    const [tab, setTab] = useState<PlanTab>("board")
    const [page, setPage] = useState<string>()
    return (
        <Suspense fallback={<Skeleton role="status" aria-label="Loading plan" className="m-4 h-10" />}>
            <PlanPage {...props} tab={tab} onTabChange={setTab} page={page} onPageChange={setPage} />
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
    const [visible, setVisible] = useState(false)
    const [tabs, setTabs] = useState<string[]>([])
    const [active, setActive] = useState<string>()
    const [selection, setSelection] = useState<readonly PlanSelection[]>([])
    const [keptPlan, setKeptPlan] = useState<string>()
    const [confirming, setConfirming] = useState(false)
    const [pending] = useState<UnsavedTabs>(() => new Map())
    const bar = useRef<HTMLDivElement>(null)
    const { plans, isLoading, error, retry } = usePlans(workspace, picking || tabs.length > 0)
    const chatHidden = visible && (mobile || expanded)

    const focusTab = () =>
        requestAnimationFrame(() => bar.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus())
    const open = (id: string) => {
        setPicking(false)
        setTabs((ids) => (ids.includes(id) ? ids : [...ids, id]))
        setActive(id)
        setVisible(true)
        focusTab()
    }

    const chatKey = chatKeyOf(workspace, session.project?.project_id)
    const docked = useAssistantChat(chatKey) === session.session_id
    const planId = useAttachedPlan(session, open)
    const { turnEnds, outsideChanges, round } = usePlanDiscussion(workspace, planId, session, ref, {
        visible: !chatHidden || active === planId,
    })
    const selected = planId && active === planId ? selection : []
    const mounted = keptPlan && keptPlan === planId && !tabs.includes(keptPlan) ? [...tabs, keptPlan] : tabs

    const back = () => {
        setVisible(false)
        setExpanded(false)
        requestAnimationFrame(() => ref.current?.focus())
    }

    const discussion = {
        sessionId: session.session_id,
        onSelect: setSelection,
        onAsk: (text: string) => {
            if (chatHidden) back()
            requestAnimationFrame(() => ref.current?.fill(text))
        },
        showEntry: (entryId: string) => {
            if (chatHidden) back()
            requestAnimationFrame(() => ref.current?.showEntry(entryId))
        },
    }

    const close = () => {
        if (active && active === planId) setKeptPlan(active)
        const remaining = tabs.filter((id) => id !== active)
        const next = remaining[tabs.indexOf(active ?? "")] ?? remaining.at(-1)
        setTabs(remaining)
        setActive(next)
        if (next) focusTab()
        else back()
    }

    const requestClose = () => {
        if (active && active !== planId && [...pending.values()].includes(active)) setConfirming(true)
        else close()
    }

    // Phone Back hides the work area before the departure guard runs.
    useBlocker({
        disabled: !mobile || !visible,
        enableBeforeUnload: false,
        shouldBlockFn: ({ action, current, next }) => {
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

    const target = active ?? planId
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
                            actions={{
                                ...actions,
                                onSend: (input) =>
                                    actions.onSend(
                                        selected.length
                                            ? { ...input, plan_item_ids: selected.map(({ item_id }) => item_id) }
                                            : input,
                                    ),
                            }}
                            turnEnds={turnEnds}
                            beforeDock={
                                <>
                                    {round}
                                    {selected.length > 0 && (
                                        <SelectionChips selection={selected} onSelect={setSelection} />
                                    )}
                                </>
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
                                aria-label="Open plans"
                                items={tabs.map((value) => ({
                                    value,
                                    label: plans.find((plan) => plan.plan_id === value)?.title ?? "Plan",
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
                    {mounted.map((id) => {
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
                                        <PlanTabView
                                            workspace={workspace}
                                            planId={id}
                                            discussion={id === planId ? discussion : undefined}
                                        />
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
