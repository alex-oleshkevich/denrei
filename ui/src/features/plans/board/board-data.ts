import type { Hue } from "@denrei/kit/components/app/initial-mark"
import { toast } from "@denrei/kit/components/ui/toast"
import { useQueryClient } from "@tanstack/react-query"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import type { BoardShape } from "@/commands/plan-board-commands"
import type { StatusIconData } from "@/features/issues"
import { ApiError, api, apiErrorMessage } from "@/lib/api"
import { markOwnSync, useLiveFetch } from "@/lib/live"
import { workspaceQueryKey } from "@/lib/live/sync"
import type { Mockup } from "../design/design-types"
import { hideMockup, MOCKUPS_MODEL, mockupRequests, planScope } from "../design/mockups/mockup-cache"
import { planPath, planRequests, queueKey } from "../plans-data"
import { applySave } from "./board-merge"

/** From here on the answer is of a proxy, not of the server. */
const HTTP_BAD_GATEWAY = 502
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
    /** How the person knew the screen that they add or remove, so Undo and Redo leave one that changed since. */
    look?: string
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

export type BoardReply = BoardSaved | "unanswered" | undefined

/** Resolves to the items that the changes of the plan leave, or to nothing when one did not go through. */
export type PlanSaved = Promise<ReadonlySet<string> | undefined>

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
const mockupIdsOf = (items: readonly BoardItem[]) => items.flatMap(({ mockup_id }) => mockup_id ?? [])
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
        const mockupsKey = workspaceQueryKey(slug, MOCKUPS_MODEL, planScope(planId))
        const path = boardPath(slug, planId)
        const items = () => queryClient.getQueryData<BoardItem[]>(queryKey) ?? []
        const show = (shown: BoardItem[]) => queryClient.setQueryData(queryKey, shown)
        const reload = () => void queryClient.invalidateQueries({ queryKey, exact: true })

        /**
         * Shows the change at once. Puts it back and resolves to nothing when it, or the save it waits for, fails.
         * When no answer came, the server may have it or not, and the reload shows which.
         */
        const save = async (change: BoardSave, planSaved: PlanSaved): Promise<BoardReply> => {
            if (isEmptyChange(change)) {
                const left = await planSaved
                return left && { sync_id: 0, kept: [...left], removed: [] }
            }
            const before = items()
            const expected = applySave(before, change)
            const back = invertChange(before, { ...change, remove: idsOf(expected.removed) })
            void queryClient.cancelQueries({ queryKey, exact: true })
            show(expected.items)

            // The server moves the screens to the trash and back together with their places.
            const mockups = queryClient.getQueryData<Mockup[]>(mockupsKey) ?? []
            const gone = mockupIdsOf(expected.removed)
            const returning = mockupIdsOf(change.upsert).filter((id) => !mockups.some((row) => row.mockup_id === id))
            const requestsOf = (id: string) => `${slug}:${id}`
            const screensSaved = Promise.all(gone.map((id) => mockupRequests.settled(requestsOf(id))))
            for (const id of gone) hideMockup(queryClient, slug, id)

            const saving = planRequests.saveInOrder(queueKey(slug, planId), async () => {
                const left = await planSaved
                if (!left) return undefined
                await screensSaved
                const sent = { ...change, remove: change.remove.filter((id) => !left.has(id)) }
                const isClosing = document.visibilityState === "hidden"
                const keepalive = isClosing && JSON.stringify(sent).length < MAX_KEEPALIVE_LENGTH
                const reply = await api<BoardSaved>("PATCH", path, sent, getToken, { keepalive })
                markOwnSync(slug, reply.sync_id)
                return { ...reply, kept: [...reply.kept, ...left] }
            })
            // An edit of a screen that comes back waits until it is there.
            for (const id of [...gone, ...returning]) void mockupRequests.saveInOrder(requestsOf(id), () => saving)

            let saved: BoardSaved | undefined
            let isAnswered = true
            try {
                saved = await saving
            } catch (failure) {
                isAnswered = failure instanceof ApiError && failure.status < HTTP_BAD_GATEWAY
                toast.add({ title: apiErrorMessage(failure), type: "error" })
            }
            if (!saved) show(applyChange(items(), back))
            const removedIds = new Set(saved && mockupIdsOf(saved.removed))
            // Only the server knows what it made of this change and of the ones on their way.
            if (!saved || saved.kept.length + expected.kept.length > 0) reload()
            if (returning.length > 0 || gone.some((id) => !removedIds.has(id)))
                void queryClient.invalidateQueries({ queryKey: workspaceQueryKey(slug, MOCKUPS_MODEL) })
            return isAnswered ? saved : "unanswered"
        }

        return { items, save }
    }, [slug, planId, getToken, queryClient])
}
