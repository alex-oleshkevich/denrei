import { toast } from "@denrei/kit/components/ui/toast"
import { useEffect, useMemo, useState } from "react"
import { closeOverlay, useOverlayRequest, usePageCommandContext } from "@/commands"
import { StatusIcon } from "@/features/issues"
import type { AddableStage, ReleaseStage, ReleaseStatusData } from "@/features/releases"
import { apiErrorMessage } from "@/lib/api"
import { type StatusCategoryData, StatusListEditor } from "./StatusListEditor"

const CATEGORIES: readonly (Omit<StatusCategoryData, "statuses"> & { stages: readonly ReleaseStage[] })[] = [
    { category: "planning", title: "Planning", note: "Scope is open", canAdd: true, stages: ["planning"] },
    { category: "stabilizing", title: "Stabilizing", note: "Scope is locked", canAdd: true, stages: ["stabilizing"] },
    {
        category: "done",
        title: "Done",
        note: "These can only be renamed",
        canAdd: false,
        stages: ["released", "canceled"],
    },
]

export type ReleaseStatusesSettingsProps = {
    statuses: readonly ReleaseStatusData[]
    onCreate: (category: AddableStage, name: string) => Promise<unknown>
    onRename: (status_id: string, name: string) => Promise<unknown>
    onMove: (status_id: string, position: number) => Promise<unknown>
    onDelete: (status_id: string, move_to?: string) => Promise<unknown>
}

export function ReleaseStatusesSettings({
    statuses,
    onCreate,
    onRename,
    onMove,
    onDelete,
}: ReleaseStatusesSettingsProps) {
    const [addingTo, setAddingTo] = useState<string>()
    usePageCommandContext({ releaseStatuses: { create: setAddingTo } })
    const { name: overlayName } = useOverlayRequest()
    useEffect(() => {
        if (overlayName !== "createPlanningStatus" && overlayName !== "createStabilizingStatus") return
        closeOverlay()
        setAddingTo(overlayName === "createPlanningStatus" ? "planning" : "stabilizing")
    }, [overlayName])

    const categories = useMemo(
        () =>
            CATEGORIES.map(({ stages, ...category }) => ({
                ...category,
                statuses: statuses
                    .filter((status) => stages.includes(status.stage))
                    .map((status) => ({
                        id: status.id,
                        name: status.name,
                        icon: <StatusIcon status={status} />,
                        isFixed: !category.canAdd,
                    })),
            })),
        [statuses],
    )

    return (
        <StatusListEditor
            title="Release statuses"
            itemsName="releases"
            categories={categories}
            addingTo={addingTo}
            onAddingToChange={setAddingTo}
            onAdd={(category, name) => onCreate(category as AddableStage, name)}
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
