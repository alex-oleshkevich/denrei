import { createTransaction } from "@tanstack/react-db"
import { api, type TokenGetter } from "@/lib/api"
import { createWorkspaceCollection } from "."
import { createSaveQueue } from "./save-queue"

type OrderedRow = { name: string; category: string; sort_order: number }

type StatusListOptions<Row> = {
    slug: string
    model: string
    scope: string
    path: string
    getKey: (row: Row) => string
    accepts: (row: Partial<Row>) => boolean
    getToken: TokenGetter
}

export function createStatusList<Row extends OrderedRow>({
    path,
    getKey,
    getToken,
    ...options
}: StatusListOptions<Row>) {
    const statuses = createWorkspaceCollection<Row>({
        ...options,
        getKey,
        queryFn: () => api<Row[]>("GET", path, undefined, getToken),
    })
    const { saveInOrder } = createSaveQueue<unknown>()
    const refetch = () => statuses.utils.refetch()

    // Optimistic: the rows change at once and go back if the server refuses.
    const update = async (status_id: string, change: { name?: string; position?: number }, rows: readonly Row[]) => {
        const transaction = createTransaction({
            mutationFn: async () => {
                await saveInOrder(path, () => api("PATCH", `${path}/${status_id}`, change, getToken))
                await refetch()
            },
        })
        transaction.mutate(() => {
            for (const row of rows)
                statuses.update(getKey(row), (draft) => {
                    Object.assign(draft as Row, { name: row.name, sort_order: row.sort_order })
                })
        })
        await transaction.when("settled")
    }

    return {
        statuses,
        createStatus: async (category: Row["category"], name: string) =>
            statuses.utils.writeUpsert(await api<Row>("POST", path, { category, name }, getToken)),
        renameStatus: (status_id: string, name: string) => {
            const status = statuses.get(status_id)
            return update(status_id, { name }, status ? [{ ...status, name }] : [])
        },
        moveStatus: (status_id: string, position: number) => {
            const moved = statuses.get(status_id)
            if (!moved) return Promise.resolve()
            const rows = statuses.toArray
                .filter((status) => status.category === moved.category && getKey(status) !== status_id)
                .sort((a, b) => a.sort_order - b.sort_order)
            rows.splice(position, 0, moved)
            return update(
                status_id,
                { position },
                rows.map((status, index) => ({ ...status, sort_order: index + 1 })),
            )
        },
        deleteStatus: async (status_id: string, move_to?: string) => {
            await api<void>("DELETE", `${path}/${status_id}`, { move_to }, getToken)
            await refetch()
        },
    }
}
