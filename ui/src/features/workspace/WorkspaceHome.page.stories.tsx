import { Route } from "@/routes/$workspace/index"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen, settled } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const meta = preview.meta({
    title: "Screens/Workspace/Home",
    parameters: screen,
    render: () => <AppAt to={Route.to} params={{ workspace: "acme" }} user={sampleUser} />,
    play: settled,
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
