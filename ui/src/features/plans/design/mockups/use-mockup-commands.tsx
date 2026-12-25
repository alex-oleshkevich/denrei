import { toast } from "@denrei/kit/components/ui/toast"
import { useCallback, useState } from "react"
import { type CommandContext, commandActions, commandIdsOf } from "@/commands"
import type { PlanEdits } from "../../plan-pane"
import type { PlanIssue } from "../../plans-data"
import type { Mockup } from "../design-types"
import { ApproveDialog } from "./ApproveDialog"
import { criteriaWithout, matchesMockup } from "./approval"
import type { MockupSummary } from "./mockup-cache"
import { useMockupActions, useOpenMockup } from "./mockups-data"
import { RenameMockupDialog } from "./RenameMockupDialog"
import { VersionsDialog } from "./VersionsDialog"

export type MockupCommands = NonNullable<CommandContext["mockup"]>

const MOCKUP_COMMAND_IDS = commandIdsOf("mockup")

export const mockupMenuActions = (workspace: string, mockup: MockupCommands) =>
    commandActions(MOCKUP_COMMAND_IDS, { workspace, mockup })

export type MockupCommandsOptions = {
    /** The issues of the plan, for the criterion that names the mockup. Without them nothing can be approved here. */
    approval?: { issues: readonly PlanIssue[]; onChange: PlanEdits["onChange"] }
    /** Resolves to nothing when it did not go through. */
    rename?: (mockup_id: string, name: string) => Promise<unknown>
    /** Shows a copy or a variant that was just made. */
    onCreated?: (mockup: Mockup) => void
}

type OpenDialog = { kind: "rename" | "versions" | "approve"; mockup: Mockup | MockupSummary }

/** The commands of a mockup for its menu and ⌘K, and the dialogs that they open. */
export function useMockupCommands(workspace: string, { approval, rename, onCreated }: MockupCommandsOptions) {
    const openMockup = useOpenMockup(workspace)
    const actions = useMockupActions(workspace)
    const [dialog, setDialog] = useState<OpenDialog>()
    const close = () => setDialog(undefined)
    const issues = approval?.issues
    const onChange = approval?.onChange

    const commandsFor = useCallback(
        (mockup: Mockup | MockupSummary, more?: Partial<MockupCommands>): MockupCommands => {
            const { mockup_id, key, name, device, variant_of_id, approved_version } = mockup
            const common: MockupCommands = {
                mockup_id,
                key,
                name,
                device,
                isApproved: approved_version !== null,
                rename: () => setDialog({ kind: "rename", mockup }),
                saveVersion: () => void actions.saveVersion(mockup_id),
                showVersions: () => setDialog({ kind: "versions", mockup }),
                duplicate: () => void actions.duplicate(mockup).then((copy) => copy && onCreated?.(copy)),
                remove: () => void actions.remove(mockup),
            }
            if (mockup.kind === "component" || !key) return { ...common, ...more }

            const unapprove = async (draftIssues: readonly PlanIssue[], change: PlanEdits["onChange"]) => {
                if (!(await actions.unapprove(mockup_id))) return
                for (const issue of draftIssues)
                    if (issue.issue === null && matchesMockup(issue, key))
                        change(issue.plan_item_id, { criteria: criteriaWithout(issue, key) })
                toast.add({ title: `${key} is no longer approved` })
            }
            return {
                ...common,
                open: () => openMockup(mockup),
                setDevice: (next) => void actions.setDevice(mockup_id, next),
                addVariant: () => void actions.addVariant(mockup).then((variant) => variant && onCreated?.(variant)),
                chooseVariant: variant_of_id ? () => void actions.chooseVariant(mockup) : undefined,
                ...(issues &&
                    onChange && {
                        approve: () => setDialog({ kind: "approve", mockup }),
                        unapprove: () => void unapprove(issues, onChange),
                    }),
                ...more,
            }
        },
        [actions, openMockup, issues, onChange, onCreated],
    )

    const target = dialog?.mockup
    const dialogs = target && (
        <>
            {dialog.kind === "rename" && (
                <RenameMockupDialog
                    name={target.name}
                    onRename={(name) => (rename ?? actions.rename)(target.mockup_id, name)}
                    onClose={close}
                />
            )}
            {dialog.kind === "versions" && (
                <VersionsDialog
                    workspace={workspace}
                    mockup={target}
                    onSaveVersion={() => actions.saveVersion(target.mockup_id)}
                    onRestore={(number) => void actions.restoreVersion(target.mockup_id, number)}
                    onClose={close}
                />
            )}
            {dialog.kind === "approve" && (
                <ApproveDialog
                    mockup={target}
                    issues={issues ?? []}
                    onApprove={() => actions.approve(target.mockup_id)}
                    onChange={onChange}
                    onClose={close}
                />
            )}
        </>
    )

    return { commandsFor, dialogs, actions }
}
