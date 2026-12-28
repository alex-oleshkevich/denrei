import { HttpResponse, http } from "msw"
import { Route } from "@/routes/$workspace/settings/webhooks_.new"
import { sampleUser, sampleWebhooks } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const WEBHOOKS_PATH = "/api/workspaces/acme/webhooks"

const meta = preview.meta({
    title: "Pages/Settings/New webhook",
    parameters: screen,
    render: () => <AppAt to={Route.to} params={{ workspace: "acme" }} user={sampleUser} />,
    beforeEach({ msw }) {
        msw.use(
            http.get(WEBHOOKS_PATH, () => HttpResponse.json(sampleWebhooks)),
            http.post(WEBHOOKS_PATH, () =>
                HttpResponse.json({
                    ...sampleWebhooks[0],
                    secret: "whsec_example_example_example_example_example_example",
                }),
            ),
        )
    },
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const AddressRefused = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.post(WEBHOOKS_PATH, () =>
                HttpResponse.json(
                    { message: "Invalid", errors: { url: ["The address points to a private network."] } },
                    { status: 422 },
                ),
            ),
        )
    },
})
