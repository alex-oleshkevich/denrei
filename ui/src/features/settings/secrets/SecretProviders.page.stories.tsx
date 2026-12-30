import { HttpResponse, http } from "msw"
import { Route } from "@/routes/$workspace/settings/secret-providers"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../../.storybook/preview"
import { longProvider, options } from "./secrets-sample"

const path = "/api/workspaces/acme/secret-providers"
const meta = preview.meta({
    title: "Pages/Settings/Secret providers",
    parameters: screen,
    render: () => <AppAt to={Route.to} params={{ workspace: "acme" }} user={sampleUser} />,
    beforeEach({ msw }) {
        msw.use(http.get(path, () => HttpResponse.json({ providers: [...options.providers, longProvider] })))
    },
})
export const Default = meta.story()
export const Empty = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(path, () => HttpResponse.json({ providers: [] })))
    },
})
export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(path, () => new Promise(() => {})))
    },
})
export const LoadError = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(path, () => HttpResponse.json({ message: "Could not load providers." }, { status: 500 })))
    },
})
export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
export const Dark = meta.story({ globals: { theme: "dark" } })
