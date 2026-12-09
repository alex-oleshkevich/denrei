import { expect, fn, screen, waitFor } from "storybook/test"
import type { WorkspaceLabel } from "@/features/issues"
import { sampleLabels } from "@/test/sample-data"
import preview from "../../../../.storybook/preview"
import { LabelsSettings } from "./LabelsSettings"

const workspaceLabels = sampleLabels.filter((label) => label.project_id === null)
const bug = workspaceLabels[0] as WorkspaceLabel
const legacy = workspaceLabels.find((label) => label.archived_at) as WorkspaceLabel

/** The labels list with its dialogs: every action opens its dialog, and a saved dialog closes. */
const meta = preview.meta({
    title: "Blocks/Labels/Labels settings",
    component: LabelsSettings,
    parameters: { layout: "padded" },
    args: {
        labels: workspaceLabels,
        groups: ["Area"],
        mergeTargets: workspaceLabels.filter((label) => !label.archived_at),
        onCreate: fn(async () => undefined),
        onUpdate: fn(async () => undefined),
        onMerge: fn(async () => undefined),
    },
    decorators: [
        (Story) => (
            <div className="max-w-4xl">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story()

/** Keyboard only: New label opens the dialog, Enter creates, and focus goes back to New label. */
export const CreateWithKeyboard = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        const newLabel = canvas.getByRole("button", { name: "New label" })
        newLabel.focus()
        await userEvent.keyboard("{Enter}")
        await screen.findByRole("dialog", { name: "New label" })
        await waitFor(() => expect(screen.getByLabelText("Name")).toHaveFocus())
        await userEvent.keyboard("Docs{Enter}")
        await waitFor(() => expect(args.onCreate).toHaveBeenCalledWith(expect.objectContaining({ name: "Docs" })))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        await waitFor(() => expect(newLabel).toHaveFocus())
    },
})

/** Escape closes a dialog without saving. */
export const EditAndCancel = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        canvas.getByRole("button", { name: "Bug" }).focus()
        await userEvent.keyboard("{Enter}")
        const dialog = await screen.findByRole("dialog", { name: "Edit label" })
        await waitFor(() => expect(dialog).toBeVisible())
        await userEvent.keyboard("{Escape}")
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        await expect(args.onUpdate).not.toHaveBeenCalled()
    },
})

/** Keyboard only: Edit… from the row menu puts focus in the dialog's name field. */
export const EditFromMenuWithKeyboard = meta.story({
    play: async ({ canvas, userEvent }) => {
        canvas.getByRole("button", { name: "Actions for Bug" }).focus()
        await userEvent.keyboard("{Enter}")
        const edit = await screen.findByRole("menuitem", { name: "Edit…" })
        edit.focus()
        await userEvent.keyboard("{Enter}")
        await screen.findByRole("dialog", { name: "Edit label" })
        await waitFor(() => expect(screen.getByLabelText("Name")).toHaveFocus())
    },
})

/** Keyboard only: Merge… from the row menu puts focus in the merge dialog. */
export const MergeFromMenuWithKeyboard = meta.story({
    play: async ({ canvas, userEvent }) => {
        canvas.getByRole("button", { name: "Actions for Bug" }).focus()
        await userEvent.keyboard("{Enter}")
        const merge = await screen.findByRole("menuitem", { name: "Merge…" })
        merge.focus()
        await userEvent.keyboard("{Enter}")
        const dialog = await screen.findByRole("dialog", { name: "Merge “Bug” into…" })
        await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement))
    },
})

export const MergeFromMenu = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Actions for Bug" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Merge…" }))
        await screen.findByRole("dialog", { name: "Merge “Bug” into…" })
        await expect(screen.queryByRole("radio", { name: /Legacy/ })).toBeNull()
        await userEvent.click(screen.getByRole("radio", { name: /Performance/ }))
        await userEvent.click(screen.getByRole("button", { name: "Merge" }))
        await waitFor(() => expect(args.onMerge).toHaveBeenCalledWith(bug.label_id, expect.any(String)))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    },
})

/** New group asks for a name, then opens New label with that group chosen. */
export const NewGroupThenLabel = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "New group" }))
        await screen.findByRole("dialog", { name: "New group" })
        await waitFor(() => expect(screen.getByLabelText("Name")).toHaveFocus())
        await userEvent.keyboard("Platform{Enter}")
        await screen.findByRole("dialog", { name: "New label" })
        await expect(await screen.findByRole("button", { name: "Group: Platform" })).toBeInTheDocument()
        await waitFor(() => expect(screen.getByLabelText("Name")).toHaveFocus())
        await userEvent.keyboard("iOS{Enter}")
        await waitFor(() =>
            expect(args.onCreate).toHaveBeenCalledWith(
                expect.objectContaining({ name: "iOS", group_name: "Platform" }),
            ),
        )
    },
})

export const ArchiveAndUnarchive = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Actions for Bug" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Archive" }))
        await expect(args.onUpdate).toHaveBeenCalledWith(bug.label_id, { archived_at: expect.any(String) })
        await userEvent.click(canvas.getByRole("button", { name: "Archived" }))
        await userEvent.click(canvas.getByRole("button", { name: "Actions for Legacy" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Unarchive" }))
        await expect(args.onUpdate).toHaveBeenCalledWith(legacy.label_id, { archived_at: null })
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
