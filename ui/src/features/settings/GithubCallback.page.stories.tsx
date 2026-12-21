import { HttpResponse, http, type JsonBodyType } from "msw"
import { Route } from "@/routes/github.callback"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const callbackResponse = (body: JsonBodyType, status = 200) =>
    http.post("/api/github/callback", () => HttpResponse.json(body, { status }))

const meta = preview.meta({
    title: "Pages/Settings/GitHub callback",
    parameters: screen,
    render: () => <AppAt to={Route.to} search={{ code: "sample", state: "sample" }} user={sampleUser} />,
})

export const Connecting = meta.story({
    beforeEach({ msw }) {
        msw.use(http.post("/api/github/callback", () => new Promise(() => {})))
    },
})

export const PickInstallation = meta.story({
    beforeEach({ msw }) {
        msw.use(
            callbackResponse({
                status: "pick",
                workspace_slug: "acme",
                installations: [
                    { installation_id: "101", account_name: "northstar-labs" },
                    { installation_id: "102", account_name: "jordan-lee" },
                ],
            }),
        )
    },
})

export const NoInstallation = meta.story({
    beforeEach({ msw }) {
        msw.use(callbackResponse({ status: "pick", workspace_slug: "acme", installations: [] }))
    },
})

export const RequestSent = meta.story({
    beforeEach({ msw }) {
        msw.use(
            callbackResponse({
                status: "requested",
                workspace_slug: "acme",
                message:
                    "GitHub sent your request to an organization owner. When they approve, click Sign in with GitHub.",
            }),
        )
    },
})

export const Expired = meta.story({
    beforeEach({ msw }) {
        msw.use(callbackResponse({ message: "The GitHub connection request is invalid or expired. Try again." }, 400))
    },
})

export const NotYourInstallation = meta.story({
    beforeEach({ msw }) {
        msw.use(callbackResponse({ message: "This GitHub installation does not belong to your GitHub account." }, 403))
    },
})

export const OtherWorkspace = meta.story({
    beforeEach({ msw }) {
        msw.use(callbackResponse({ message: "This GitHub installation is connected to another workspace." }, 409))
    },
})

export const NoGithubApp = meta.story({
    beforeEach({ msw }) {
        msw.use(
            callbackResponse(
                { message: "This Denrei has no GitHub App yet. Add the GITHUB_APP_ values to the environment." },
                503,
            ),
        )
    },
})
