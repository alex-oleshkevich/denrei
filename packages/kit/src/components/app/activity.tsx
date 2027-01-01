import { SmilePlus } from "lucide-react"
import type { ReactNode } from "react"
import { cn } from "../../lib/utils"
import { Button } from "../ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../ui/dropdown-menu"
import { type AgentChange, useAgentMotion } from "./agent-change"
import { Person, type PersonData } from "./people"
import { Pill } from "./pills"
import { RowMenu } from "./row-menu"

export type Reaction = { emoji: string; names: string; mine: boolean }

export type FeedEventProps = {
    icon: ReactNode
    children: ReactNode
    time?: string
    /** Keeps the line on one row: children with the `truncate` class shrink, the rest and the time stay whole. */
    singleLine?: boolean
    /** Set while an agent's new event shows. */
    change?: AgentChange
}

export function FeedEvent({ icon, children, time, singleLine, change }: FeedEventProps) {
    const motion = useAgentMotion(undefined, change)
    return (
        <div
            className={cn(
                "relative flex min-h-prop items-center rounded-md pl-2.5 text-fg-tertiary text-ui",
                motion.className,
            )}
        >
            {motion.badge}
            <div className="flex min-w-0 items-start gap-2.5">
                <span className="grid h-lh w-4 shrink-0 place-items-center [&_svg]:size-3.5">{icon}</span>
                <span className={cn("min-w-0", singleLine ? "flex gap-1 whitespace-nowrap" : "wrap-anywhere")}>
                    {children}
                    {time && <> · {time}</>}
                </span>
            </div>
        </div>
    )
}

type CommentHeaderProps = {
    /** Undefined for a deleted author: the avatar is a neutral placeholder. */
    person?: PersonData
    name: string
    time: string
    timeTitle?: string
    actions?: ReactNode
}

function CommentHeader({ person, name, time, timeTitle, actions }: CommentHeaderProps) {
    return (
        <div className="flex items-start gap-2">
            <span aria-hidden className="pointer-events-none mt-0.5 flex">
                <Person person={person} size={20} />
            </span>
            <p className="min-w-0 flex-1 text-fg-tertiary text-ui wrap-anywhere">
                <span className="font-medium text-body text-fg-primary">{name}</span>{" "}
                <span title={timeTitle}>· {time}</span>
            </p>
            {actions}
        </div>
    )
}

export type ReactionBarProps = {
    reactions: readonly Reaction[]
    /** Undefined when the viewer may only read the reactions. */
    onToggle?: (emoji: string) => void
}

export function ReactionBar({ reactions, onToggle }: ReactionBarProps) {
    if (reactions.length === 0) return null

    return (
        <div className="mt-2.5 flex flex-wrap gap-controls-1.5 max-md:mb-1">
            {reactions.map((reaction) => (
                <button
                    key={reaction.emoji}
                    type="button"
                    aria-pressed={reaction.mine}
                    aria-label={`${reaction.emoji} ${reaction.names}`}
                    title={reaction.names}
                    disabled={!onToggle}
                    onClick={() => onToggle?.(reaction.emoji)}
                    className="press-shrink rounded-full outline-none focus-visible:ring-2 focus-visible:ring-focus aria-pressed:[&>span]:border-brand aria-pressed:[&>span]:bg-brand/10"
                >
                    <Pill
                        tone={reaction.mine ? "brand" : "neutral"}
                        className="max-md:h-control max-md:min-w-control max-md:justify-center"
                    >
                        {reaction.emoji}
                    </Pill>
                </button>
            ))}
        </div>
    )
}

export type CommentReplyProps = Omit<CommentHeaderProps, "actions"> & {
    /** Set while an agent's new or edited comment shows. */
    change?: AgentChange
    /** The text of the comment: a new one under `change` is an edit. */
    changeValue?: string
    id?: string
    isMarked?: boolean
    body: ReactNode
    /** Undefined when the viewer may not delete the reply. */
    onDelete?: () => void
}

