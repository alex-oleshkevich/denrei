import { HueDot } from "@denrei/kit/components/app/pills"
import { toast } from "@denrei/kit/components/ui/toast"
import { type ReactNode, useMemo } from "react"
import { useProjectEpics, useTrashedEpics } from "@/features/issues"
import type { ProjectData } from "@/features/projects"
import { type TrashItem, TrashList } from "@/features/trash"
import { type EpicsSearch, visibleEpics } from "./epics-search"

const reportFailure = (failure: unknown) =>
    toast.add({ title: failure instanceof Error ? failure.message : "Could not restore the epic", type: "error" })

export type TrashedEpicsProps = {
    workspace: string
    project: ProjectData
    search: EpicsSearch
    noMatch?: ReactNode
}

export function TrashedEpics({ workspace, project, search, noMatch }: TrashedEpicsProps) {
    const { data: epics, isLoading, error, refetch } = useTrashedEpics(workspace, project.project_id)
    const { restoreEpic } = useProjectEpics(workspace, project.project_id)

    const items = useMemo(
        () =>
            visibleEpics(epics ?? [], search).map(
                (epic): TrashItem => ({
                    id: epic.epic_id,
                    title: epic.title,
                    icon: <HueDot hue={epic.hue} />,
                    deleted_at: epic.deleted_at ?? epic.updated_at,
                    context: {
                        epic: {
                            epic_id: epic.epic_id,
                            projectKey: project.key,
                            issuePreset: {
                                epic_id: epic.epic_id,
                                project_id: epic.project_id,
                                title: epic.title,
                                hue: epic.hue,
                            },
                            isTrashed: true,
                            restore: () => void restoreEpic(epic.epic_id).catch(reportFailure),
                        },
                    },
                }),
            ),
        [epics, search, project.key, restoreEpic],
    )

    return (
        <TrashList
            label="Trashed epics"
            items={items}
            isLoading={isLoading}
            error={error?.message}
            onRetry={() => void refetch()}
            noMatch={epics && epics.length > 0 ? noMatch : undefined}
        />
    )
}
