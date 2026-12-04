import { Route } from "@/routes/$workspace/inbox"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen, settled } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

/** The $workspace/inbox route in its shell. */
const meta = preview.meta({
    title: "Pages/Inbox/Inbox",
    parameters: screen,
    render: () => <AppAt to={Route.to} params={{ workspace: "acme" }} user={sampleUser} />,
    play: settled,
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })

/** Below `lg` the sidebar is a drawer. */
export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
