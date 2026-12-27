import type { Hue } from "@denrei/kit/components/app/initial-mark"
import { toast } from "@denrei/kit/components/ui/toast"
import { useQueryClient } from "@tanstack/react-query"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import type { BoardShape } from "@/commands/plan-board-commands"
import type { StatusIconData } from "@/features/issues"
import { api, apiErrorMessage } from "@/lib/api"
import { markOwnSync, useLiveFetch } from "@/lib/live"
import { createSaveQueue } from "@/lib/live/save-queue"
import { workspaceQueryKey } from "@/lib/live/sync"
import { planPath } from "../plans-data"

export type TextSize = "small" | "medium" | "large" | "title" | "display"
export type TextAlign = "left" | "center" | "right"
export type LineStyle = "straight" | "elbow" | "curved"
export type ArrowHeads = "none" | "end" | "both"
export type Point = { x: number; y: number }

/** `issue` and `screen` hold only a place. The plan has the issue, and `mockup_id` names the screen. `page` has none. */
export type BoardItemKind =
    | "sticky"
    | "shape"
    | "text"
    | "arrow"
    | "ink"
    | "image"
    | "frame"
    | "card"
    | "issue"
    | "screen"
    | "page"

/** A real issue, epic or release that a card shows. The server fills in how it is called today. */
export type CardTarget = {
    kind: "issue" | "epic" | "release"
    target_id: string
    title: string
    /** The key of an issue, and of the project of an epic or release. */
    key: string
    status?: StatusIconData
}

export type BoardBody = {
    text?: string
    hue?: Hue
    is_locked?: boolean
    shape?: BoardShape
    size?: TextSize
    is_bold?: boolean
    align?: TextAlign
    line?: LineStyle
    heads?: ArrowHeads
    /** The points of a drawing and the size it was drawn in, so it can be stretched. */
    points?: Point[]
    drawn?: { w: number; h: number }
    pen_width?: number
    target?: CardTarget
}

/** An arrow that is not tied to an item at one end starts at x, y or ends at x + w, y + h. */
export type BoardItem = {
    plan_item_id: string
    kind: BoardItemKind
    body: BoardBody
    x: number
    y: number
    w: number
    h: number
    z: number
    frame_id: string | null
    from_id: string | null
    to_id: string | null
    file_id: string | null
    mockup_id: string | null
    /** Nothing on the first page. */
    page_id: string | null
    /** Of a page among the pages. */
    sort_order: number | null
}

export type BoardChange = { upsert: BoardItem[]; remove: string[] }

export const NO_CHANGE: BoardChange = { upsert: [], remove: [] }

export const isEmptyChange = ({ upsert, remove }: BoardChange) => upsert.length === 0 && remove.length === 0

export function applyChange(items: readonly BoardItem[], { upsert, remove }: BoardChange): BoardItem[] {
    const changed = new Map(upsert.map((item) => [item.plan_item_id, item]))
    const known = new Set(items.map(({ plan_item_id }) => plan_item_id))
    const removed = new Set(remove)
    return [
        ...items
            .filter(({ plan_item_id }) => !removed.has(plan_item_id))
            .map((item) => changed.get(item.plan_item_id) ?? item),
        ...upsert.filter(({ plan_item_id }) => !known.has(plan_item_id)),
    ]
}

/** The change that takes `items` back to what they are now, after `change` is applied to them. */
export function invertChange(items: readonly BoardItem[], { upsert, remove }: BoardChange): BoardChange {
    const touched = new Set([...remove, ...upsert.map(({ plan_item_id }) => plan_item_id)])
    const before = items.filter(({ plan_item_id }) => touched.has(plan_item_id))
    const known = new Set(before.map(({ plan_item_id }) => plan_item_id))
    return {
        upsert: before,
        remove: upsert.map(({ plan_item_id }) => plan_item_id).filter((id) => !known.has(id)),
    }
}

const boardSaves = createSaveQueue<void>()
const boardKeyOf = (slug: string, planId: string) => workspaceQueryKey(slug, "plan_items", `board/${planId}`)
const boardPath = (slug: string, planId: string) => `${planPath(slug, planId)}/board`

export function useBoardItems(slug: string, planId: string) {
    const { getToken } = useAuthAdapter()
    const ownSaves = () => boardSaves.settled(boardPath(slug, planId))
    const query = useLiveFetch(
        slug,
        "plan_items",
        `board/${planId}`,
        () => api<BoardItem[]>("GET", boardPath(slug, planId), undefined, getToken),
        { ownSaves },
    )

    return {
        items: query.data,
        error: query.isError && !query.data ? "Could not load the board. Try again." : undefined,
        retry: () => void query.refetch(),
    }
}

export type SaveBoard = ReturnType<typeof useSaveBoard>

export function useSaveBoard(slug: string, planId: string) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()

    return useMemo(() => {
        const queryKey = boardKeyOf(slug, planId)
        const path = boardPath(slug, planId)
        const items = () => queryClient.getQueryData<BoardItem[]>(queryKey) ?? []
        const show = (change: BoardChange) => queryClient.setQueryData(queryKey, applyChange(items(), change))

        /** Shows the change at once and puts it back when it, or the save it waits for, fails. */
        const save = async (change: BoardChange, planSaved: Promise<boolean>) => {
            if (isEmptyChange(change)) return planSaved
            const back = invertChange(items(), change)
            void queryClient.cancelQueries({ queryKey, exact: true })
            show(change)

            let isPlanSaved = true
            try {
                await boardSaves.saveInOrder(path, async () => {
                    isPlanSaved = await planSaved
                    if (!isPlanSaved) return
                    const { sync_id } = await api<{ sync_id: number }>("PATCH", path, change, getToken)
                    markOwnSync(slug, sync_id)
                })
                if (isPlanSaved) return true
            } catch (failure) {
                toast.add({ title: apiErrorMessage(failure), type: "error" })
            }
            show(back)
            // A later change may be on its way, and only the server knows what it made of both.
            void queryClient.invalidateQueries({ queryKey, exact: true })
            return false
        }

        return { items, save }
    }, [slug, planId, getToken, queryClient])
}
