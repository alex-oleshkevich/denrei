import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { WebhookSecretDialog } from "./webhook-dialogs"

/** The signing secret, shown once after it is created or replaced. */
const meta = preview.meta({
    title: "Blocks/Settings/Webhook secret dialog",
    component: WebhookSecretDialog,
    parameters: { layout: "centered" },
    args: { secret: "whsec_example_example_example_example_example_example", onClose: fn() },
})

export const Default = meta.story({})
