import { toast } from "@denrei/kit/components/ui/toast"
import { useCallback, useEffect, useMemo, useState } from "react"
import { closeOverlay, useOverlayRequest, usePageCommandContext } from "@/commands"
import type { LabelChange, LabelInput, WorkspaceLabel } from "@/features/issues"
import { LabelsSection } from "./LabelsSection"
import { GroupDialog, LabelDialog, MergeDialog } from "./label-dialogs"

export type LabelsSettingsProps = {
    labels: readonly WorkspaceLabel[]
    groups: readonly string[]
    /** Active labels a label here may merge into: this scope's and, on a project page, the workspace's. */
    mergeTargets: readonly WorkspaceLabel[]
    onCreate: (input: LabelInput) => Promise<unknown>
    onUpdate: (label_id: string, change: LabelChange) => Promise<unknown>
    onMerge: (label_id: string, into_label_id: string) => Promise<unknown>
}

type OpenDialog =
    | { kind: "label"; label?: WorkspaceLabel; group_name?: string }
    | { kind: "merge"; label: WorkspaceLabel }
    | { kind: "group" }

export function LabelsSettings({ labels, groups, mergeTargets, onCreate, onUpdate, onMerge }: LabelsSettingsProps) {
    const [dialog, setDialog] = useState<OpenDialog>()
    const close = useCallback(() => setDialog(undefined), [])
    usePageCommandContext({ labels: { create: () => setDialog({ kind: "label" }) } })
    const { name: overlayName } = useOverlayRequest()
    useEffect(() => {
        if (overlayName !== "createLabel") return
        closeOverlay()
        setDialog({ kind: "label" })
    }, [overlayName])

    const sectionActions = useMemo(() => {
        const setArchivedAt = (label_id: string, archived_at: string | null) =>
            onUpdate(label_id, { archived_at }).catch((error) =>
                toast.add({ title: error instanceof Error ? error.message : "Something went wrong", type: "error" }),
            )
        return {
            onNew: () => setDialog({ kind: "label" }),
            onNewGroup: () => setDialog({ kind: "group" }),
            onEdit: (label: WorkspaceLabel) => setDialog({ kind: "label", label }),
            onMerge: (label: WorkspaceLabel) => setDialog({ kind: "merge", label }),
            onRename: (label_id: string, name: string) => onUpdate(label_id, { name }),
            onArchive: (label_id: string) => void setArchivedAt(label_id, new Date().toISOString()),
            onUnarchive: (label_id: string) => void setArchivedAt(label_id, null),
        }
    }, [onUpdate])

    let openDialog = null
    if (dialog?.kind === "label") {
        const { label, group_name } = dialog
        openDialog = (
            <LabelDialog
                label={label}
                group_name={group_name}
                groups={group_name ? [...groups, group_name] : groups}
                onSubmit={(input) => (label ? onUpdate(label.label_id, input) : onCreate(input))}
                onClose={close}
            />
        )
    }
    if (dialog?.kind === "merge") {
        const source = dialog.label
        openDialog = (
            <MergeDialog
                source={source}
                candidates={mergeTargets.filter((label) => label.label_id !== source.label_id)}
                onMerge={async (target) => {
                    await onMerge(source.label_id, target.label_id)
                    toast.add({ title: `Merged “${source.name}” into “${target.name}”` })
                }}
                onClose={close}
            />
        )
    }
    if (dialog?.kind === "group") {
        openDialog = (
            <GroupDialog
                groups={groups}
                onContinue={(group_name) => setDialog({ kind: "label", group_name })}
                onClose={close}
            />
        )
    }

    return (
        <>
            <LabelsSection labels={labels} {...sectionActions} />
            {openDialog}
        </>
    )
}
