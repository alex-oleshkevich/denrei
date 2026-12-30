import { toast } from "@denrei/kit/components/ui/toast"
import { useMemo, useState } from "react"
import { usePageCommandContext } from "@/commands"
import { type StatusCategoryData, StatusListEditor } from "@/features/settings/statuses/StatusListEditor"
import { apiErrorMessage } from "@/lib/api"
import { type DeliveryCategory, type DeliveryStatus, DeliveryStatusIcon } from "./DeliveryStatusIcon"

const CATEGORIES: readonly { category: DeliveryCategory; title: string }[] = [
    { category: "pending", title: "Pending" },
    { category: "active", title: "Active" },
    { category: "live", title: "Live" },
    { category: "failed", title: "Failed" },
]

export type DeliveryStatusesSettingsProps = {
    statuses: readonly DeliveryStatus[]
    onCreate: (category: DeliveryCategory, name: string) => Promise<unknown>
    onRename: (delivery_status_id: string, name: string) => Promise<unknown>
    onMove: (delivery_status_id: string, position: number) => Promise<unknown>
    onDelete: (delivery_status_id: string, move_to?: string) => Promise<unknown>
}

export function DeliveryStatusesSettings({
    statuses,
    onCreate,
    onRename,
    onMove,
    onDelete,
}: DeliveryStatusesSettingsProps) {
    const [addingTo, setAddingTo] = useState<string>()
    usePageCommandContext({ deliveryStatuses: { create: setAddingTo } })

    const categories = useMemo(
        (): StatusCategoryData[] =>
            CATEGORIES.map((category) => ({
                ...category,
                canAdd: true,
                statuses: statuses
                    .filter((status) => status.category === category.category)
                    .map((status) => ({
                        id: status.delivery_status_id,
                        name: status.name,
                        icon: <DeliveryStatusIcon status={status} />,
                    })),
            })),
        [statuses],
    )

    return (
        <StatusListEditor
            itemsName="releases"
            categories={categories}
            addingTo={addingTo}
            onAddingToChange={setAddingTo}
            onAdd={(category, name) => onCreate(category as DeliveryCategory, name)}
            onRename={onRename}
            onMove={(status_id, position) =>
                void onMove(status_id, position).catch((error) =>
                    toast.add({ title: apiErrorMessage(error), type: "error" }),
                )
            }
            onDelete={onDelete}
        />
    )
}
