import { expect, fn, screen, waitFor } from "storybook/test"
import type { WorkspaceLabel } from "@/features/issues"
import { ApiError } from "@/lib/api"
import { sampleLabels } from "@/test/sample-data"
import preview from "../../../../.storybook/preview"
import { GroupDialog, LabelDialog, MergeDialog } from "./label-dialogs"

const activeLabels = sampleLabels.filter((label) => label.project_id === null && !label.archived_at)
const bug = activeLabels[0] as WorkspaceLabel
const frontend = activeLabels.find((label) => label.name === "Frontend") as WorkspaceLabel
const duplicateName = "A label with this name already exists here or in the workspace."
const mergeRefused = "Choose another active label from the workspace or the same project."

const onMerge = fn(async () => undefined)
const onContinue = fn()

/** Create or edit a label (name, color, group, description), merge it into another, and start a new group. */
const meta = preview.meta({
    title: "Blocks/Labels/Label dialogs",
    component: LabelDialog,
    parameters: { layout: "centered" },
    args: {
        groups: ["Area"],
        onSubmit: fn(async () => undefined),
        onClose: fn(),
    },
})

export const NewLabel = meta.story({
    play: async ({ args, userEvent }) => {
        await screen.findByRole("dialog", { name: "New label" })
        await waitFor(() => expect(screen.getByLabelText("Name")).toHaveFocus())
        await userEvent.keyboard("Docs")
        await userEvent.tab()
        await userEvent.keyboard("{ArrowRight}")
        await userEvent.click(await screen.findByRole("button", { name: /^Group:/ }))
        await userEvent.click(await screen.findByRole("option", { name: "Area" }))
        await userEvent.type(screen.getByLabelText("Description"), "Guides and references{Enter}")
        await waitFor(() =>
            expect(args.onSubmit).toHaveBeenCalledWith({
                name: "Docs",
                hue: "purple",
                group_name: "Area",
                description: "Guides and references",
            }),
        )
        await expect(args.onClose).toHaveBeenCalled()
    },
})

export const EditLabel = meta.story({
    args: { label: frontend },
    play: async ({ args, userEvent }) => {
        await screen.findByRole("dialog", { name: "Edit label" })
        await expect(screen.getByLabelText("Name")).toHaveValue("Frontend")
        await expect(await screen.findByRole("button", { name: "Group: Area" })).toBeInTheDocument()
        await userEvent.click(await screen.findByRole("button", { name: /^Group:/ }))
        await userEvent.click(await screen.findByRole("option", { name: "No group" }))
        await userEvent.click(screen.getByRole("button", { name: "Save" }))
        await waitFor(() => expect(args.onSubmit).toHaveBeenCalledWith(expect.objectContaining({ group_name: null })))
    },
})

/** A label started from New group has that group chosen. */
export const InNewGroup = meta.story({
    args: { group_name: "Platform", groups: ["Area", "Platform"] },
    play: async () => {
        await expect(await screen.findByRole("button", { name: "Group: Platform" })).toBeInTheDocument()
    },
})

/** The server refuses a duplicate name with 422; the message shows under the name and the dialog stays open. */
export const DuplicateName = meta.story({
    args: {
        onSubmit: async () => {
            throw new ApiError(422, "The given data was invalid.", { name: duplicateName })
        },
    },
    play: async ({ args, userEvent }) => {
        await userEvent.type(await screen.findByLabelText("Name"), "Bug{Enter}")
        await waitFor(() => expect(screen.getByText(duplicateName)).toBeVisible())
        await expect(screen.getByLabelText("Name")).toBeInvalid()
        await expect(args.onClose).not.toHaveBeenCalled()
    },
})

export const NetworkError = meta.story({
    args: {
        onSubmit: async () => {
            throw new TypeError("Failed to fetch")
        },
    },
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByLabelText("Name"), "Docs{Enter}")
        await waitFor(() => expect(screen.getByText("Could not reach the server. Try again.")).toBeVisible())
    },
})

export const Saving = meta.story({
    args: { label: frontend, onSubmit: () => new Promise(() => undefined) },
    play: async ({ userEvent }) => {
        await userEvent.click(await screen.findByRole("button", { name: "Save" }))
        await expect(await screen.findByRole("button", { name: "Saving…" })).toBeDisabled()
    },
})

export const LabelDark = meta.story({ args: { label: frontend }, globals: { theme: "dark" } })

const renderMerge = () => (
    <MergeDialog source={bug} candidates={activeLabels.slice(1)} onMerge={onMerge} onClose={fn()} />
)

/** Keyboard only: Tab reaches the targets, arrows pick one, and Merge stays disabled until then. */
export const Merge = meta.story({
    render: renderMerge,
    play: async ({ userEvent }) => {
        await screen.findByRole("dialog", { name: "Merge “Bug” into…" })
        await expect(screen.getByRole("button", { name: "Merge" })).toBeDisabled()
        await waitFor(() => expect(screen.getByRole("button", { name: "Close" })).toHaveFocus())
        await userEvent.tab()
        await expect(screen.getByRole("radio", { name: /Performance/ })).toHaveFocus()
        await userEvent.keyboard("{ArrowDown}")
        await expect(screen.getByRole("radio", { name: /Frontend/ })).toBeChecked()
        await expect(screen.getByRole("radio", { name: /Frontend/ }).querySelector("svg")).not.toBeNull()
        await userEvent.tab()
        await userEvent.tab()
        await expect(screen.getByRole("button", { name: "Merge" })).toHaveFocus()
        await userEvent.keyboard("{Enter}")
        await waitFor(() => expect(onMerge).toHaveBeenCalledWith(frontend))
    },
})

export const MergeError = meta.story({
    render: () => (
        <MergeDialog
            source={bug}
            candidates={activeLabels.slice(1)}
            onMerge={async () => {
                throw new ApiError(422, "The given data was invalid.", {
                    into_label_id: mergeRefused,
                })
            }}
            onClose={fn()}
        />
    ),
    play: async ({ userEvent }) => {
        await userEvent.click(await screen.findByRole("radio", { name: /Frontend/ }))
        await userEvent.click(screen.getByRole("button", { name: "Merge" }))
        await waitFor(() => expect(screen.getByText(mergeRefused)).toBeVisible())
    },
})

export const MergeNoTarget = meta.story({
    render: () => <MergeDialog source={bug} candidates={[]} onMerge={onMerge} onClose={fn()} />,
    play: async () => {
        await waitFor(() => expect(screen.getByText("There is no other active label to merge into.")).toBeVisible())
    },
})

export const MergeDark = meta.story({ render: renderMerge, globals: { theme: "dark" } })

export const NewGroup = meta.story({
    render: () => <GroupDialog groups={["Area"]} onContinue={onContinue} onClose={fn()} />,
    play: async ({ userEvent }) => {
        await screen.findByRole("dialog", { name: "New group" })
        await waitFor(() => expect(screen.getByLabelText("Name")).toHaveFocus())
        await userEvent.keyboard("area")
        await waitFor(() => expect(screen.getByText("A group with this name exists")).toBeVisible())
        await userEvent.clear(screen.getByLabelText("Name"))
        await userEvent.keyboard("{Enter}")
        await waitFor(() => expect(screen.getByText("Enter a name")).toBeVisible())
        await expect(onContinue).not.toHaveBeenCalled()
        await userEvent.keyboard("Platform{Enter}")
        await waitFor(() => expect(onContinue).toHaveBeenCalledWith("Platform"))
    },
})
