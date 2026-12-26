import { HttpResponse, http } from "msw"
import { Route } from "@/routes/$workspace/settings/webhooks_.$webhook_id.edit"
import { sampleUser, sampleWebhooks } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const WEBHOOKS_PATH = "/api/workspaces/acme/webhooks"
const dataWarehouse = sampleWebhooks[2]

const meta = preview.meta({
    title: "Pages/Settings/Edit webhook",
    parameters: screen,
    args: { webhookId: dataWarehouse.webhook_id },
    render: ({ webhookId }) => (
        <AppAt to={Route.to} params={{ workspace: "acme", webhook_id: webhookId }} user={sampleUser} />
    ),
    beforeEach({ msw }) {
        msw.use(
            http.get(WEBHOOKS_PATH, () => HttpResponse.json(sampleWebhooks)),
            http.patch(`${WEBHOOKS_PATH}/:webhook_id`, async ({ request }) =>
                HttpResponse.json({ ...dataWarehouse, ...((await request.json()) as object) }),
            ),
        )
    },
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(WEBHOOKS_PATH, () => new Promise(() => {})))
    },
})

export const NotFound = meta.story({ args: { webhookId: "01900000-0000-7000-8000-0000000007ff" } })
