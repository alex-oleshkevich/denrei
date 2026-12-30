import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { WebhookEventsField } from "./WebhookEventsField"
import { WEBHOOK_EVENT_GROUPS } from "./webhooks-data"

const issueEvents = WEBHOOK_EVENT_GROUPS[0]?.events.map(({ name }) => name) ?? []

/** Every event a webhook can send, ticked one by one or by group. */
const meta = preview.meta({
    title: "Blocks/Settings/Webhook events field",
    component: WebhookEventsField,
    parameters: { layout: "padded" },
    args: { value: [...issueEvents, "pull_request.merged", "comment.created"], onChange: fn() },
})

export const Default = meta.story({})

export const AllEvents = meta.story({ args: { value: ["*"] } })

export const Empty = meta.story({ args: { value: [] } })

export const ServerError = meta.story({ args: { value: [], error: "Choose at most 100 events." } })