export function CommentReply({ id, isMarked, body, onDelete, change, changeValue, ...header }: CommentReplyProps) {
    const motion = useAgentMotion(changeValue, change, "top-6")
    const actions = onDelete && (
        <div className="-my-1 opacity-0 group-focus-within/reply:opacity-100 group-hover/reply:opacity-100 has-data-popup-open:opacity-100 pointer-coarse:opacity-100">
            <RowMenu
                label="Reply actions"
                getActions={() => [{ id: "delete", label: "Delete reply", destructive: true, onSelect: onDelete }]}
            />
        </div>
    )

    return (
        <div id={id} tabIndex={-1} className="group/reply mt-6 scroll-mt-4 border-line-secondary border-t pt-4">
            <div
                data-marked={isMarked || undefined}
                className={cn(
                    "relative -m-2 rounded-card p-2 data-marked:outline-2 data-marked:outline-brand",
                    motion.className,
                )}
            >
                {motion.badge}
                <CommentHeader {...header} actions={actions} />
                <div className="mt-2 text-fg-primary wrap-anywhere">{body}</div>
            </div>
        </div>
    )
}

export type CommentCardProps = Omit<CommentHeaderProps, "actions"> & {
    /** Set while an agent's new or edited comment shows. */
    change?: AgentChange
    /** The text of the comment: a new one under `change` is an edit. */
    changeValue?: string
    id?: string
    isMarked?: boolean
    body: ReactNode
    reactions: readonly Reaction[]
    /** Adds the viewer's reaction, or removes it when it is already there. Undefined when read-only. */
    onReact?: (emoji: string) => void
    /** Undefined when the viewer may not delete the comment. */
    onDelete?: () => void
    choices: readonly string[]
    /** Replies and the reply composer, threaded inside the card. */
    children?: ReactNode
}

export function CommentCard({
    id,
    isMarked,
    body,
    reactions,
    onReact,
    onDelete,
    choices,
    children,
    change,
    changeValue,
    ...header
}: CommentCardProps) {
    const motion = useAgentMotion(changeValue, change, "top-4")
    const actions = (
        <div className="-my-1 flex items-center gap-controls-0.5 opacity-0 group-focus-within/comment:opacity-100 group-hover/comment:opacity-100 has-data-popup-open:opacity-100 pointer-coarse:opacity-100">
            {onReact && (
                <DropdownMenu orientation="horizontal">
                    <DropdownMenuTrigger
                        render={
                            <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label="Add reaction"
                                title="Add reaction"
                                className="size-control text-fg-tertiary hover:bg-band hover:text-fg-primary aria-expanded:bg-band aria-expanded:text-fg-primary"
                            />
                        }
                    >
                        <SmilePlus />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-auto min-w-0">
                        <div className="flex gap-0.5">
                            {choices.map((emoji) => (
                                <DropdownMenuItem
                                    key={emoji}
                                    aria-label={`React ${emoji}`}
                                    className="size-item justify-center px-0 text-body"
                                    onClick={() => onReact(emoji)}
                                >
                                    {emoji}
                                </DropdownMenuItem>
                            ))}
                        </div>
                    </DropdownMenuContent>
                </DropdownMenu>
            )}
            {onDelete && (
                <RowMenu
                    label="Comment actions"
                    getActions={() => [
                        { id: "delete", label: "Delete comment", destructive: true, onSelect: onDelete },
                    ]}
                />
            )}
        </div>
    )

    return (
        <div
            id={id}
            tabIndex={-1}
            data-marked={isMarked || undefined}
            className={cn(
                "group/comment relative my-3 flex scroll-mt-4 flex-col rounded-card border border-line-secondary bg-card p-card shadow-card data-marked:outline-2 data-marked:outline-brand data-marked:outline-offset-2",
                motion.className,
            )}
        >
            {motion.badge}
            <CommentHeader {...header} actions={actions} />
            <div className="mt-2 text-fg-primary wrap-anywhere">{body}</div>
            <ReactionBar reactions={reactions} onToggle={onReact} />
            {children}
        </div>
    )
}
