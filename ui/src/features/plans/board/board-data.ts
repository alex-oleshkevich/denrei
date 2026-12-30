import type { Hue } from "@denrei/kit/components/app/initial-mark"
import { toast } from "@denrei/kit/components/ui/toast"
import { useQueryClient } from "@tanstack/react-query"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import type { BoardShape } from "@/commands/plan-board-commands"
import type { StatusIconData } from "@/features/issues"
import { api, apiErrorMessage } from "@/lib/api"
import { markOwnSync, useLiveFetch } from "@/lib/live"
import { workspaceQueryKey } from "@/lib/live/sync"
import { planPath, planRequests, queueKey } from "../plans-data"
import { applySave } from "./board-merge"

/** A browser sends no larger request while its page closes. */
const MAX_KEEPALIVE_LENGTH = 60_000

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

export type BoardSave = BoardChange & {
    /** The items as they were known before the change. For Undo, as the change that it takes back left them. */
    was: BoardItem[]
    is_undo: boolean
}

export type BoardSaved = {
    sync_id: number
    /** What was left because someone changed it. */
    kept: string[]
    /** Everything that went, also what this browser did not know of. */
    removed: BoardItem[]
}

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

const idsOf = (items: readonly BoardItem[]) => items.map(({ plan_item_id }) => plan_item_id)
const boardKeyOf = (slug: string, planId: string) => workspaceQueryKey(slug, "plan_items", `board/${planId}`)
const boardPath = (slug: string, planId: string) => `${planPath(slug, planId)}/board`

export function useBoardItems(slug: string, planId: string) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()
    const isOnCard = (target_id: string) =>
        queryClient
            .getQueryData<BoardItem[]>(boardKeyOf(slug, planId))
            ?.some(({ body }) => body.target?.target_id === target_id)
    const query = useLiveFetch(
        slug,
        ["plan_items", "mockups", "issues", "epics", "releases"],
        `board/${planId}`,
        () => api<BoardItem[]>("GET", boardPath(slug, planId), undefined, getToken),
        {
            ownSaves: () => planRequests.settled(queueKey(slug, planId)),
            ignores: (model, changes) => {
                if (model === "plan_items") return false
                // A screen that comes back from the trash has its place again.
                if (model === "mockups") return !changes.some(({ action }) => action === "I")
                return !changes.some(({ id }) => isOnCard(id))
            },
        },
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
        const show = (shown: BoardItem[]) => queryClient.setQueryData(queryKey, shown)
        const reload = () => void queryClient.invalidateQueries({ queryKey, exact: true })

        /** Shows the change at once. Puts it back and resolves to nothing when it, or the save it waits for, fails. */
        const save = async (change: BoardSave, planSaved: Promise<boolean>): Promise<BoardSaved | undefined> => {
            if (isEmptyChange(change)) return (await planSaved) ? { sync_id: 0, kept: [], removed: [] } : undefined
            const before = items()
            const expected = applySave(before, change)
            const back = invertChange(before, { ...change, remove: idsOf(expected.removed) })
            void queryClient.cancelQueries({ queryKey, exact: true })
            show(expected.items)

            let saved: BoardSaved | undefined
            try {
                saved = await planRequests.saveInOrder(queueKey(slug, planId), async () => {
                    if (!(await planSaved)) return undefined
                    const isClosing = document.visibilityState === "hidden"
                    const keepalive = isClosing && JSON.stringify(change).length < MAX_KEEPALIVE_LENGTH
                    const reply = await api<BoardSaved>("PATCH", path, change, getToken, { keepalive })
                    markOwnSync(slug, reply.sync_id)
                    return reply
                })
            } catch (failure) {
                toast.add({ title: apiErrorMessage(failure), type: "error" })
            }
            if (!saved) show(applyChange(items(), back))
            // Only the server knows what it made of this change and of the ones on their way.
            if (!saved || saved.kept.length + expected.kept.length > 0) reload()
            return saved
        }

        return { items, save }
    }, [slug, planId, getToken, queryClient])
}
