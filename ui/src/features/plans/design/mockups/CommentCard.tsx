import { hueFor } from "@denrei/kit/components/app/initial-mark"
import { Person } from "@denrei/kit/components/app/people"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { Button } from "@denrei/kit/components/ui/button"
import { cn } from "@denrei/kit/lib/utils"
import { Check, RotateCcw, Unlink } from "lucide-react"
import { useState } from "react"
import { type CommandContext, commandActions, commandIdsOf, usePageCommandContext } from "@/commands"
import { ago } from "@/lib/dates"
import type { Mockup, MockupComment } from "../design-types"
import { CommentForm } from "./CommentForm"
import { isPartGone } from "./comment-places"
import type { MockupActions } from "./mockups-data"

const AVATAR_SIZE = 20
const COMMENT_COMMAND_IDS = commandIdsOf("mockupComment")

export type CommentActions = Pick<MockupActions, "addComment" | "changeComment" | "removeComment">

export type CommentCardProps = {
    mockup: Mockup
    comment: MockupComment
    actions: CommentActions
    /** ⌘K acts on it. */
    isActive: boolean
}

export function CommentCard({ mockup, comment, actions, isActive }: CommentCardProps) {
    const { mockup_id } = mockup
    const { comment_id, author, body, created_at, is_resolved } = comment
    const [isEditing, setEditing] = useState(false)
    const setResolved = (next: boolean) => void actions.changeComment(mockup_id, comment_id, { is_resolved: next })
    const mockupComment: CommandContext["mockupComment"] = {
        isResolved: is_resolved,
        setResolved,
        edit: () => setEditing(true),
        remove: () => void actions.removeComment(mockup_id, comment),
    }
    usePageCommandContext(isActive ? { mockupComment } : {})

    return (
        <div className="flex min-w-0 flex-col gap-2 text-ui">
            <div className="flex items-center gap-2">
                <Person person={{ name: author.name, hue: hueFor(author.user_id) }} size={AVATAR_SIZE} />
                <span className="min-w-0 truncate font-medium text-fg-primary">{author.name}</span>
                <span className="shrink-0 text-fg-tertiary text-meta">{ago(created_at)}</span>
                <RowMenu
                    label={`Actions for the comment by ${author.name}`}
                    className="ml-auto"
                    getActions={() => commandActions(COMMENT_COMMAND_IDS, { mockupComment })}
                />
            </div>
            {isEditing ? (
                <CommentForm
                    comment_id={comment_id}
                    initialBody={body}
                    saveLabel="Save"
                    onSave={(next) => actions.changeComment(mockup_id, comment_id, { body: next })}
                    onClose={() => setEditing(false)}
                />
            ) : (
                <>
                    <p
                        className={cn(
                            "wrap-anywhere whitespace-pre-wrap",
                            is_resolved ? "text-fg-tertiary" : "text-fg-secondary",
                        )}
                    >
                        {body}
                    </p>
                    {isPartGone(mockup, comment) && (
                        <p className="flex items-center gap-1.5 text-fg-tertiary text-meta">
                            <Unlink aria-hidden className="size-3.5 shrink-0" />
                            The part it was on is gone.
                        </p>
                    )}
                    <Button
                        variant="outline"
                        size="sm"
                        className="self-start"
                        onClick={() => setResolved(!is_resolved)}
                    >
                        {is_resolved ? <RotateCcw /> : <Check />}
                        {is_resolved ? "Reopen" : "Resolve"}
                    </Button>
                </>
            )}
        </div>
    )
}
