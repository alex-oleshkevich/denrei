import { fn } from "storybook/test"
import { sampleLabels } from "@/test/sample-data"
import preview from "../../../../.storybook/preview"
import { LabelsSettings } from "./LabelsSettings"

const workspaceLabels = sampleLabels.filter((label) => label.project_id === null)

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
        onDelete: fn(async () => undefined),
        onRestore: fn(async () => undefined),
        search: {},
        onSearchChange: fn(),
        trash: { labels: [], onRetry: fn() },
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
export const CreateWithKeyboard = meta.story({})

/** Escape closes a dialog without saving. */
export const EditAndCancel = meta.story({})

/** Keyboard only: Edit… from the row menu puts focus in the dialog's name field. */
export const EditFromMenuWithKeyboard = meta.story({})

/** Keyboard only: Merge… from the row menu puts focus in the merge dialog. */
export const MergeFromMenuWithKeyboard = meta.story({})

export const MergeFromMenu = meta.story({})

/** New group asks for a name, then opens New label with that group chosen. */
export const NewGroupThenLabel = meta.story({})

export const ArchiveAndUnarchive = meta.story({})

export const Dark = meta.story({ globals: { theme: "dark" } })
