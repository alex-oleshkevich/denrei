import { HttpResponse, http } from "msw"
import { Route } from "@/routes/$workspace/settings/projects.$key.secrets"
import { sampleMembers, sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../../.storybook/preview"
import {
    accessRows,
    agent,
    exactSecret,
    longProvider,
    longSecret,
    options,
    patternSecret,
    previewSecret,
    projectSecret,
} from "./secrets-sample"

const project = "/api/workspaces/acme/projects/:project"
const path = `${project}/secrets`
const access = `${project}/secret-access`
const meta = preview.meta({
    title: "Pages/Settings/Project secrets",
    parameters: screen,
    render: () => <AppAt to={Route.to} params={{ workspace: "acme", key: "API" }} user={sampleUser} />,
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/acme/members", () =>
                HttpResponse.json({ members: [...sampleMembers, agent], invitations: [] }),
            ),
            http.get("/api/workspaces/acme/secret-providers", () =>
                HttpResponse.json({ providers: [...options.providers, longProvider] }),
            ),
            http.get(`${project}/environments`, () => HttpResponse.json(options.environments)),
            http.get(path, () =>
                HttpResponse.json({ secrets: [projectSecret, patternSecret, exactSecret, previewSecret, longSecret] }),
            ),
            http.get(access, () => HttpResponse.json({ access: accessRows })),
        )
    },
})
export const Default = meta.story()
export const Empty = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.get(path, () => HttpResponse.json({ secrets: [] })),
            http.get(access, () => HttpResponse.json({ access: [] })),
        )
    },
})
export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(path, () => new Promise(() => {})))
    },
})
export const LoadError = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(path, () => HttpResponse.json({ message: "Could not load secrets." }, { status: 500 })))
    },
})
export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
export const Dark = meta.story({ globals: { theme: "dark" } })
