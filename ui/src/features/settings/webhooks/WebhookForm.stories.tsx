import { fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import { sampleProjects, sampleWebhooks } from "@/test/sample-data"
import preview from "../../../../.storybook/preview"
import { WebhookForm } from "./WebhookForm"

const refused = new ApiError(422, "Invalid", {
    name: "A webhook with this name exists.",
    url: "The address points to a private network.",
    events: "Choose at least one event.",
})

/** The form of the New webhook and Edit webhook pages. */
const meta = preview.meta({
    title: "Blocks/Settings/Webhook form",
    component: WebhookForm,
    parameters: { layout: "padded" },
    args: { projects: sampleProjects, onSubmit: fn(), onCancel: fn() },
})

export const New = meta.story({})

export const Edit = meta.story({ args: { webhook: sampleWebhooks[2] } })

export const Saving = meta.story({ args: { webhook: sampleWebhooks[2], isSubmitting: true } })

export const ServerErrors = meta.story({ args: { webhook: sampleWebhooks[2], error: refused } })
