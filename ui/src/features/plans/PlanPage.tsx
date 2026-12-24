import { EditableText } from "@denrei/kit/components/app/editable-text"
import { CollapsibleLabel } from "@denrei/kit/components/app/responsive"
import { ErrorState, NotFoundState } from "@denrei/kit/components/app/route-states"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { SidePane, type SidePaneHandle } from "@denrei/kit/components/app/side-pane"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { toast } from "@denrei/kit/components/ui/toast"
import { Tooltip, TooltipContent, TooltipTrigger } from "@denrei/kit/components/ui/tooltip"
import { Link, useNavigate } from "@tanstack/react-router"
import { MessageSquare, Workflow } from "lucide-react"
import { useMemo, useRef, useState } from "react"
import { usePageCommandContext } from "@/commands"
import { useWorkspaceProjects } from "@/features/projects"
import { ShellHeader } from "@/layouts/PanelLayout"
import { DocumentTitle } from "@/lib/document-title"
import { CreatePlanDialog } from "./CreatePlanDialog"
import { PlanChat } from "./PlanChat"
import { PlanOutline, type PlanOutlineHandle } from "./PlanOutline"
import { PLAN_TITLE_MAX_LENGTH } from "./PlanRow"
import { PlanStatus } from "./PlanStatus"
import { createBlockerOf } from "./plan-order"
import { type NewPlanItem, type PlanItemChange, type PlanView, usePlan, usePlanActions } from "./plans-data"
import { type PlanCommands, planMenuActions, usePlanRemoval } from "./use-plan-commands"

export type PlanPageProps = { workspace: string; planId: string }

export function PlanPage({ workspace, planId }: PlanPageProps) {
    const { plan, isLoading, notFound, error, retry } = usePlan(workspace, planId)
    const home = <Link to="/$workspace/plans" params={{ workspace }} />
    const plansCrumb = { id: "plans", label: "Plans", render: home }

    if (plan && !notFound) return <PlanScreen key={plan.plan_id} workspace={workspace} plan={plan} />

    if (isLoading)
        return (
            <>
                <ShellHeader crumbs={[plansCrumb, { id: planId, label: <Skeleton className="h-4 w-40" /> }]} />
                <div role="status" aria-label="Loading plan" className="doc-column flex flex-col gap-3 pt-8">
                    <Skeleton className="h-6 w-1/2" />
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-2/3" />
                </div>
            </>
        )

    return (
        <>
            <ShellHeader crumbs={[plansCrumb, { id: planId, label: notFound ? "Plan not found" : "Plan" }]} />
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

type PlanScreenProps = { workspace: string; plan: PlanView }

function PlanScreen({ workspace, plan }: PlanScreenProps) {
    const { plan_id, title, project, session_id, is_created } = plan
    const navigate = useNavigate()
    const actions = usePlanActions(workspace)
    const removePlan = usePlanRemoval(actions)
    const { projects } = useWorkspaceProjects(workspace)
    const [isCreating, setCreating] = useState(false)
    const [isChatSheetOpen, setChatSheetOpen] = useState(false)
    const titleField = useRef<HTMLTextAreaElement>(null)
    const chat = useRef<SidePaneHandle>(null)
    const outline = useRef<PlanOutlineHandle>(null)
    const createBlocker = createBlockerOf(plan)

    const edits = useMemo(
        () => ({
            onAdd: (item: NewPlanItem) => void actions.addItem(plan_id, item),
            onChange: (itemId: string, change: PlanItemChange) => void actions.changeItem(plan_id, itemId, change),
            onRemove: async (itemId: string, itemTitle: string) => {
                if (!(await actions.removeItem(plan_id, itemId))) return
                toast.add({
                    title: `Deleted “${itemTitle}”`,
                    actionProps: { children: "Undo", onClick: () => void actions.restoreItem(plan_id, itemId) },
                })
            },
        }),
        [actions, plan_id],
    )

    const commands: PlanCommands = {
        plan_id,
        title,
        create: createBlocker ? undefined : () => setCreating(true),
        // The chat sheet covers the fields these two put focus in.
        addEpic: isChatSheetOpen ? undefined : () => outline.current?.focusNewEpic(),
        toggleChat: () => chat.current?.toggle(),
        rename: isChatSheetOpen
            ? undefined
            : () => {
                  titleField.current?.focus()
                  titleField.current?.select()
              },
        remove: () => {
            void navigate({ to: "/$workspace/plans", params: { workspace } })
            removePlan(plan)
        },
    }
    usePageCommandContext({ plan: commands })

    return (
        <>
            <DocumentTitle parts={[title, "Plans"]} />
            <ShellHeader
                crumbs={[
                    { id: "plans", label: "Plans", render: <Link to="/$workspace/plans" params={{ workspace }} /> },
                    { id: plan_id, label: title },
                ]}
                actions={
                    <>
                        <Button variant="ghost" onClick={() => chat.current?.toggle()} className="@4xl/panel:hidden">
                            <MessageSquare />
                            <CollapsibleLabel>Chat</CollapsibleLabel>
                        </Button>
                        <CreateButton blocker={createBlocker} onClick={() => setCreating(true)} />
                        <RowMenu
                            label="Plan actions"
                            className="size-8"
                            getActions={() => planMenuActions(workspace, commands)}
                        />
                    </>
                }
            />
            <h2 className="sr-only">{title}</h2>
            <SidePane
                ref={chat}
                label="Chat"
                icon={<MessageSquare />}
                storageKey="plan-chat"
                isSheetOpen={isChatSheetOpen}
                onSheetOpenChange={setChatSheetOpen}
                pane={
                    <PlanChat
                        workspace={workspace}
                        sessionId={session_id}
                        projectId={project?.project_id}
                        onStart={(input) => actions.startSession(plan_id, input)}
                    />
                }
            >
                <div className="doc-column flex items-baseline gap-3 pt-8">
                    <EditableText
                        ref={titleField}
                        aria-label="Plan title"
                        value={title}
                        maxLength={PLAN_TITLE_MAX_LENGTH}
                        onSave={(next) => void actions.rename(plan_id, next)}
                        className="-mx-1.5 px-1.5 text-doc-title"
                    />
                    {is_created && <PlanStatus isCreated />}
                </div>
                <PlanOutline ref={outline} workspace={workspace} plan={plan} {...edits} />
            </SidePane>
            <CreatePlanDialog
                open={isCreating}
                onOpenChange={setCreating}
                workspace={workspace}
                plan={plan}
                projects={projects}
                onCreate={(input) => actions.createIssues(plan_id, input)}
                onUndo={() => void actions.undoCreate(plan_id)}
            />
        </>
    )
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
