import { cn } from "@denrei/kit/lib/utils"
import { useRef } from "react"
import type { Mockup } from "../design-types"
import { type CommentActions, CommentCard } from "./CommentCard"
import { useKeptFocus } from "./use-kept-focus"

export type CommentListProps = {
    mockup: Mockup
    actions: CommentActions
    activeId: string | undefined
    /** The comment under the pointer or with focus, to point at its pin. */
    onActiveChange: (comment_id: string | undefined) => void
}

/** Open comments first. */
export function CommentList({ mockup, actions, activeId, onActiveChange }: CommentListProps) {
    const list = useRef<HTMLUListElement>(null)
    useKeptFocus(list, "li")
    const sorted = [...mockup.comments].sort((a, b) => Number(a.is_resolved) - Number(b.is_resolved))

    return (
        <ul ref={list} tabIndex={-1} aria-label="Comments" className="flex flex-col gap-1 outline-none">
            {sorted.length === 0 && (
                <li className="px-2 py-1 text-fg-tertiary text-ui">Nobody has commented on this screen.</li>
            )}
            {sorted.map((comment) => {
                const { comment_id } = comment
                const activate = () => onActiveChange(comment_id)
                return (
                    <li
                        key={comment_id}
                        onMouseEnter={activate}
                        onFocus={activate}
                        className={cn("rounded-lg px-2 py-2", comment_id === activeId && "bg-band")}
                    >
                        <CommentCard
                            mockup={mockup}
                            comment={comment}
                            actions={actions}
                            isActive={comment_id === activeId}
                        />
                    </li>
                )
            })}
        </ul>
    )
}
