import { EditableText } from "@denrei/kit/components/app/editable-text"
import { hueFor, InitialMark } from "@denrei/kit/components/app/initial-mark"
import { ListHeader, ListRow, RowTitleLink, TwoLineRow } from "@denrei/kit/components/app/list"
import { Person } from "@denrei/kit/components/app/people"
import { RowColumn } from "@denrei/kit/components/app/responsive"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { cn } from "@denrei/kit/lib/utils"
import { Link } from "@tanstack/react-router"
import { type ComponentProps, memo, useEffect, useRef } from "react"
import { withContextMenu } from "@/hoc/withContextMenu"
import { compactAgo } from "@/lib/dates"
import { PlanStatus } from "./PlanStatus"
import type { PlanSummary } from "./plans-data"
import { type PlanCommands, planMenuActions } from "./use-plan-commands"

const AVATAR_SIZE = 16
export const PLAN_TITLE_MAX_LENGTH = 255

const planColumn = { project: "w-40", status: "w-20", updated: "w-16", owner: "w-32", actions: "w-7" }

export const PlanColumnsHeader = memo(function PlanColumnsHeader() {
    return (
        <ListHeader>
            <span className="min-w-0 flex-1">Title</span>
            <RowColumn priority={2}>
                <span className={cn("shrink-0", planColumn.project)}>Project</span>
            </RowColumn>
            <span className={cn("shrink-0", planColumn.status)}>Status</span>
            <RowColumn priority={3}>
                <span className={cn("shrink-0", planColumn.owner)}>Owner</span>
            </RowColumn>
            <RowColumn priority={1}>
                <span className={cn("shrink-0 text-right", planColumn.updated)}>Updated</span>
            </RowColumn>
            <span className={cn("shrink-0", planColumn.actions)}>
                <span className="sr-only">Actions</span>
            </span>
        </ListHeader>
    )
})

export type PlanRowProps = Omit<ComponentProps<"div">, "children"> & {
    plan: PlanSummary
    workspace: string
    focused: boolean
    isRenaming: boolean
    onRename: (plan_id: string, title: string) => void
    onRenameEnd: () => void
    getCommands: (plan: PlanSummary) => PlanCommands
}

const PlanRowView = memo(function PlanRowView({
    plan,
    workspace,
    focused,
    isRenaming,
    onRename,
    onRenameEnd,
    getCommands,
    ...props
}: PlanRowProps) {
    const { plan_id, title, project, owner, is_created, updated_at } = plan
    const field = useRef<HTMLTextAreaElement>(null)
    const titleText = useRef<HTMLSpanElement>(null)
    const restoresFocus = useRef(false)
    const isMobile = useIsMobile()

    useEffect(() => {
        if (isRenaming) {
            field.current?.focus()
            field.current?.select()
        } else if (restoresFocus.current) titleText.current?.closest("a")?.focus()
        restoresFocus.current = false
    }, [isRenaming])

    const link = <Link to="/$workspace/plans/$plan_id" params={{ workspace, plan_id }} />
    const titleField = isRenaming && (
        <EditableText
            ref={field}
            aria-label="Plan title"
            value={title}
            maxLength={PLAN_TITLE_MAX_LENGTH}
            onSave={(next) => onRename(plan_id, next)}
            onBlur={onRenameEnd}
            onDone={() => {
                restoresFocus.current = true
            }}
            className="-mx-1.5 h-7 flex-1 whitespace-nowrap px-1.5 py-1 font-medium max-md:h-control max-md:py-2.5"
        />
    )
    const getActions = () => planMenuActions(workspace, getCommands(plan))

    if (isMobile && !isRenaming)
        return (
            <TwoLineRow
                focused={focused}
                {...props}
                title={<span ref={titleText}>{title}</span>}
                render={link}
                meta={
                    <span className="flex items-center gap-1">
                        <PlanStatus isCreated={is_created} />
                        <span className="truncate">
                            · {project?.name ?? "No project"} · {compactAgo(updated_at)}
                        </span>
                    </span>
                }
                trailing={<RowMenu getActions={getActions} label={`Actions for ${title}`} />}
            />
        )

    return (
        <ListRow focused={focused} {...props} className="max-md:h-14">
            {titleField || (
                <RowTitleLink link={link} className="flex-1 truncate">
                    <span ref={titleText} title={title}>
                        {title}
                    </span>
                </RowTitleLink>
            )}
            <RowColumn priority={2}>
                <span
                    className={cn("flex shrink-0 items-center gap-1.5 text-fg-secondary text-meta", planColumn.project)}
                >
                    {project ? (
                        <>
                            <InitialMark name={project.name} hue={project.hue} />
                            <span className="truncate">{project.name}</span>
                        </>
                    ) : (
                        <span className="text-fg-tertiary">No project</span>
                    )}
                </span>
            </RowColumn>
            <span className={cn("shrink-0", planColumn.status)}>
                <PlanStatus isCreated={is_created} />
            </span>
            <RowColumn priority={3}>
                <span
                    className={cn("flex shrink-0 items-center gap-1.5 text-fg-secondary text-meta", planColumn.owner)}
                >
                    <Person person={{ name: owner.name, hue: hueFor(owner.user_id) }} size={AVATAR_SIZE} />
                    <span className="truncate">{owner.name}</span>
                </span>
            </RowColumn>
            <RowColumn priority={1}>
                <span className={cn("tabular shrink-0 text-right text-fg-tertiary text-meta", planColumn.updated)}>
                    {compactAgo(updated_at)}
                </span>
            </RowColumn>
            <span className={cn("relative z-[1] flex shrink-0 justify-end", planColumn.actions)}>
                <RowMenu
                    className="opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 group-data-focused:opacity-100 aria-expanded:opacity-100 pointer-coarse:opacity-100"
                    getActions={getActions}
                    label={`Actions for ${title}`}
                />
            </span>
        </ListRow>
    )
})

export const PlanRow = withContextMenu(PlanRowView, ({ plan, workspace, getCommands }) =>
    planMenuActions(workspace, getCommands(plan)),
)
