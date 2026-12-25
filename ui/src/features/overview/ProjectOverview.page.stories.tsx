import { Route } from "@/routes/$workspace/projects.$key.overview"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const meta = preview.meta({
    title: "Pages/Overview/Project overview",
    parameters: screen,
    render: (_args, { parameters }) => (
        <AppAt to={Route.to} params={{ workspace: "acme", key: "MOB" }} search={parameters.search} user={sampleUser} />
    ),
})

export const Default = meta.story()

export const ReleaseDay = meta.story({ parameters: { search: { day: "release" } } })

export const QuietDay = meta.story({ parameters: { search: { day: "quiet" } } })

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
