import { useWorkspaceProjects } from "@/features/projects"
import { AddPartDialog } from "../design/editor/AddPartDialog"
import { MakeComponentDialog } from "../design/editor/MakeComponentDialog"
import { pieceOf, replaceWithOwn } from "../design/editor/part-changes"
import { ExistingMockupPicker } from "../design/mockups/ExistingMockupPicker"
import { useMockupActions } from "../design/mockups/mockups-data"
import { NewMockupDialog } from "../design/mockups/NewMockupDialog"
import { RenameMockupDialog } from "../design/mockups/RenameMockupDialog"
import type { PlanPaneProps } from "../plan-pane"
import { type BoardDialog, useBoard, useBoardUi } from "./board-ui"
import { componentsOf } from "./screen-context"

export type BoardDialogsProps = Pick<PlanPaneProps, "workspace" | "plan">

/** The dialogs that add a screen, a mockup or a component, or name a page. */
export function BoardDialogs(props: BoardDialogsProps) {
    const dialog = useBoardUi((ui) => ui.dialog)
    return dialog && <OpenDialog {...props} dialog={dialog} />
}

function OpenDialog({ workspace, plan, dialog }: BoardDialogsProps & { dialog: BoardDialog }) {
    const board = useBoard()
    const { ui, editor, screens } = board
    const actions = useMockupActions(workspace)
    const { projects } = useWorkspaceProjects(workspace)
    const components = componentsOf(board)
    const close = () => {
        ui.set({ dialog: undefined })
        editor.focus()
    }

    if (dialog.kind === "addPart")
        return (
            <AddPartDialog
                title={dialog.label}
                components={components}
                onAdd={(type) => {
                    editor.insert(dialog.mockup_id, pieceOf(type), dialog.spot)
                    close()
                }}
                onClose={close}
            />
        )
    if (dialog.kind === "makeComponent")
        return (
            <MakeComponentDialog
                piece={dialog.piece}
                components={components}
                onMake={async (name, parts) => {
                    const { mockup_id, part_id } = dialog
                    const component = await actions.create({
                        kind: "component",
                        plan_id: plan.plan_id,
                        project_id: plan.project?.project_id ?? null,
                        name,
                        device: editor.mockupOf(mockup_id)?.device ?? "phone",
                        content: { parts, html: null },
                    })
                    editor.change(mockup_id, replaceWithOwn(editor.partsOf(mockup_id), part_id, component.mockup_id))
                }}
                onClose={close}
            />
        )
    if (dialog.kind === "addMockup")
        return (
            <ExistingMockupPicker
                workspace={workspace}
                onPick={async (mockup_id) => {
                    close()
                    const copy = await actions.duplicate({ mockup_id }, plan.plan_id)
                    if (copy) screens.place(copy, dialog.at)
                }}
                onClose={close}
            />
        )
    if (dialog.kind === "renamePage")
        return (
            <RenameMockupDialog
                title="Rename board page"
                name={board.page().name}
                onRename={board.boardPages.rename}
                onClose={close}
            />
        )
    return (
        <NewMockupDialog
            projects={projects}
            plan={plan}
            onCreate={actions.create}
            onCreated={(screen) => screens.place(screen, dialog.at)}
            onClose={close}
        />
    )
}
