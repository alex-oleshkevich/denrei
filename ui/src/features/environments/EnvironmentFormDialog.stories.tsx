import { fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import preview from "../../../.storybook/preview"
import { EnvironmentFormDialog } from "./EnvironmentFormDialog"
import { production } from "./environments-sample"

const meta = preview.meta({
    title: "Blocks/Environments/Environment form dialog",
    component: EnvironmentFormDialog,
    args: { onSubmit: fn(), onClose: fn() },
})

export const New = meta.story({})
export const Edit = meta.story({ args: { environment: production } })
export const NameAlreadyUsed = meta.story({
    args: {
        environment: { ...production, name: "Staging" },
        error: new ApiError(422, "The given data was invalid.", {
            name: "This project already has an environment with this name.",
        }),
    },
})
export const ServerError = meta.story({
    args: { environment: production, error: new Error("Cannot reach the server. Try again.") },
})
export const Saving = meta.story({ args: { environment: production, isPending: true } })
