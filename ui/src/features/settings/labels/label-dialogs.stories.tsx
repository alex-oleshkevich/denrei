import { fn } from "storybook/test"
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

export const NewLabel = meta.story({})

export const EditLabel = meta.story({
    args: { label: frontend },
})

/** A label started from New group has that group chosen. */
export const InNewGroup = meta.story({
    args: { group_name: "Platform", groups: ["Area", "Platform"] },
})

/** The server refuses a duplicate name with 422; the message shows under the name and the dialog stays open. */
export const DuplicateName = meta.story({
    args: {
        onSubmit: async () => {
            throw new ApiError(422, "The given data was invalid.", { name: duplicateName })
        },
    },
})

export const NetworkError = meta.story({
    args: {
        onSubmit: async () => {
            throw new TypeError("Failed to fetch")
        },
    },
})

export const Saving = meta.story({
    args: { label: frontend, onSubmit: () => new Promise(() => undefined) },
})

export const LabelDark = meta.story({ args: { label: frontend }, globals: { theme: "dark" } })

const renderMerge = () => (
    <MergeDialog source={bug} candidates={activeLabels.slice(1)} onMerge={onMerge} onClose={fn()} />
)

/** Keyboard only: Tab reaches the targets, arrows pick one, and Merge stays disabled until then. */
export const Merge = meta.story({
    render: renderMerge,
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
})

export const MergeNoTarget = meta.story({
    render: () => <MergeDialog source={bug} candidates={[]} onMerge={onMerge} onClose={fn()} />,
})

export const MergeDark = meta.story({ render: renderMerge, globals: { theme: "dark" } })

export const NewGroup = meta.story({
    render: () => <GroupDialog groups={["Area"]} onContinue={onContinue} onClose={fn()} />,
})
