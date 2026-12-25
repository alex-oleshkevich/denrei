import { ApiError } from "@denrei/kit/lib/api-error"
import { fn } from "storybook/test"
import { StatusIcon } from "@/features/issues"
import { releaseStatusData } from "@/features/releases"
import { sampleReleaseStatuses } from "@/test/sample-data"
import preview from "../../../../.storybook/preview"
import { DeleteStatusDialog, StatusNameDialog } from "./status-dialogs"

const refusal = (field: string, message: string) => new ApiError(422, message, { [field]: message })

const replacements = releaseStatusData(sampleReleaseStatuses)
    .filter(({ id }) => id === "code-freeze")
    .map((status) => ({ id: status.id, name: status.name, icon: <StatusIcon status={status} /> }))

const meta = preview.meta({
    title: "Blocks/Settings/Status dialogs",
    component: DeleteStatusDialog,
    args: {
        name: "Staging",
        itemsName: "releases",
        replacements,
        onDelete: fn(async () => undefined),
        onClose: fn(),
    },
})

export const Delete = meta.story({})

export const DeleteInUse = meta.story({
    args: {
        defaultFailure: refusal("move_to", "Releases use this status. Choose a status to move them to."),
    },
})

const nameDialog = (name?: string, defaultFailure?: unknown) => () => (
    <StatusNameDialog
        title="New Stabilizing status"
        submitLabel="Create status"
        name={name}
        takenNames={["Staging"]}
        defaultFailure={defaultFailure}
        onSubmit={fn(async () => undefined)}
        onClose={fn()}
    />
)

export const Add = meta.story({ render: nameDialog() })

export const NameTaken = meta.story({ render: nameDialog("staging") })

export const FailedSave = meta.story({
    render: nameDialog("Beta", refusal("name", "A project can have at most 30 release statuses.")),
})
