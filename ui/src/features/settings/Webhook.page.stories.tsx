import { HttpResponse, http } from "msw"
import { Route } from "@/routes/$workspace/settings/webhooks.$webhook_id"
import {
    sampleDeliveryBody,
    sampleLongWebhook,
    sampleUser,
    sampleWebhookDeliveries,
    sampleWebhooks,
} from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const WEBHOOKS_PATH = "/api/workspaces/acme/webhooks"
const OLDER_CURSOR = "older"
const [deployBot, , dataWarehouse, oldChatRelay] = sampleWebhooks
const [[queued, retrying, , failed] = []] = sampleWebhookDeliveries[deployBot.webhook_id] ?? []

const pagesOf = (webhook_id: unknown) => sampleWebhookDeliveries[String(webhook_id)] ?? []

const meta = preview.meta({
    title: "Pages/Settings/Webhook",
    parameters: screen,
    args: { webhookId: deployBot.webhook_id, deliveryId: "" },
    render: ({ webhookId, deliveryId }) => (
        <AppAt
            to={Route.to}
            params={{ workspace: "acme", webhook_id: webhookId }}
            search={deliveryId ? { delivery: deliveryId } : undefined}
            user={sampleUser}
        />
    ),
    beforeEach({ msw }) {
        msw.use(
            http.get(WEBHOOKS_PATH, () => HttpResponse.json([...sampleWebhooks, sampleLongWebhook])),
            http.get(`${WEBHOOKS_PATH}/:webhook_id/deliveries`, ({ params, request }) => {
                const [first = [], older] = pagesOf(params.webhook_id)
                const isOlder = new URL(request.url).searchParams.get("cursor") === OLDER_CURSOR
                return HttpResponse.json({
                    items: isOlder ? older : first,
                    page: { next_cursor: !isOlder && older ? OLDER_CURSOR : null },
                })
            }),
            http.get(`${WEBHOOKS_PATH}/:webhook_id/deliveries/:delivery_id`, ({ params }) => {
                const found = pagesOf(params.webhook_id)
                    .flat()
                    .find((delivery) => delivery.delivery_id === params.delivery_id)
                if (!found) return HttpResponse.json({ message: "Not found" }, { status: 404 })
                const isPrepared = found.state !== "queued" || found.attempts > 0
                return HttpResponse.json({
                    ...found,
                    body: isPrepared ? sampleDeliveryBody(found.event, found.created_at) : null,
                })
            }),
        )
    },
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const MobileTurnedOff = meta.story({
    args: { webhookId: oldChatRelay.webhook_id },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const Failing = meta.story({ args: { webhookId: dataWarehouse.webhook_id } })

export const TurnedOff = meta.story({ args: { webhookId: oldChatRelay.webhook_id } })

export const NoDeliveries = meta.story({ args: { webhookId: sampleWebhooks[1].webhook_id } })

export const LongContent = meta.story({ args: { webhookId: sampleLongWebhook.webhook_id } })

export const Delivery = meta.story({ args: { deliveryId: retrying?.delivery_id ?? "" } })

export const QueuedDelivery = meta.story({ args: { deliveryId: queued?.delivery_id ?? "" } })

export const FailedDelivery = meta.story({ args: { deliveryId: failed?.delivery_id ?? "" } })

export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(WEBHOOKS_PATH, () => new Promise(() => {})))
    },
})

export const LoadError = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(WEBHOOKS_PATH, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
})

export const NotFound = meta.story({ args: { webhookId: "01900000-0000-7000-8000-0000000007ff" } })
